import type { BattleReport } from './battle';
import { equipDefaults } from './ops/equipment';
import {
  DEFENSE_MAX_LEVEL, DEFENSE_SLOTS, FIRST_RAID_DELAY, RAID_INTERVAL, defenseCost, generateRaid, lootFor, warnLead,
} from './defense';
import { hexKey, neighbors, type Hex } from './hex';
import { ANALYSIS_REQ, ARSENAL_LV_FOR_GEN, FRAGMENTS_REQUIRED, WEAPON, ammoSplit, statsOf, type Loadout } from './military';
import {
  BOARD_SIZE, MISSION_REFILL_MS, RECON_FUEL, generateMission, reconChance, type Mission,
} from './missions';
import {
  DESERT_RISK_PER_HOUR, TRUST_ATK, TRUST_GAIN_PER_HOUR, TRUST_LOSS_HUNGRY_PER_HOUR, canFight, isInjured,
  hireMerc, isRecruited, makeMerc, trustTier, type Dept, type Merc,
} from './people';
import { START_CHARS, START_FAME } from './characters';
import { emptyPosts, startForts } from './fortify';
import { WEEK_MS } from './clock';
import { rng } from './rng';
import {
  FACILITY, FACILITIES, RESOURCES, RESOURCE_IDS, emptyResources,
  type FacilityDef, type FacilityId, type GameState, type OwnedUnit, type Platform, type Resources,
} from './types';

export const HOUR = 3_600_000;
export const MAX_OFFLINE_MS = 12 * HOUR;
export const BUILD_SLOTS = 2;
export const FOOD_PER_MERC_PER_HOUR = 2;

// ---------- 初期状態 ----------
export function createInitialState(now: number): GameState {
  const res = emptyResources();
  Object.assign(res, { funds: 2000, fuel: 300, steel: 1200, electronics: 60, food: 400, ammo: 3000, medkit: 10 });
  const s: GameState = {
    version: 3,
    resources: res,
    platforms: [
      { q: 0, r: 0, facility: { type: 'hq', level: 1 } },
      { q: 0, r: -1, facility: { type: 'barracks', level: 1 } },
      { q: 1, r: 0, facility: { type: 'rig', level: 1 } },
      { q: -1, r: 1, facility: { type: 'farm', level: 1 } },
      { q: 1, r: -1, facility: { type: 'arsenal', level: 1 } },
    ],
    lastTick: now,
    notices: [],
    noticeSeq: 0,
    ...m2Defaults(now),
    ...m3Defaults(now, 6),
    tutorial: { step: 0, done: false },
    ...m4Defaults(),
    fragments: {},
    armory: {},
    codex: [],
    econ: 5,
    ...dispatchDefaults(),
    week: 0,
    weekReport: null,
    adjutant: null,
    scoutResult: null,
    raidDoneWeek: null,
    raidNight: 0,
    forts: [],
    fortSeq: 0,
    posts: emptyPosts(),
  };
  // 始めの隊員はフリーランスの3人
  s.mercs = START_CHARS.map((id, i) => hireMerc(i + 1, id));
  s.mercSeq = s.mercs.length;
  s.adjutant = s.mercs[0].id;
  s.resources.fame = START_FAME;
  startForts(s);
  s.missions = [tutorialMission(now)];
  s.missionSeq = 1;
  equipDefaults(s);
  // 時計は実時間で進まないので、最初から依頼ボードを埋めておく
  refreshMissions(s, now);
  return s;
}

export const dispatchDefaults = () => ({ dispatches: [] as Dispatch[], dispatchSeq: 0, reports: [] as ReportEntry[], reportSeq: 0 });

export const m4Defaults = () => ({ raid: null as Mission | null, nextRaidAt: 0, raidsSurvived: 0 });

/** 最初の訓練任務（必ず勝てる相手） */
export function tutorialMission(now: number): Mission {
  return {
    id: 1,
    kind: 'assault',
    title: '制圧：無人の灯台（訓練）',
    client: '海上監視機構',
    stars: 1,
    enemies: ['rifle_t1', 'rifle_t1'],
    wave2: [],
    rewards: { funds: 400, steel: 150 },
    timeLimit: 150,
    expiresAt: now + 8 * WEEK_MS,
    seed: 7,
  };
}

/** M3で増えた項目の初期値（M2以前のセーブ移行にも使う） */
export function m3Defaults(now: number, mercCount: number) {
  const mercs: Merc[] = [];
  for (let i = 0; i < mercCount; i++) {
    const m = makeMerc(i + 1, 1000 + i * 7919, false, now, mercs.map((x) => x.name));
    // 最初の傭兵は全員戦闘班で信頼度は普通以上
    m.dept = 'combat';
    mercs.push(m);
  }
  return { mercs, mercSeq: mercs.length, blueprints: [] as string[], analysis: {} as Record<string, number>, analysisTarget: null as string | null };
}

export const STARTING_UNITS = ['rifle_t1', 'rifle_t1', 'rpg_t1', 'mt55', 'mt55', 'za23'];

/** M2で増えた項目の初期値（M1のセーブ移行にも使う） */
export function m2Defaults(now: number) {
  const units: OwnedUnit[] = STARTING_UNITS.map((weaponId, i) => ({ uid: i + 1, weaponId, hp: 1 }));
  const base = { units, unitSeq: units.length, missions: [] as Mission[], missionSeq: 0, nextMissionAt: now, production: null, lastLoadouts: {}, lastSquad: [] as number[] };
  return base;
}

// ---------- 参照系 ----------
export const findPlatform = (s: GameState, h: Hex) => s.platforms.find((p) => p.q === h.q && p.r === h.r);

export function levelOf(s: GameState, type: FacilityId): number {
  return s.platforms.reduce((max, p) => (p.facility?.type === type ? Math.max(max, p.facility.level) : max), 0);
}

