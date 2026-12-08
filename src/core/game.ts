import { hexKey, neighbors, type Hex } from './hex';
import {
  FACILITY, FACILITIES, RESOURCES, RESOURCE_IDS, emptyResources,
  type FacilityDef, type FacilityId, type GameState, type Platform, type Resources,
} from './types';

export const HOUR = 3_600_000;
export const MAX_OFFLINE_MS = 12 * HOUR;
export const BUILD_SLOTS = 2;
export const FOOD_PER_MERC_PER_HOUR = 2;

// ---------- 初期状態 ----------
export function createInitialState(now: number): GameState {
  const res = emptyResources();
  Object.assign(res, { funds: 2000, fuel: 300, steel: 1200, electronics: 60, food: 400, ammo: 40 });
  return {
    version: 1,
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
  };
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
    const until = due ? Math.max(t, due.job!.endAt) : now;
    const dt = Math.min(until - t, budget);
    advance(s, dt);
    budget -= dt;
    t = until;
    if (!due) break;
    completeJob(s, due);
  }
  s.lastTick = now;
  return s;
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
  return tick(s, now);
}

export const buildableFacilities = () => FACILITIES.filter((f) => f.buildable);
export { RESOURCE_IDS };
