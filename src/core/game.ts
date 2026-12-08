import type { BattleReport } from './battle';
import { hexKey, neighbors, type Hex } from './hex';
import { WEAPON, loadoutCost, statsOf, type Loadout } from './military';
import {
  BOARD_SIZE, MISSION_REFILL_MS, RECON_FUEL, generateMission, reconChance, type Mission,
} from './missions';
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
  Object.assign(res, { funds: 2000, fuel: 300, steel: 1200, electronics: 60, food: 400, ammo: 40 });
  const s: GameState = {
    version: 2,
    resources: res,
    platforms: [
      { q: 0, r: 0, facility: { type: 'hq', level: 1 } },
      { q: 0, r: -1, facility: { type: 'barracks', level: 1 } },
      { q: 1, r: 0, facility: { type: 'rig', level: 1 } },
      { q: -1, r: 1, facility: { type: 'farm', level: 1 } },
    ],
    mercs: 6,
    lastTick: now,
    notices: [],
    noticeSeq: 0,
    ...m2Defaults(now),
  };
  return s;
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
export const levelCap = (s: GameState, type: FacilityId) => (type === 'hq' ? 10 : hqLevel(s));
export const activeJobs = (s: GameState) => s.platforms.filter((p) => p.job).length;
export const squadLimit = (s: GameState) => Math.min(6, 3 + levelOf(s, 'helipad'));
export const maxMissionStars = (s: GameState) => Math.min(5, 1 + hqLevel(s));
export const REPAIR_PER_HOUR = 0.25;
export const repairRate = (s: GameState) => REPAIR_PER_HOUR * Math.max(0.4, levelOf(s, 'arsenal'));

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
  perHour.food -= s.mercs * FOOD_PER_MERC_PER_HOUR;
  return { perHour };
}

/** dtMs ぶん資源を進める（ミューテート） */
function advance(s: GameState, dtMs: number) {
  if (dtMs <= 0) return;
  const dtH = dtMs / HOUR;
  const r = s.resources;
  // 工廠以外の生産
  for (const p of s.platforms) {
    if (!p.facility || p.job?.kind === 'upgrade' || p.facility.type === 'arsenal') continue;
    const def = FACILITY[p.facility.type];
    for (const [k, v] of Object.entries(def.produces ?? {})) {
      const id = k as keyof Resources;
      const cap = capOf(s, id);
      if (r[id] < cap) r[id] = Math.min(cap, r[id] + (v as number) * p.facility.level * dtH);
    }
  }
  // 食料の消費
  r.food = Math.max(0, r.food - s.mercs * FOOD_PER_MERC_PER_HOUR * dtH);
  // 兵器の修理（工廠があると速い）
  const rep = repairRate(s) * dtH;
  for (const u of s.units) if (u.hp < 1) u.hp = Math.min(1, u.hp + rep);
  // 工廠：鋼材と電子部品から弾薬
  for (const p of s.platforms) {
    if (p.facility?.type !== 'arsenal' || p.job?.kind === 'upgrade') continue;
    const def = FACILITY.arsenal;
    const lv = p.facility.level;
    const out = def.produces!.ammo! * lv * dtH;
    const needSteel = def.consumes!.steel! * lv * dtH;
    const needElec = def.consumes!.electronics! * lv * dtH;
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
    const next = Math.min(prodDue, jobDue);
    const until = Number.isFinite(next) ? Math.max(t, next) : now;
    const dt = Math.min(until - t, budget);
    advance(s, dt);
    budget -= dt;
    t = until;
    if (!Number.isFinite(next)) break;
    if (prodDue <= jobDue) completeProduction(s);
    else completeJob(s, due!);
  }
  refreshMissions(s, now);
  s.lastTick = now;
  return s;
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
  if (s.production) {
    s.production.startAt -= ms;
    s.production.endAt -= ms;
  }
  s.nextMissionAt -= ms;
  for (const m of s.missions) m.expiresAt -= ms;
  return tick(s, now);
}

export const buildableFacilities = () => FACILITIES.filter((f) => f.buildable);
export { RESOURCE_IDS };

// ---------- M2：兵器の生産 ----------
export const productionTime = (weaponId: string) => (WEAPON[weaponId].timeSec ?? 60) * 1000;

export function productionBlocker(s: GameState, weaponId: string): string | null {
  const w = WEAPON[weaponId];
  if (!w.producible) return '設計図がない（M3で鹵獲）';
  const arsenal = levelOf(s, 'arsenal');
  if (arsenal < 1) return '兵器工廠が必要';
  if (s.production) return '生産中';
  if (!canAfford(s, w.cost ?? {})) return '資源が足りない';
  return null;
}

export function startProduction(prev: GameState, weaponId: string, now: number): Result {
  const s = structuredClone(prev);
  const why = productionBlocker(s, weaponId);
  if (why) return { ok: false, reason: why };
  pay(s, WEAPON[weaponId].cost ?? {});
  s.production = { weaponId, startAt: now, endAt: now + productionTime(weaponId) };
  return { ok: true, state: s };
}

// ---------- M2：出撃 ----------
export interface SquadPick {
  uid: number;
  loadout: Loadout;
}

export const MIN_SORTIE_HP = 0.3;

export function sortieCost(s: GameState, squad: SquadPick[]) {
  let ammo = 0;
  let fuel = 0;
  for (const p of squad) {
    const u = s.units.find((x) => x.uid === p.uid);
    if (!u) continue;
    ammo += loadoutCost(u.weaponId, p.loadout);
    fuel += statsOf(u.weaponId).fuel;
  }
  return { ammo: Math.ceil(ammo), fuel };
}

export function sortieBlocker(s: GameState, mission: Mission | undefined, squad: SquadPick[]): string | null {
  if (!mission) return '任務を選んでいない';
  if (squad.length === 0) return '部隊が空';
  if (squad.length > squadLimit(s)) return `出撃は${squadLimit(s)}両まで（ヘリポートで増える）`;
  if (squad.length > s.mercs) return '傭兵が足りない';
  for (const p of squad) {
    const u = s.units.find((x) => x.uid === p.uid);
    if (!u) return '兵器が見つからない';
    if (u.hp < MIN_SORTIE_HP) return `${WEAPON[u.weaponId].short} は修理中`;
  }
  const c = sortieCost(s, squad);
  if (s.resources.ammo < c.ammo) return `弾薬が足りない（必要 ${c.ammo}）`;
  if (s.resources.fuel < c.fuel) return `燃料が足りない（必要 ${c.fuel}）`;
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
}

export function bonusesFor(m: Mission, r: BattleReport) {
  const out: { label: string; rate: number }[] = [];
  if (r.outcome !== 'win') return out;
  const avg = r.survivors.reduce((a, b) => a + b.hp, 0) / Math.max(1, r.survivors.length);
  if (r.lost.length === 0 && r.wrecked.length === 0 && avg >= 0.7) out.push({ label: '損害が少ない', rate: 0.2 });
  if (r.ammoLoaded > 0 && r.ammoUsed <= r.ammoLoaded * 0.5) out.push({ label: '弾薬を節約', rate: 0.1 });
  if (m.kind !== 'escort' && r.time <= m.timeLimit * 0.6) out.push({ label: '時間内に制圧', rate: 0.1 });
  return out;
}

export function applyBattle(prev: GameState, missionId: number, r: BattleReport, squad: SquadPick[], now: number) {
  let s = tick(prev, now);
  s = structuredClone(s);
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
  const chance = reconChance(m, levelOf(s, 'intel'));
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
  };
  return { state: s, summary };
}