export const hqLevel = (s: GameState) => levelOf(s, 'hq');
export const platformLimit = (s: GameState) => 4 + 2 * hqLevel(s);
export const mercCapacity = (s: GameState) => 6 + 4 * levelOf(s, 'barracks');
export const headcount = (s: GameState) => s.mercs.length;

// ---------- 部署 ----------
const DEPT_FACILITY: Partial<Record<Dept, FacilityId>> = { research: 'lab', engineering: 'arsenal', intel: 'intel' };

/** 部署の定員（戦闘班と待機は上限なし） */
export function deptCap(s: GameState, d: Dept): number {
  const f = DEPT_FACILITY[d];
  return f ? levelOf(s, f) * 2 : Infinity;
}

export const deptMembers = (s: GameState, d: Dept) => s.mercs.filter((m) => m.dept === d);

/** 部署の働き（負傷中と勧誘中は数えない）＝ 適性の合計 */
export function deptPower(s: GameState, d: Exclude<Dept, 'none'>, now: number): number {
  return deptMembers(s, d)
    .filter((m) => isRecruited(m, now) && !isInjured(m, now))
    .reduce((sum, m) => sum + m.apt[d], 0);
}

export const engineeringBonus = (s: GameState, now: number) => 1 + 0.1 * deptPower(s, 'engineering', now);
export const researchRate = (s: GameState, now: number) => 0.02 * deptPower(s, 'research', now) * levelOf(s, 'lab');
export const intelBonus = (s: GameState, now: number) => 0.02 * deptPower(s, 'intel', now);
export const levelCap = (s: GameState, type: FacilityId) => (type === 'hq' ? 10 : hqLevel(s));
export const activeJobs = (s: GameState) => s.platforms.filter((p) => p.job).length;
export const squadLimit = (s: GameState) => Math.min(6, 3 + levelOf(s, 'helipad'));
export const maxMissionStars = (s: GameState) => Math.min(5, 1 + hqLevel(s));
export const REPAIR_PER_HOUR = 0.25;
export const repairRate = (s: GameState, now = s.lastTick) =>
  REPAIR_PER_HOUR * Math.max(0.4, levelOf(s, 'arsenal')) * (1 + 0.05 * deptPower(s, 'engineering', now));

export function countOf(s: GameState, type: FacilityId): number {
  return s.platforms.filter(
    (p) => p.facility?.type === type || (p.job?.kind === 'build' && p.job.facility === type),
  ).length;
}

export function capOf(s: GameState, id: keyof Resources): number {
  const def = RESOURCES.find((r) => r.id === id)!;
  return def.baseCap + def.capPerWarehouseLv * levelOf(s, 'warehouse');
}

const round10 = (n: number) => Math.round(n / 10) * 10;

export function costFor(def: FacilityDef, level: number): Partial<Resources> {
  const mult = Math.pow(1.5, level - 1);
  const out: Partial<Resources> = {};
  for (const [k, v] of Object.entries(def.cost)) out[k as keyof Resources] = round10((v as number) * mult);
  return out;
}

export const timeFor = (def: FacilityDef, level: number) => Math.round(def.timeSec * Math.pow(1.7, level - 1)) * 1000;

export function platformCost(s: GameState): Partial<Resources> {
  const n = s.platforms.length;
  return { funds: 100 * n, steel: 80 * n };
}
export const platformTime = (s: GameState) => (10 + 6 * s.platforms.length) * 1000;

export function canAfford(s: GameState, cost: Partial<Resources>): boolean {
  return Object.entries(cost).every(([k, v]) => s.resources[k as keyof Resources] >= (v as number));
}

function pay(s: GameState, cost: Partial<Resources>) {
  for (const [k, v] of Object.entries(cost)) s.resources[k as keyof Resources] -= v as number;
}

/** 増設できる空きマス（既存の甲板に隣接し、まだ何もないマス） */
export function expansionSlots(s: GameState): Hex[] {
  const taken = new Set(s.platforms.map(hexKey));
  const out = new Map<string, Hex>();
  for (const p of s.platforms) {
    for (const n of neighbors(p)) {
      const k = hexKey(n);
      if (!taken.has(k)) out.set(k, n);
    }
  }
  return [...out.values()];
}

// ---------- 生産 ----------
export interface Rates {
  perHour: Resources; // 表示用の正味の増減（工廠はフル稼働時）
}

export function rates(s: GameState): Rates {
  const perHour = emptyResources();
  for (const p of s.platforms) {
    if (!p.facility || p.job?.kind === 'upgrade') continue; // 改修中は停止
    const def = FACILITY[p.facility.type];
    const lv = p.facility.level;
    for (const [k, v] of Object.entries(def.produces ?? {})) perHour[k as keyof Resources] += (v as number) * lv;
    for (const [k, v] of Object.entries(def.consumes ?? {})) perHour[k as keyof Resources] -= (v as number) * lv;
  }
  perHour.food -= headcount(s) * FOOD_PER_MERC_PER_HOUR;
  return { perHour };
}

/** dtMs ぶん資源を進める（ミューテート） */
function advance(s: GameState, dtMs: number, at: number) {
  if (dtMs <= 0) return;
  const dtH = dtMs / HOUR;
  /** 1週休んだときは生産が増える */
  const prodH = dtH * (s.boost ?? 1);
  const r = s.resources;
  // 工廠以外の生産
  for (const p of s.platforms) {
    if (!p.facility || p.job?.kind === 'upgrade' || p.facility.type === 'arsenal') continue;
    if ((p.facility.repairLeft ?? 0) > 0) continue;
    const def = FACILITY[p.facility.type];
    for (const [k, v] of Object.entries(def.produces ?? {})) {
      const id = k as keyof Resources;
      const cap = capOf(s, id);
      if (r[id] < cap) r[id] = Math.min(cap, r[id] + (v as number) * p.facility.level * prodH);
    }
  }
  // 食料の消費
  r.food = Math.max(0, r.food - headcount(s) * FOOD_PER_MERC_PER_HOUR * dtH);
  // 信頼度：食べられていれば上がり、飢えると下がる。不信が続くと脱走
  const fed = r.food > 0;
  for (const m of [...s.mercs]) {
    if (!isRecruited(m, at)) continue;
    m.trust = Math.max(0, Math.min(100, m.trust + (fed ? TRUST_GAIN_PER_HOUR : -TRUST_LOSS_HUNGRY_PER_HOUR) * dtH));
    if (trustTier(m.trust) === 'distrust') {
      m.desertRisk += DESERT_RISK_PER_HOUR * dtH * (fed ? 1 : 3);
      if (m.desertRisk >= 1) {
        s.mercs = s.mercs.filter((x) => x.id !== m.id);
        notify(s, at, `${m.name} が脱走した`);
      }
    } else {
      m.desertRisk = Math.max(0, m.desertRisk - DESERT_RISK_PER_HOUR * dtH);
    }
  }
  // 研究開発班：選んだ兵器の解析を進める
  if (s.analysisTarget && levelOf(s, 'lab') > 0) {
    s.analysis[s.analysisTarget] = (s.analysis[s.analysisTarget] ?? 0) + researchRate(s, at) * dtH;
  }
  // 兵器の修理（工廠と整備班で速くなる）
  const rep = repairRate(s, at) * dtH * (s.repairBoost ?? 1);
  for (const u of s.units) if (u.hp < 1) u.hp = Math.min(1, u.hp + rep);
  // 工廠：鋼材と電子部品から弾薬
  for (const p of s.platforms) {
    if (p.facility?.type !== 'arsenal' || p.job?.kind === 'upgrade') continue;
    if ((p.facility.repairLeft ?? 0) > 0) continue;
    const def = FACILITY.arsenal;
    const lv = p.facility.level;
    const out = def.produces!.ammo! * lv * prodH;
    const needSteel = def.consumes!.steel! * lv * prodH;
    const needElec = def.consumes!.electronics! * lv * prodH;
    const room = Math.max(0, capOf(s, 'ammo') - r.ammo);
    const f = Math.max(0, Math.min(1, r.steel / needSteel, r.electronics / needElec, room / out));
    r.steel -= needSteel * f;
    r.electronics -= needElec * f;
    r.ammo += out * f;
  }
}

function notify(s: GameState, at: number, text: string) {
  s.noticeSeq += 1;
  s.notices = [...s.notices, { id: s.noticeSeq, at, text }].slice(-20);
}

function completeJob(s: GameState, p: Platform) {
  const job = p.job!;
  if (job.kind === 'platform') {
    notify(s, job.endAt, '甲板の増設が完了');
  } else if (job.kind === 'build') {
    p.facility = { type: job.facility, level: 1 };
    notify(s, job.endAt, `${FACILITY[job.facility].name} の建設が完了`);
  } else {
    p.facility!.level = job.targetLevel;
    notify(s, job.endAt, `${FACILITY[p.facility!.type].name} が Lv${job.targetLevel} になった`);
  }
  p.job = undefined;
}

/** 現在時刻まで進める。完了した工事を順に処理し、その時点ごとに生産量を切り替える */
export function tick(prev: GameState, now: number): GameState {
  const s: GameState = structuredClone(prev);
  if (now <= s.lastTick) return s;
  let t = s.lastTick;
  let budget = MAX_OFFLINE_MS;
  for (;;) {
    const due = s.platforms
      .filter((p) => p.job && p.job.endAt <= now)
      .sort((a, b) => a.job!.endAt - b.job!.endAt)[0];
    const prodDue = s.production && s.production.endAt <= now ? s.production.endAt : Infinity;
    const jobDue = due ? due.job!.endAt : Infinity;
    const back = (s.dispatches ?? []).filter((d) => d.returnAt <= now).sort((a, b) => a.returnAt - b.returnAt)[0];
    const backDue = back ? back.returnAt : Infinity;
    const next = Math.min(prodDue, jobDue, backDue);
    const until = Number.isFinite(next) ? Math.max(t, next) : now;
    const dt = Math.min(until - t, budget);
    advance(s, dt, t + dt);
    budget -= dt;
    t = until;
    if (!Number.isFinite(next)) break;
    if (backDue <= prodDue && backDue <= jobDue) completeDispatch(s, back!);
    else if (prodDue <= jobDue) completeProduction(s);
    else completeJob(s, due!);
  }
  for (const m of s.mercs) {
    if (m.recruitUntil > s.lastTick && m.recruitUntil <= now) notify(s, m.recruitUntil, `捕虜の ${m.name} が仲間になった`);
  }
  checkAnalysis(s, now);
  refreshMissions(s, now);
  scheduleRaid(s, now);
  s.lastTick = now;
  return s;
}

// ---------- 襲撃 ----------
/** 拠点の防衛戦は廃止（人材と作戦に集中する） */
export const raidsEnabled = (_s: GameState) => false;

function scheduleRaid(s: GameState, now: number) {
  if (s.raid || !raidsEnabled(s)) return;
  if (!s.nextRaidAt) s.nextRaidAt = now + FIRST_RAID_DELAY;
  const seed = (Math.floor(s.nextRaidAt / 1000) * 7 + s.raidsSurvived * 131) >>> 0;
  s.raid = generateRaid(seed, now, s.nextRaidAt, hqLevel(s));
}

/** 予告が出ているか（到達前、諜報室で早く分かる） */
export const raidWarned = (s: GameState, now: number) =>
  !!s.raid && now >= s.raid.expiresAt - warnLead(levelOf(s, 'intel'));

export const raidDue = (s: GameState, now: number) => !!s.raid && now >= s.raid.expiresAt;

/** 防衛戦の結果を反映する */
export function applyDefense(prev: GameState, r: BattleReport, squad: SquadPick[], now: number, crewIds: number[]) {
  const raid = prev.raid!;
  const withRaid = structuredClone(prev);
  withRaid.missions = [...withRaid.missions, raid];
  // 基地での戦いなので燃料は使わない
  const res = applyBattle(withRaid, raid.id, { ...r, fuel: 0 }, squad, now, crewIds);
  const s = res.state;
  const looted: Partial<Resources> = {};
  if (r.outcome !== 'win') {
    Object.assign(looted, lootFor(s));
    pay(s, looted);
  } else {
    s.raidsSurvived += 1;
  }
  s.raid = null;
  const span = RAID_INTERVAL[0] + rng(raid.seed + 1).next() * (RAID_INTERVAL[1] - RAID_INTERVAL[0]);
  s.nextRaidAt = now + span;
  // applyBattle が任務補充を遅らせるのを打ち消す（防衛戦は依頼ボードと無関係）
  s.nextMissionAt = prev.nextMissionAt;
  return { state: s, summary: { ...res.summary, looted } };
}

// ---------- 防衛設備（砲座） ----------
export function defenseBlocker(s: GameState, h: Hex, slot: number, id: string): string | null {
  const p = findPlatform(s, h);
  if (!p || p.job?.kind === 'platform') return '甲板がない';
  if (slot < 0 || slot >= DEFENSE_SLOTS) return '砲座がない';
  if (p.defenses?.[slot]) return '設置済み';
  if (id === 'def_radar' && s.platforms.some((x) => x.defenses?.some((d) => d.id === 'def_radar'))) return 'レーダーは1つまで';
  if (WEAPON[id].gen === 'T5' && !s.blueprints.includes(id)) return '設計図がない（特殊任務の断片）';
  if (!canAfford(s, defenseCost(id, 1))) return '資源が足りない';
  return null;
}

export function buildDefense(prev: GameState, h: Hex, slot: number, id: string): Result {
  const s = structuredClone(prev);
  const why = defenseBlocker(s, h, slot, id);
  if (why) return { ok: false, reason: why };
  const p = findPlatform(s, h)!;
  pay(s, defenseCost(id, 1));
  const list = [...(p.defenses ?? [])];
  list[slot] = { id, level: 1 };
  p.defenses = list;
  return { ok: true, state: s };
}

export function defenseUpgradeBlocker(s: GameState, h: Hex, slot: number): string | null {
  const d = findPlatform(s, h)?.defenses?.[slot];
  if (!d) return '設置されていない';
  if (d.level >= DEFENSE_MAX_LEVEL) return '最大レベル';
  if (!canAfford(s, defenseCost(d.id, d.level + 1))) return '資源が足りない';
  return null;
}

export function upgradeDefense(prev: GameState, h: Hex, slot: number): Result {
  const s = structuredClone(prev);
  const why = defenseUpgradeBlocker(s, h, slot);
  if (why) return { ok: false, reason: why };
  const d = findPlatform(s, h)!.defenses![slot];
  pay(s, defenseCost(d.id, d.level + 1));
  d.level += 1;
  return { ok: true, state: s };
}

// ---------- 解析 ----------
export function analysisRequired(s: GameState, weaponId: string): number {
  const gen = WEAPON[weaponId].gen;
  return Math.max(1, ANALYSIS_REQ[gen] - Math.floor(levelOf(s, 'lab') / 2));
}

export const hasBlueprint = (s: GameState, weaponId: string) =>
  WEAPON[weaponId].gen === 'T1' || s.blueprints.includes(weaponId);

export const LAB_LV_FOR_FRAGMENTS = 3;

function checkAnalysis(s: GameState, at: number) {
  if (levelOf(s, 'lab') < 1) return;
  // T5：断片がそろい、研究棟Lv3以上なら設計図になる
  if (levelOf(s, 'lab') >= LAB_LV_FOR_FRAGMENTS) {
    for (const [id, n] of Object.entries(s.fragments ?? {})) {
      if (n >= FRAGMENTS_REQUIRED && !s.blueprints.includes(id)) {
        s.blueprints.push(id);
        notify(s, at, `断片の解読に成功：${WEAPON[id].name} の設計図を手に入れた`);
      }
    }
  }
  for (const [id, p] of Object.entries(s.analysis)) {
    if (s.blueprints.includes(id) || WEAPON[id].gen === 'T1' || WEAPON[id].gen === 'T5') continue;
    if (p >= analysisRequired(s, id)) {
      s.blueprints.push(id);
      if (s.analysisTarget === id) s.analysisTarget = null;
      notify(s, at, `解析完了：${WEAPON[id].name} の設計図を手に入れた`);
    }
  }
}

export function setAnalysisTarget(prev: GameState, weaponId: string | null): GameState {
  const s = structuredClone(prev);
  s.analysisTarget = weaponId;
  return s;
}

export function assignDept(prev: GameState, mercId: number, dept: Dept, now: number): Result {
  const s = structuredClone(prev);
  const m = s.mercs.find((x) => x.id === mercId);
  if (!m) return { ok: false, reason: '傭兵がいない' };
  if (!isRecruited(m, now)) return { ok: false, reason: '勧誘中' };
  if (m.dept === dept) return { ok: true, state: s };
  if (deptMembers(s, dept).length >= deptCap(s, dept)) {
    const f = DEPT_FACILITY[dept];
    return { ok: false, reason: f ? `${FACILITY[f].name}のレベルを上げると定員が増える` : '定員オーバー' };
  }
  m.dept = dept;
  return { ok: true, state: s };
}

function completeProduction(s: GameState) {
  const p = s.production!;
  s.unitSeq += 1;
  s.units.push({ uid: s.unitSeq, weaponId: p.weaponId, hp: 1 });
  notify(s, p.endAt, `${WEAPON[p.weaponId].name} が完成`);
  s.production = null;
}

function refreshMissions(s: GameState, now: number) {
  s.missions = s.missions.filter((m) => m.expiresAt > now);
  while (s.missions.length < BOARD_SIZE && now >= s.nextMissionAt) {
    s.missionSeq += 1;
    const seed = (s.missionSeq * 2654435761 + Math.floor(now / 1000)) >>> 0;
    s.missions.push(generateMission(s.missionSeq, seed, now, maxMissionStars(s)));
    // 最初に盤面を埋めたあとは、1件ずつ間隔を空けて補充する
    if (s.missions.length >= BOARD_SIZE) s.nextMissionAt = now + MISSION_REFILL_MS;
  }
}

// ---------- 操作 ----------
export type Result = { ok: true; state: GameState } | { ok: false; reason: string };

export function upgradeBlocker(s: GameState, p: Platform): string | null {
  if (!p.facility) return '施設がない';
  if (p.job) return '工事中';
  const def = FACILITY[p.facility.type];
  const next = p.facility.level + 1;
  if (next > 10) return '最大レベル';
  if (next > levelCap(s, def.id)) return `司令部 Lv${next} が必要`;
  if (activeJobs(s) >= BUILD_SLOTS) return `同時に工事できるのは${BUILD_SLOTS}件まで`;
  if (!canAfford(s, costFor(def, next))) return '資源が足りない';
  return null;
}

export function startUpgrade(prev: GameState, h: Hex, now: number): Result {
  const s = structuredClone(prev);
  const p = findPlatform(s, h);
  if (!p) return { ok: false, reason: '甲板がない' };
  const why = upgradeBlocker(s, p);
  if (why) return { ok: false, reason: why };
  const def = FACILITY[p.facility!.type];
  const next = p.facility!.level + 1;
  pay(s, costFor(def, next));
  p.job = { kind: 'upgrade', targetLevel: next, startAt: now, endAt: now + timeFor(def, next) };
  return { ok: true, state: s };
}

export function buildBlocker(s: GameState, p: Platform | undefined, type: FacilityId): string | null {
  if (!p) return '甲板がない';
  if (p.facility || p.job) return '空いていない';
  const def = FACILITY[type];
  if (!def.buildable) return '建設できない';
  if (countOf(s, type) >= def.maxCount) return `最大${def.maxCount}基まで`;
  if (activeJobs(s) >= BUILD_SLOTS) return `同時に工事できるのは${BUILD_SLOTS}件まで`;
  if (!canAfford(s, costFor(def, 1))) return '資源が足りない';
  return null;
}

export function startBuild(prev: GameState, h: Hex, type: FacilityId, now: number): Result {
  const s = structuredClone(prev);
  const p = findPlatform(s, h);
  const why = buildBlocker(s, p, type);
  if (why) return { ok: false, reason: why };
  const def = FACILITY[type];
  pay(s, costFor(def, 1));
  p!.job = { kind: 'build', facility: type, startAt: now, endAt: now + timeFor(def, 1) };
  return { ok: true, state: s };
}

export function expandBlocker(s: GameState, h: Hex): string | null {
  if (findPlatform(s, h)) return '既に甲板がある';
  if (!expansionSlots(s).some((e) => e.q === h.q && e.r === h.r)) return '隣接していない';
  if (s.platforms.length >= platformLimit(s)) return `甲板は司令部Lv${hqLevel(s)}で${platformLimit(s)}枚まで`;
  if (activeJobs(s) >= BUILD_SLOTS) return `同時に工事できるのは${BUILD_SLOTS}件まで`;
  if (!canAfford(s, platformCost(s))) return '資源が足りない';
  return null;
}

export function startExpand(prev: GameState, h: Hex, now: number): Result {
  const s = structuredClone(prev);
  const why = expandBlocker(s, h);
  if (why) return { ok: false, reason: why };
  const cost = platformCost(s);
  const time = platformTime(s);
  pay(s, cost);
  s.platforms.push({ q: h.q, r: h.r, job: { kind: 'platform', startAt: now, endAt: now + time } });
  return { ok: true, state: s };
}

/** 開発用：時間を ms だけ早送りする */
export function fastForward(prev: GameState, ms: number, now: number): GameState {
  const s = structuredClone(prev);
  s.lastTick -= ms;
  for (const p of s.platforms) {
    if (p.job) {
      p.job.startAt -= ms;
      p.job.endAt -= ms;
    }
  }
  for (const m of s.mercs) {
    if (m.injuredUntil) m.injuredUntil -= ms;
    if (m.recruitUntil) m.recruitUntil -= ms;
  }
  if (s.production) {
    s.production.startAt -= ms;
    s.production.endAt -= ms;
  }
  s.nextMissionAt -= ms;
  for (const m of s.missions) m.expiresAt -= ms;
  if (s.raid) s.raid.expiresAt -= ms;
  for (const d of s.dispatches ?? []) {
    d.startAt -= ms;
    d.returnAt -= ms;
  }
  if (s.nextRaidAt) s.nextRaidAt -= ms;
  return tick(s, now);
}

export const buildableFacilities = () => FACILITIES.filter((f) => f.buildable);
export { RESOURCE_IDS };

// ---------- M2：兵器の生産 ----------
export const productionTime = (weaponId: string, s?: GameState, now = Date.now()) =>
  Math.round(((WEAPON[weaponId].timeSec ?? 60) * 1000) / (s ? engineeringBonus(s, now) : 1));

export function productionBlocker(s: GameState, weaponId: string): string | null {
  const w = WEAPON[weaponId];
  if (!hasBlueprint(s, weaponId)) return '設計図がない（鹵獲して解析）';
  const arsenal = levelOf(s, 'arsenal');
  if (arsenal < 1) return '兵器工廠が必要';
  if (arsenal < ARSENAL_LV_FOR_GEN[w.gen]) return `${w.gen}は兵器工廠Lv${ARSENAL_LV_FOR_GEN[w.gen]}が必要`;
  if (s.production) return '生産中';
  if (!canAfford(s, w.cost ?? {})) return '資源が足りない';
  return null;
}

export function startProduction(prev: GameState, weaponId: string, now: number): Result {
  const s = structuredClone(prev);
  const why = productionBlocker(s, weaponId);
  if (why) return { ok: false, reason: why };
  pay(s, WEAPON[weaponId].cost ?? {});
  s.production = { weaponId, startAt: now, endAt: now + productionTime(weaponId, s, now) };
  return { ok: true, state: s };
}

// ---------- M2：出撃 ----------
export interface SquadPick {
  uid: number;
  loadout: Loadout;
}

export const MIN_SORTIE_HP = 0.3;

// ---------- 派遣 ----------
export interface Dispatch {
  id: number;
  mission: Mission;
  squad: SquadPick[];
  crewIds: number[];
  startAt: number;
  returnAt: number;
  report: BattleReport;
  paid: { ammo: number; rare: number; fuel: number };
}

export interface ReportEntry {
  id: number;
  at: number;
  title: string;
  summary: BattleSummary;
  read: boolean;
}

export const dispatchSlots = (s: GameState) => Math.min(4, 1 + levelOf(s, 'helipad'));
export const dispatchDuration = (m: Mission) => (10 + 5 * m.stars) * 60_000;
export const busyUnits = (s: GameState) => new Set((s.dispatches ?? []).flatMap((d) => d.squad.map((p) => p.uid)));
export const busyMercs = (s: GameState) =>
  new Set([...(s.dispatches ?? []).flatMap((d) => d.crewIds), ...s.platforms.flatMap((p) => p.facility?.repairCrew ?? [])]);

export function dispatchBlocker(s: GameState, m: Mission | undefined, squad: SquadPick[], now: number): string | null {
  const why = sortieBlocker(s, m, squad, now);
  if (why) return why;
  if ((s.dispatches ?? []).length >= dispatchSlots(s)) return `派遣は同時に${dispatchSlots(s)}部隊まで（ヘリポートで増える）`;
  return null;
}

/** 派遣：いま戦闘を計算しておき、帰還時に結果を反映する */
export function startDispatch(prev: GameState, missionId: number, squad: SquadPick[], now: number, simulate: (m: Mission, crew: Merc[]) => BattleReport): Result {
  const s = structuredClone(tick(prev, now));
  const m = s.missions.find((x) => x.id === missionId);
  const why = dispatchBlocker(s, m, squad, now);
  if (why || !m) return { ok: false, reason: why ?? '任務がない' };
  const crew = crewFor(s, squad.length, now);
  const report = simulate(m, crew);
  const cost = sortieCost(s, squad);
  s.resources.ammo -= cost.ammo;
  s.resources.rare -= cost.rare;
  s.resources.fuel -= cost.fuel;
  s.missions = s.missions.filter((x) => x.id !== missionId);
  s.nextMissionAt = Math.max(s.nextMissionAt, now + MISSION_REFILL_MS);
  s.dispatchSeq = (s.dispatchSeq ?? 0) + 1;
  s.dispatches = [
    ...(s.dispatches ?? []),
    {
      id: s.dispatchSeq, mission: m, squad, crewIds: crew.map((c) => c.id), startAt: now,
      returnAt: now + dispatchDuration(m), report, paid: cost,
    },
  ];
  return { ok: true, state: s };
}

function completeDispatch(s: GameState, d: Dispatch) {
  s.dispatches = s.dispatches.filter((x) => x.id !== d.id);
  // 先払いした弾のうち、使わなかった分を返す
  s.resources.ammo += Math.max(0, d.paid.ammo - d.report.ammoUsed);
  s.resources.rare += Math.max(0, d.paid.rare - (d.report.rareUsed ?? 0));
  const keepNext = s.nextMissionAt;
  s.missions = [...s.missions, d.mission];
  const res = applyBattleCore(s, d.mission.id, { ...d.report, ammoUsed: 0, rareUsed: 0, fuel: 0 }, d.squad, d.returnAt, d.crewIds);
  Object.assign(s, res.state);
  s.nextMissionAt = keepNext;
  res.summary.ammoUsed = d.report.ammoUsed;
  res.summary.fuel = d.report.fuel;
  s.reportSeq = (s.reportSeq ?? 0) + 1;
  s.reports = [{ id: s.reportSeq, at: d.returnAt, title: d.mission.title, summary: res.summary, read: false }, ...(s.reports ?? [])].slice(0, 10);
}

export function markReportsRead(prev: GameState): GameState {
  const s = structuredClone(prev);
  s.reports = (s.reports ?? []).map((r) => ({ ...r, read: true }));
  return s;
}

/** 出撃できる傭兵を戦闘適性の高い順に選ぶ */
export function crewFor(s: GameState, n: number, now: number): Merc[] {
  const busy = busyMercs(s);
  return s.mercs
    .filter((m) => canFight(m, now) && !busy.has(m.id))
    .sort((a, b) => b.apt.combat - a.apt.combat || b.trust - a.trust)
    .slice(0, n);
}

/** 乗員による攻撃倍率（戦闘適性と信頼度） */
export const crewAtkMult = (m: Merc | undefined) =>
  m ? (1 + 0.05 * (m.apt.combat - 3)) * TRUST_ATK[trustTier(m.trust)] : 0.8;

export function sortieCost(s: GameState, squad: SquadPick[]) {
  let ammo = 0;
  let rare = 0;
  let fuel = 0;
  for (const p of squad) {
    const u = s.units.find((x) => x.uid === p.uid);
    if (!u) continue;
    const c = ammoSplit(u.weaponId, p.loadout);
    ammo += c.ammo;
    rare += c.rare;
    fuel += statsOf(u.weaponId).fuel;
  }
  return { ammo: Math.ceil(ammo), rare: Math.ceil(rare), fuel };
}

export function sortieBlocker(s: GameState, mission: Mission | undefined, squad: SquadPick[], now = s.lastTick): string | null {
  if (!mission) return '任務を選んでいない';
  if (squad.length === 0) return '部隊が空';
  if (squad.length > squadLimit(s)) return `出撃は${squadLimit(s)}両まで（ヘリポートで増える）`;
  if (crewFor(s, squad.length, now).length < squad.length) return '乗員が足りない（戦闘班で、負傷しておらず、信頼度が普通以上の傭兵）';
  const busy = busyUnits(s);
  for (const p of squad) {
    const u = s.units.find((x) => x.uid === p.uid);
    if (!u) return '兵器が見つからない';
    if (busy.has(u.uid)) return `${WEAPON[u.weaponId].short} は派遣中`;
    if (u.hp < MIN_SORTIE_HP) return `${WEAPON[u.weaponId].short} は修理中`;
  }
  const c = sortieCost(s, squad);
  if (s.resources.ammo < c.ammo) return `弾薬が足りない（必要 ${c.ammo}）`;
  if (s.resources.fuel < c.fuel) return `燃料が足りない（必要 ${c.fuel}）`;
  if (s.resources.rare < c.rare) return `希少素材が足りない（必要 ${c.rare}）`;
  return null;
}

export interface BattleSummary {
  outcome: 'win' | 'lose' | 'retreat';
  reason: string;
  rewards: Partial<Resources>;
  bonuses: { label: string; rate: number }[];
  ammoUsed: number;
  fuel: number;
  lost: string[];
  wrecked: string[];
  captured: string[];
  prisoners: string[];
  injured: string[];
  looted?: Partial<Resources>;
  fragments?: string[];
}

export const CAPTURE_CHANCE = 0.25;
export const PRISONER_CHANCE = 0.35;

export function bonusesFor(m: Mission, r: BattleReport) {
  const out: { label: string; rate: number }[] = [];
  if (r.outcome !== 'win') return out;
  const avg = r.survivors.reduce((a, b) => a + b.hp, 0) / Math.max(1, r.survivors.length);
  if (r.lost.length === 0 && r.wrecked.length === 0 && avg >= 0.7) out.push({ label: '損害が少ない', rate: 0.2 });
  if (r.ammoLoaded > 0 && r.ammoUsed <= r.ammoLoaded * 0.5) out.push({ label: '弾薬を節約', rate: 0.1 });
  if (m.kind !== 'escort' && r.time <= m.timeLimit * 0.6) out.push({ label: '時間内に制圧', rate: 0.1 });
  return out;
}

export function applyBattle(prev: GameState, missionId: number, r: BattleReport, squad: SquadPick[], now: number, crewIds: number[] = []) {
  const s = structuredClone(tick(prev, now));
  return applyBattleCore(s, missionId, r, squad, now, crewIds);
}

/** 戦闘結果を s に直接反映する（時間は進めない） */
function applyBattleCore(s: GameState, missionId: number, r: BattleReport, squad: SquadPick[], now: number, crewIds: number[]) {
  const m = s.missions.find((x) => x.id === missionId);
  const bonuses = m ? bonusesFor(m, r) : [];
  const mult = 1 + bonuses.reduce((a, b) => a + b.rate, 0);
  const rewards: Partial<Resources> = {};
  if (m && r.outcome === 'win') {
    for (const [k, v] of Object.entries(m.rewards)) {
      const id = k as keyof Resources;
      const add = Math.round((v as number) * mult);
      rewards[id] = add;
      s.resources[id] = Math.min(Math.max(s.resources[id], capOf(s, id)), s.resources[id] + add);
    }
  }
  s.resources.ammo = Math.max(0, s.resources.ammo - r.ammoUsed);
  s.resources.rare = Math.max(0, s.resources.rare - (r.rareUsed ?? 0));
  // 特殊任務：設計図の断片
  const fragments: string[] = [];
  if (m && r.outcome === 'win' && m.fragment) {
    s.fragments[m.fragment] = (s.fragments[m.fragment] ?? 0) + 1;
    fragments.push(WEAPON[m.fragment].name);
  }
  s.resources.fuel = Math.max(0, s.resources.fuel - r.fuel);
  for (const sv of r.survivors) {
    const u = s.units.find((x) => x.uid === sv.uid);
    if (u) u.hp = Math.max(0, Math.min(1, sv.hp));
  }
  for (const w of r.wrecked) {
    const u = s.units.find((x) => x.uid === w.uid);
    if (u) u.hp = 0;
  }
  const lostIds = new Set(r.lost.map((l) => l.uid));
  s.units = s.units.filter((u) => !lostIds.has(u.uid));
  for (const p of squad) if (!lostIds.has(p.uid)) s.lastLoadouts[p.uid] = p.loadout;

  // 乗員：生還すると信頼度が上がり、撃破された兵器の乗員は負傷する
  const medLv = levelOf(s, 'medbay');
  const injured: string[] = [];
  const downIds = new Set([...r.wrecked, ...r.lost].map((x) => x.uid));
  squad.forEach((p, i) => {
    const m = s.mercs.find((x) => x.id === crewIds[i]);
    if (!m) return;
    if (downIds.has(p.uid)) {
      const hours = (lostIds.has(p.uid) ? 4 : 2) / (1 + 0.5 * medLv);
      m.injuredUntil = now + hours * HOUR;
      injured.push(m.name);
    } else {
      m.trust = Math.min(100, m.trust + (r.outcome === 'win' ? 5 : 2));
    }
  });

  // 鹵獲と捕虜（勝ったときだけ）
  const captured: string[] = [];
  const prisoners: string[] = [];
  if (m && r.outcome === 'win') {
    const cr = rng(m.seed * 13 + 5);
    const capChance = CAPTURE_CHANCE + (m.kind === 'salvage' ? 0.15 : 0);
    for (const id of r.enemiesDestroyed) {
      const inf = statsOf(id).branch === 'infantry' || WEAPON[id].type === 'sam_squad';
      if (inf) {
        const sure = m.kind === 'capture';
        if ((sure || cr.next() < PRISONER_CHANCE) && headcount(s) < mercCapacity(s)) {
          s.mercSeq += 1;
          const p = makeMerc(s.mercSeq, m.seed + s.mercSeq * 101, true, now, s.mercs.map((x) => x.name));
          s.mercs.push(p);
          prisoners.push(p.name);
        }
      } else if (WEAPON[id].gen !== 'T5' && cr.next() < capChance) {
        s.unitSeq += 1;
        s.units.push({ uid: s.unitSeq, weaponId: id, hp: 0.2 });
        if (WEAPON[id].gen !== 'T1') {
          s.analysis[id] = (s.analysis[id] ?? 0) + 1;
          if (!s.analysisTarget && !s.blueprints.includes(id)) s.analysisTarget = id;
        }
        captured.push(WEAPON[id].name);
      }
    }
    checkAnalysis(s, now);
  }
  s.lastSquad = squad.map((p) => p.uid).filter((uid) => !lostIds.has(uid));
  if (r.outcome !== 'retreat' || r.time > 0) {
    s.missions = s.missions.filter((x) => x.id !== missionId);
    s.nextMissionAt = Math.max(s.nextMissionAt, now + MISSION_REFILL_MS);
  }
  const verdict = r.outcome === 'win' ? '成功' : r.outcome === 'lose' ? '失敗' : '撤退';
  if (m) notify(s, now, `${m.title}：${verdict}`);
  const summary: BattleSummary = {
    outcome: r.outcome,
    reason: r.reason,
    rewards,
    bonuses,
    ammoUsed: r.ammoUsed,
    fuel: r.fuel,
    lost: r.lost.map((l) => WEAPON[l.weaponId].name),
    wrecked: r.wrecked.map((l) => WEAPON[l.weaponId].name),
    captured,
    prisoners,
    injured,
    fragments,
  };
  return { state: s, summary };
}

export function reconBlocker(s: GameState, m: Mission): string | null {
  if (s.resources.fuel < RECON_FUEL) return `燃料が足りない（必要 ${RECON_FUEL}）`;
  return null;
}

export function resolveRecon(prev: GameState, missionId: number, now: number) {
  const s = structuredClone(tick(prev, now));
  const m = s.missions.find((x) => x.id === missionId)!;
  const chance = reconChance(m, levelOf(s, 'intel'), intelBonus(s, now));
  const ok = rng(m.seed + now).next() < chance;
  s.resources.fuel -= RECON_FUEL;
  const rewards: Partial<Resources> = {};
  if (ok) {
    for (const [k, v] of Object.entries(m.rewards)) {
      const id = k as keyof Resources;
      rewards[id] = v as number;
      s.resources[id] = Math.min(Math.max(s.resources[id], capOf(s, id)), s.resources[id] + (v as number));
    }
  }
  s.missions = s.missions.filter((x) => x.id !== missionId);
  s.nextMissionAt = Math.max(s.nextMissionAt, now + MISSION_REFILL_MS);
  notify(s, now, `${m.title}：${ok ? '成功' : '失敗'}`);
  const summary: BattleSummary = {
    outcome: ok ? 'win' : 'lose',
    reason: ok ? '敵に気づかれずに情報を持ち帰った' : '発見されて引き返した',
    rewards,
    bonuses: [],
    ammoUsed: 0,
    fuel: RECON_FUEL,
    lost: [],
    wrecked: [],
    captured: [],
    prisoners: [],
    injured: [],
  };
  return { state: s, summary };
}

// ───────── 本部（施設の一覧から建てる・強化する） ─────────

/** 本部の画面に出す施設 */
export const HQ_FACILITIES: FacilityId[] = ['hq', 'barracks', 'farm', 'warehouse', 'arsenal', 'intel', 'medbay'];

export const instancesOf = (s: GameState, type: FacilityId) =>
  s.platforms.filter((p) => p.facility?.type === type || (p.job?.kind === 'build' && p.job.facility === type));

/** 新しく建てられない理由（甲板は自動で用意するので気にしない） */
export function hqBuildBlocker(s: GameState, type: FacilityId): string | null {
  const def = FACILITY[type];
  if (!def.buildable) return '建設できない';
  if (countOf(s, type) >= def.maxCount) return `最大${def.maxCount}つまで`;
  if (activeJobs(s) >= BUILD_SLOTS) return `同時に工事できるのは${BUILD_SLOTS}件まで`;
  if (!canAfford(s, costFor(def, 1))) return '資源が足りない';
  return null;
}

export function startHqBuild(prev: GameState, type: FacilityId, now: number): Result {
  const why = hqBuildBlocker(prev, type);
  if (why) return { ok: false, reason: why };
  const s = structuredClone(prev);
  let p = s.platforms.find((x) => !x.facility && !x.job);
  if (!p) {
    const h = expansionSlots(s)[0];
    s.platforms.push({ q: h.q, r: h.r });
    p = s.platforms[s.platforms.length - 1];
  }
  return startBuild(s, { q: p.q, r: p.r }, type, now);
}

/** 強化する施設（同じ種類が複数あればレベルの低いもの） */
export function hqUpgradeTarget(s: GameState, type: FacilityId) {
  return s.platforms
    .filter((p) => p.facility?.type === type && !p.job)
    .sort((a, b) => a.facility!.level - b.facility!.level)[0];
}
