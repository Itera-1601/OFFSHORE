import { rng, type Rng } from '../rng';
import { GUNS, battleStats, bandOf, type GunId, type TraitId } from './gear';

/** 戦場の大きさ（画面の座標と同じ） */
export const FIELD_W = 900;
export const FIELD_H = 250;
export const DT = 0.1;
export const AIM_SEC = 8;
export const CP_MAX = 6;
export const ABORT_COST = 3;
/** 倒れてから手当てが間に合う秒数 */
export const BLEED_SEC = 30;
/** 危険な報告のあと、自動でゆっくりになる秒数 */
export const SLOW_SEC = 3;
/** 敵の攻撃の強さ */
const ENEMY_DMG = 0.55;
/** 全体の威力（判断の間を作るため控えめ） */
const DMG_SCALE = 0.7;

export type CoverKind = 'crate' | 'sandbag' | 'container' | 'wall' | 'barrel';
export const COVER: Record<CoverKind, { name: string; hp: number; protect: number; tall: boolean; w: number; h: number }> = {
  crate: { name: '木箱', hp: 60, protect: 0.35, tall: false, w: 26, h: 30 },
  barrel: { name: 'ドラム缶', hp: 45, protect: 0.3, tall: false, w: 20, h: 22 },
  sandbag: { name: '土嚢', hp: 140, protect: 0.5, tall: false, w: 30, h: 24 },
  container: { name: 'コンテナ', hp: 320, protect: 0.6, tall: true, w: 76, h: 34 },
  wall: { name: 'コンクリート壁', hp: 900, protect: 0.65, tall: true, w: 14, h: 56 },
};

export interface Cover {
  id: number;
  kind: CoverKind;
  x: number; // 左上
  y: number;
  w: number;
  h: number;
  hp: number;
  maxHp: number;
  warned: boolean;
}

/** 地形（見た目と足の速さ） */
export type ZoneKind = 'water' | 'deck' | 'grate';
export interface Zone {
  kind: ZoneKind;
  x: number;
  y: number;
  w: number;
  h: number;
}
export const ZONE_NAME: Record<ZoneKind, string> = { water: '浅瀬（足が遅い）', deck: '', grate: '' };

export type LayoutId = 'deck' | 'warehouse' | 'pier' | 'yard';
export const LAYOUT_NAME: Record<LayoutId, string> = {
  deck: '甲板（コンテナが並ぶ）',
  warehouse: '倉庫（木箱が多い）',
  pier: '桟橋（浅瀬で区切られる）',
  yard: '資材置き場（壁と土嚢）',
};

export type OrderKind = 'advance' | 'fallback' | 'cover' | 'support' | 'charge' | 'medkit';
export const ORDER_NAME: Record<OrderKind, string> = {
  advance: '前進',
  fallback: '後退',
  cover: '遮蔽へ',
  support: '援護',
  charge: '突撃',
  medkit: '応急手当',
};
export const ORDER_DESC: Record<OrderKind, string> = {
  advance: '前の遮蔽物まで進む',
  fallback: '後ろへ下がる。端まで下がると戦場から離れる',
  cover: '敵から身を隠せる一番近い遮蔽物へ',
  support: 'その場で撃ち続け、撃った敵の命中を下げる',
  charge: '一番近い敵に詰め寄る',
  medkit: '救急キットで回復する。倒れた隊員も起こせる',
};
export const ORDER_IDS = Object.keys(ORDER_NAME) as OrderKind[];

export type AimTarget = { kind: 'unit'; id: number } | { kind: 'marker'; id: number };

type Pending =
  | { kind: OrderKind; at: number }
  | { kind: 'aim'; target: AimTarget; at: number }
  | { kind: 'move'; x: number; y: number; at: number };

export type TrustWord = 'distrust' | 'normal' | 'loyal' | 'devoted';
export type EnemyRole = 'rifle' | 'flanker' | 'anchor';

export interface SUnit {
  id: number;
  side: 'ally' | 'enemy';
  name: string;
  mercId?: number;
  gun: GunId;
  role: EnemyRole;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  power: number;
  traits: TraitId[];
  trust: TrustWord;
  captain: boolean;
  lag: number;
  acc: number;
  speed: number;
  sight: number;
  cool: number;
  mag: number;
  reloadUntil: number;
  dest: { x: number; y: number } | null;
  leaving: boolean;
  pending: Pending | null;
  aim: AimTarget | null;
  aimUntil: number;
  supportUntil: number;
  suppressedUntil: number;
  downed: boolean;
  bleedUntil: number;
  critical: boolean;
  revived: boolean;
  withdrawn: boolean;
  lowWarned: boolean;
  flankWarnAt: number;
  kills: number;
  idle: number;
}

export interface Marker {
  id: number;
  x: number;
  y: number;
  enemyId: number;
  from: string;
  until: number;
}

export type ReportKind = 'danger' | 'warn' | 'info' | 'ack';
export type Suggest = { kind: OrderKind; unitId: number } | { kind: 'aimMarker'; markerId: number; unitId: number };
export interface SReport {
  id: number;
  t: number;
  unitId: number;
  text: string;
  kind: ReportKind;
  suggest?: Suggest;
}

/** 画面の演出用：弾の軌跡 */
export interface ShotFx {
  id: number;
  t: number;
  gun: GunId;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  hit: boolean;
  side: 'ally' | 'enemy';
}

/** 画面の演出用：音などのきっかけ */
export type SoundEvent =
  | { kind: 'shot'; gun: GunId; side: 'ally' | 'enemy' }
  | { kind: 'reload' }
  | { kind: 'hit' }
  | { kind: 'break' }
  | { kind: 'radio'; danger: boolean }
  | { kind: 'down' };

export interface Skirmish {
  t: number;
  r: Rng;
  layout: LayoutId;
  zones: Zone[];
  units: SUnit[];
  covers: Cover[];
  markers: Marker[];
  reports: SReport[];
  reportSeq: number;
  markerSeq: number;
  fx: ShotFx[];
  fxSeq: number;
  events: SoundEvent[];
  cp: number;
  cpProgress: number;
  cpPeriod: number;
  night: boolean;
  ammo: number;
  ammoStart: number;
  ammoWarned: boolean;
  medkits: number;
  outcome: null | 'win' | 'lose' | 'fled';
  reinforce: EnemySpec[];
  reinforceAt: number;
  reinforced: boolean;
  lastKillReport: number;
  scanAt: number;
  spotted: Set<number>;
  slowUntil: number;
}

export interface AllyInput {
  mercId: number;
  name: string;
  gun: GunId;
  hp: number;
  maxHp: number;
  power: number;
  traits: TraitId[];
  trust: TrustWord;
  lag: number;
  captain: boolean;
}

export interface EnemySpec {
  name: string;
  gun: GunId;
  power: number;
  hp: number;
}

export interface SkirmishSetup {
  seed: number;
  allies: AllyInput[];
  enemies: EnemySpec[];
  reinforce?: EnemySpec[];
  night: boolean;
  ammo: number;
  medkits: number;
  cpPeriod: number;
  layout?: LayoutId;
}

const roleOf = (gun: GunId): EnemyRole => (gun === 'smg' || gun === 'sg' ? 'flanker' : gun === 'mg' || gun === 'sr' ? 'anchor' : 'rifle');

function baseUnit(id: number, side: 'ally' | 'enemy', name: string, gun: GunId, power: number, traits: TraitId[], x: number, y: number, hp: number, maxHp: number, night: boolean): SUnit {
  const st = battleStats(power, traits, gun);
  return {
    id, side, name, gun, role: roleOf(gun), x, y, hp, maxHp, power, traits, trust: 'normal', captain: false, lag: 0,
    acc: st.acc, speed: st.speed, sight: st.sight * (night ? 0.8 : 1), cool: 0.5, mag: GUNS[gun].mag, reloadUntil: 0,
    dest: null, leaving: false, pending: null, aim: null, aimUntil: 0, supportUntil: 0, suppressedUntil: 0,
    downed: hp <= 0, bleedUntil: 0, critical: false, revived: false, withdrawn: false, lowWarned: false, flankWarnAt: -99,
    kills: 0, idle: 0,
  };
}

// ───────── 地形の生成 ─────────

function buildLayout(r: Rng, layout: LayoutId, addCover: (k: CoverKind, cx: number, cy: number) => Cover | null, zones: Zone[]) {
  const scatter = (kinds: CoverKind[], n: number, x0: number, x1: number) => {
    for (let i = 0; i < n; i++) addCover(r.pick(kinds), r.range(x0, x1), r.range(30, FIELD_H - 30));
  };
  switch (layout) {
    case 'deck':
      // コンテナの列と、間の細い通路
      for (const cx of [300, 470, 640]) {
        const gap = r.range(70, 180);
        addCover('container', cx + r.range(-20, 20), gap - 50);
        addCover('container', cx + r.range(-20, 20), gap + 70);
      }
      scatter(['crate', 'barrel'], 6, 160, 760);
      zones.push({ kind: 'grate', x: 0, y: 0, w: FIELD_W, h: 14 }, { kind: 'grate', x: 0, y: FIELD_H - 14, w: FIELD_W, h: 14 });
      break;
    case 'warehouse':
      // 木箱の山がたくさん。壊れやすい
      for (let i = 0; i < 14; i++) addCover(r.pick(['crate', 'crate', 'barrel', 'sandbag']), r.range(170, 760), r.range(30, FIELD_H - 30));
      addCover('wall', r.range(420, 480), r.range(60, 190));
      break;
    case 'pier': {
      // 浅瀬の帯で区切られ、桟橋の上に遮蔽物
      const wy = r.range(100, 150);
      zones.push({ kind: 'water', x: 230, y: wy - 22, w: 440, h: 44 });
      zones.push({ kind: 'water', x: r.range(380, 460), y: 0, w: 60, h: wy - 22 });
      scatter(['crate', 'barrel', 'sandbag'], 5, 160, 760);
      addCover('container', r.range(300, 360), r.next() < 0.5 ? 50 : 200);
      addCover('container', r.range(560, 640), r.next() < 0.5 ? 50 : 200);
      break;
    }
    case 'yard':
      // コンクリート壁が点在。回り込みが効く
      for (let i = 0; i < 3; i++) addCover('wall', r.range(320, 680), r.range(40, FIELD_H - 40));
      scatter(['sandbag', 'sandbag', 'crate'], 6, 180, 740);
      break;
  }
}

export function createSkirmish(o: SkirmishSetup): Skirmish {
  const r = rng(o.seed);
  const layout: LayoutId = o.layout ?? r.pick(['deck', 'warehouse', 'pier', 'yard'] as LayoutId[]);
  const covers: Cover[] = [];
  const zones: Zone[] = [];
  let cid = 0;
  const addCover = (kind: CoverKind, cx: number, cy: number): Cover | null => {
    const c = COVER[kind];
    const x = Math.round(Math.max(4, Math.min(FIELD_W - c.w - 4, cx - c.w / 2)));
    const y = Math.round(Math.max(16, Math.min(FIELD_H - c.h - 16, cy - c.h / 2)));
    // 重なりすぎないように
    if (covers.some((k) => x < k.x + k.w + 6 && x + c.w + 6 > k.x && y < k.y + k.h + 6 && y + c.h + 6 > k.y)) return null;
    covers.push({ id: ++cid, kind, x, y, w: c.w, h: c.h, hp: c.hp, maxHp: c.hp, warned: false });
    return covers[covers.length - 1];
  };

  const units: SUnit[] = [];
  let uid = 0;
  const n = o.allies.length;
  o.allies.forEach((a, i) => {
    const y = 40 + ((FIELD_H - 80) * (i + 0.5)) / Math.max(1, n) + r.range(-8, 8);
    const c = addCover(r.next() < 0.5 ? 'crate' : 'sandbag', r.range(90, 130), y);
    const ux = c ? c.x - 14 : r.range(60, 90);
    const uy = c ? c.y + c.h / 2 : y;
    const u = baseUnit(++uid, 'ally', a.name, a.gun, a.power, a.traits, ux, uy, a.hp, a.maxHp, o.night);
    Object.assign(u, { mercId: a.mercId, trust: a.trust, captain: a.captain, lag: a.lag, cool: r.range(0.3, 1.2) });
    if (a.captain) u.sight *= 1.15;
    units.push(u);
  });
  buildLayout(r, layout, addCover, zones);
  o.enemies.forEach((e, i) => {
    const y = 35 + ((FIELD_H - 70) * (i + 0.5)) / Math.max(1, o.enemies.length) + r.range(-12, 12);
    let x = r.range(700, 860);
    if (r.next() < 0.7) {
      const c = addCover(r.next() < 0.5 ? 'crate' : 'sandbag', x - 24, y);
      if (c) x = c.x + c.w + 12;
    }
    const u = baseUnit(++uid, 'enemy', e.name, e.gun, e.power, [], Math.min(FIELD_W - 16, x), y, e.hp, e.hp, o.night);
    u.cool = r.range(0.8, 2.5);
    units.push(u);
  });

  return {
    t: 0, r, layout, zones, units, covers, markers: [], reports: [], reportSeq: 0, markerSeq: 0, fx: [], fxSeq: 0, events: [],
    cp: 3, cpProgress: 0, cpPeriod: o.cpPeriod, night: o.night, ammo: o.ammo, ammoStart: Math.max(1, o.ammo),
    ammoWarned: false, medkits: o.medkits, outcome: null, reinforce: o.reinforce ?? [], reinforceAt: 40,
    reinforced: false, lastKillReport: -99, scanAt: 0, spotted: new Set(), slowUntil: 0,
  };
}

// ───────── 見え方と命中 ─────────

export const isActive = (u: SUnit) => !u.downed && !u.withdrawn;
export const allies = (sk: Skirmish) => sk.units.filter((u) => u.side === 'ally');
export const enemies = (sk: Skirmish) => sk.units.filter((u) => u.side === 'enemy');
export const captainOf = (sk: Skirmish) => allies(sk).find((u) => u.captain && isActive(u)) ?? allies(sk).find(isActive) ?? null;

/** 線分が長方形と交わるか（Liang–Barsky） */
function segHitsRect(ax: number, ay: number, bx: number, by: number, c: Cover) {
  const x0 = c.x + 2, y0 = c.y + 2, x1 = c.x + c.w - 2, y1 = c.y + c.h - 2;
  let t0 = 0, t1 = 1;
  const dx = bx - ax, dy = by - ay;
  const p = [-dx, dx, -dy, dy];
  const q = [ax - x0, x1 - ax, ay - y0, y1 - ay];
  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) {
      if (q[i] < 0) return false;
    } else {
      const t = q[i] / p[i];
      if (p[i] < 0) t0 = Math.max(t0, t);
      else t1 = Math.min(t1, t);
      if (t0 > t1) return false;
    }
  }
  return true;
}

/** 背の高い遮蔽物（コンテナ・壁）に遮られていなければ見通せる */
export function lineOfSight(sk: Skirmish, ax: number, ay: number, bx: number, by: number) {
  return !sk.covers.some((c) => c.hp > 0 && COVER[c.kind].tall && segHitsRect(ax, ay, bx, by, c));
}

const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

export function canSee(sk: Skirmish, a: SUnit, b: SUnit) {
  const range = a.sight * (b.traits.includes('stealthy') ? 0.75 : 1);
  return dist(a, b) <= range && lineOfSight(sk, a.x, a.y, b.x, b.y);
}

/** 隊長に見えている敵（画面ではっきり見える） */
export function seenByCaptain(sk: Skirmish, e: SUnit) {
  const c = captainOf(sk);
  return !!c && canSee(sk, c, e);
}

/** すぐそばの遮蔽物 */
export function coverNear(sk: Skirmish, u: { x: number; y: number }): Cover | null {
  let best: Cover | null = null;
  let bd = 1e9;
  for (const c of sk.covers) {
    if (c.hp <= 0) continue;
    const cx = c.x + c.w / 2, cy = c.y + c.h / 2;
    const dx = Math.max(0, Math.abs(u.x - cx) - c.w / 2), dy = Math.max(0, Math.abs(u.y - cy) - c.h / 2);
    const d = Math.hypot(dx, dy);
    if (d <= 20 && d < bd) {
      bd = d;
      best = c;
    }
  }
  return best;
}

/** 撃つ側の方向をふさいでいる遮蔽物（横や後ろから撃たれると効かない） */
export function coverFor(sk: Skirmish, u: { x: number; y: number }, shooter: { x: number; y: number }): Cover | null {
  const c = coverNear(sk, u);
  if (!c) return null;
  const cx = c.x + c.w / 2, cy = c.y + c.h / 2;
  // 遮蔽物の中心へ向かう向きと、撃つ側への向きがだいたい同じなら守られる
  const ax = cx - u.x, ay = cy - u.y;
  const bx = shooter.x - u.x, by = shooter.y - u.y;
  const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
  if (la < 1) return c; // 中に入り込んでいる
  const cos = (ax * bx + ay * by) / (la * lb);
  return cos > 0.45 ? c : null;
}

export function hitChance(sk: Skirmish, a: SUnit, b: { x: number; y: number } & Partial<SUnit>, area = false) {
  const base = GUNS[a.gun].range[bandOf(dist(a, b))];
  let p = base * a.acc * (sk.night ? 0.85 : 1);
  if (a.dest) p *= 0.75;
  if (a.suppressedUntil > sk.t) p *= 0.6;
  if (b.id !== undefined) {
    const c = coverFor(sk, b, a);
    if (c) p *= 1 - COVER[c.kind].protect;
    if (b.dest) p *= 0.85;
  }
  if (area) p *= 0.4;
  return Math.max(0.02, Math.min(0.95, p));
}

// ───────── 報告 ─────────

function report(sk: Skirmish, unitId: number, text: string, kind: ReportKind, suggest?: Suggest) {
  sk.reportSeq += 1;
  sk.reports = [...sk.reports, { id: sk.reportSeq, t: sk.t, unitId, text, kind, suggest }].slice(-8);
  if (kind === 'danger') sk.slowUntil = sk.t + SLOW_SEC;
  if (kind === 'danger' || kind === 'warn') sk.events.push({ kind: 'radio', danger: kind === 'danger' });
}

const ACK: Record<TrustWord, (o: string) => string> = {
  distrust: (o) => `……了解（${o}）`,
  normal: (o) => `了解、${o}`,
  loyal: (o) => `了解！${o}する`,
  devoted: (o) => `任せて！${o}`,
};

function direction(x: number, y: number) {
  const v = y < FIELD_H / 3 ? '上' : y > (FIELD_H * 2) / 3 ? '下' : '';
  const h = x > 700 ? '奥' : x > 450 ? '正面' : '手前';
  return `${h}${v ? 'の' + v : ''}`;
}

// ───────── 命令 ─────────

export const orderCost = (unitIds: number[]) => (unitIds.length > 1 ? 2 : 1);

export function orderBlocker(sk: Skirmish, unitIds: number[], kind: OrderKind | 'aim' | 'move'): string | null {
  if (sk.outcome) return '戦闘は終わった';
  const cost = orderCost(unitIds);
  if (sk.cp < cost) return `指揮ポイントが足りない（${cost}必要）`;
  const us = unitIds.map((id) => sk.units.find((u) => u.id === id)).filter(Boolean) as SUnit[];
  if (us.length === 0) return '隊員を選ぶ';
  if (kind === 'medkit') {
    if (us.length > 1) return '応急手当は1人ずつ';
    if (sk.medkits <= 0) return '救急キットがない';
    if (us[0].withdrawn) return '戦場にいない';
    if (us[0].hp >= us[0].maxHp) return 'けがをしていない';
    return null;
  }
  if (!us.some(isActive)) return '動ける隊員がいない';
  return null;
}

function ack(sk: Skirmish, unitIds: number[], what: string) {
  const cap = captainOf(sk);
  const who = unitIds.length > 1 ? cap : sk.units.find((x) => x.id === unitIds[0]);
  if (who) report(sk, who.id, (unitIds.length > 1 ? '全員、' : '') + ACK[who.trust](what), 'ack');
}

export function issueOrder(sk: Skirmish, unitIds: number[], kind: OrderKind): boolean {
  if (orderBlocker(sk, unitIds, kind)) return false;
  sk.cp -= orderCost(unitIds);
  const cap = captainOf(sk);
  for (const id of unitIds) {
    const u = sk.units.find((x) => x.id === id)!;
    if (kind !== 'medkit' && !isActive(u)) continue;
    const lag = kind === 'medkit' ? (cap?.lag ?? 0.5) : u.lag;
    u.pending = { kind, at: sk.t + lag };
  }
  ack(sk, unitIds, ORDER_NAME[kind]);
  return true;
}

export function issueAim(sk: Skirmish, unitIds: number[], target: AimTarget): boolean {
  if (orderBlocker(sk, unitIds, 'aim')) return false;
  sk.cp -= orderCost(unitIds);
  for (const id of unitIds) {
    const u = sk.units.find((x) => x.id === id)!;
    if (isActive(u)) u.pending = { kind: 'aim', target, at: sk.t + u.lag };
  }
  ack(sk, unitIds, target.kind === 'unit' ? `${sk.units.find((x) => x.id === target.id)?.name ?? '敵'}を狙う` : 'あのあたりを撃つ');
  return true;
}

/** 戦場の好きな場所へ移動させる（近くに遮蔽物があればその陰に入る） */
export function issueMove(sk: Skirmish, unitIds: number[], x: number, y: number): boolean {
  if (orderBlocker(sk, unitIds, 'move')) return false;
  sk.cp -= orderCost(unitIds);
  const act = unitIds.map((id) => sk.units.find((u) => u.id === id)!).filter(isActive);
  act.forEach((u, i) => {
    const off = act.length > 1 ? (i - (act.length - 1) / 2) * 34 : 0;
    u.pending = { kind: 'move', x, y: y + off, at: sk.t + u.lag };
  });
  ack(sk, unitIds, '移動');
  return true;
}

/** 戦闘から離脱する */
export function abortBattle(sk: Skirmish): boolean {
  if (sk.outcome || sk.cp < ABORT_COST) return false;
  sk.cp -= ABORT_COST;
  sk.outcome = 'fled';
  return true;
}

/** 敵から見て遮蔽物の陰になる場所 */
function hideSpot(sk: Skirmish, c: Cover, side: 'ally' | 'enemy') {
  const foes = sk.units.filter((u) => u.side !== side && isActive(u));
  const fx = foes.length ? foes.reduce((a, u) => a + u.x, 0) / foes.length : side === 'ally' ? FIELD_W : 0;
  const fy = foes.length ? foes.reduce((a, u) => a + u.y, 0) / foes.length : FIELD_H / 2;
  const cx = c.x + c.w / 2, cy = c.y + c.h / 2;
  const dx = cx - fx, dy = cy - fy;
  const l = Math.hypot(dx, dy) || 1;
  const reach = Math.max(c.w, c.h) / 2 + 12;
  return {
    x: Math.max(8, Math.min(FIELD_W - 8, cx + (dx / l) * reach)),
    y: Math.max(14, Math.min(FIELD_H - 14, cy + (dy / l) * reach)),
  };
}

function applyOrder(sk: Skirmish, u: SUnit, p: Pending) {
  const covers = sk.covers.filter((c) => c.hp > 0);
  const byDist = (list: Cover[]) => list.sort((a, b) => dist(u, hideSpot(sk, a, u.side)) - dist(u, hideSpot(sk, b, u.side)));
  switch (p.kind) {
    case 'aim':
      u.aim = p.target;
      u.aimUntil = sk.t + AIM_SEC;
      return;
    case 'move': {
      const near = covers.filter((c) => dist({ x: c.x + c.w / 2, y: c.y + c.h / 2 }, p) < Math.max(c.w, c.h) / 2 + 30);
      const c = byDist(near)[0];
      u.dest = c ? hideSpot(sk, c, 'ally') : { x: Math.max(8, Math.min(FIELD_W - 8, p.x)), y: Math.max(14, Math.min(FIELD_H - 14, p.y)) };
      return;
    }
    case 'advance': {
      const c = byDist(covers.filter((c) => c.x > u.x + 30 && c.x < u.x + 240))[0];
      u.dest = c ? hideSpot(sk, c, 'ally') : { x: Math.min(640, u.x + 120), y: u.y };
      return;
    }
    case 'fallback': {
      if (u.x <= 70) {
        u.dest = { x: -10, y: u.y };
        u.leaving = true;
        return;
      }
      const c = byDist(covers.filter((c) => c.x + c.w < u.x - 20 && c.x > u.x - 260))[0];
      u.dest = c ? hideSpot(sk, c, 'ally') : { x: Math.max(20, u.x - 120), y: u.y };
      return;
    }
    case 'cover': {
      const c = byDist(covers)[0];
      if (c) u.dest = hideSpot(sk, c, 'ally');
      return;
    }
    case 'support':
      u.supportUntil = sk.t + 8;
      return;
    case 'charge': {
      const foes = enemies(sk).filter(isActive).sort((a, b) => dist(u, a) - dist(u, b));
      if (foes[0]) u.dest = { x: Math.max(20, foes[0].x - 60), y: foes[0].y };
      return;
    }
    case 'medkit':
      if (sk.medkits <= 0) return;
      sk.medkits -= 1;
      if (u.downed) {
        u.downed = false;
        u.revived = true;
        u.hp = Math.round(u.maxHp * 0.35);
        report(sk, u.id, 'まだやれる…！', 'info');
      } else {
        u.hp = Math.min(u.maxHp, u.hp + 50);
        u.lowWarned = u.hp < u.maxHp * 0.35;
      }
      return;
  }
}

// ───────── 1コマ進める ─────────

function pickTarget(sk: Skirmish, u: SUnit): { target: SUnit; area: boolean } | null {
  const foes = sk.units.filter((x) => x.side !== u.side && isActive(x));
  if (u.side === 'ally' && u.aim && u.aimUntil > sk.t) {
    if (u.aim.kind === 'unit') {
      const id = u.aim.id;
      const t = foes.find((x) => x.id === id);
      if (t) return { target: t, area: !canSee(sk, u, t) };
    } else {
      const id = u.aim.id;
      const m = sk.markers.find((x) => x.id === id);
      if (m) {
        const t = foes.filter((x) => dist(x, m) < 60).sort((a, b) => dist(a, m) - dist(b, m))[0];
        if (t) return { target: t, area: true };
      }
    }
  }
  let best: SUnit | null = null;
  let bestP = 0;
  for (const f of foes) {
    if (!canSee(sk, u, f)) continue;
    const p = hitChance(sk, u, f);
    if (p > bestP) {
      bestP = p;
      best = f;
    }
  }
  return best ? { target: best, area: false } : null;
}

function damageCover(sk: Skirmish, c: Cover, amount: number) {
  if (c.hp <= 0) return;
  c.hp = Math.max(0, c.hp - amount);
  const hiding = allies(sk).find((u) => isActive(u) && coverNear(sk, u) === c);
  if (c.hp === 0) {
    sk.events.push({ kind: 'break' });
    if (hiding) report(sk, hiding.id, `${COVER[c.kind].name}が壊れた！`, 'danger', { kind: 'cover', unitId: hiding.id });
  } else if (!c.warned && c.hp < c.maxHp * 0.3) {
    c.warned = true;
    if (hiding) report(sk, hiding.id, `${COVER[c.kind].name}が崩れそう`, 'warn', { kind: 'cover', unitId: hiding.id });
  }
}

function addFx(sk: Skirmish, u: SUnit, tx: number, ty: number, hit: boolean) {
  sk.fxSeq += 1;
  sk.fx.push({ id: sk.fxSeq, t: sk.t, gun: u.gun, x1: u.x, y1: u.y, x2: tx, y2: ty, hit, side: u.side });
}

function fire(sk: Skirmish, u: SUnit) {
  const r = sk.r;
  const gun = GUNS[u.gun];
  if (u.reloadUntil > sk.t) return;
  if (u.mag <= 0) {
    u.reloadUntil = sk.t + gun.reload;
    u.mag = gun.mag;
    if (u.side === 'ally') sk.events.push({ kind: 'reload' });
    return;
  }
  let rof = gun.rof * (u.supportUntil > sk.t ? 1.3 : 1);
  let dmgMul = (u.side === 'enemy' ? ENEMY_DMG : 1) * DMG_SCALE;
  const pick = pickTarget(sk, u);
  if (!pick) {
    u.cool = 0.3;
    if (u.side === 'enemy' && !u.dest) enemyMove(sk, u);
    return;
  }
  u.idle = 0;
  if (u.side === 'ally') {
    if (sk.ammo > 0) sk.ammo = Math.max(0, sk.ammo - gun.ammo);
    else {
      rof *= 0.4; // 弾切れ：拳銃で応戦
      dmgMul *= 0.6;
    }
  }
  u.cool = (1 / rof) * r.range(0.85, 1.15);
  u.mag -= 1;
  const { target, area } = pick;
  const p = hitChance(sk, u, target, area);
  const c = coverFor(sk, target, u);
  if (u.supportUntil > sk.t) target.suppressedUntil = sk.t + 3;
  sk.events.push({ kind: 'shot', gun: u.gun, side: u.side });
  const hit = r.next() < p;
  addFx(sk, u, target.x + (hit ? 0 : r.range(-18, 18)), target.y + (hit ? 0 : r.range(-18, 18)), hit);
  if (hit) {
    sk.events.push({ kind: 'hit' });
    target.hp -= gun.dmg * r.range(0.85, 1.15) * dmgMul;
    if (c) damageCover(sk, c, gun.dmg * 0.1 * gun.coverDmg);
    // 遮蔽物があるのに横から撃たれた
    if (target.side === 'ally' && !c && coverNear(sk, target) && sk.t - target.flankWarnAt > 8 && target.hp > 0) {
      target.flankWarnAt = sk.t;
      report(sk, target.id, '横から撃たれている！', 'warn', { kind: 'cover', unitId: target.id });
    }
    if (target.hp <= 0) {
      target.hp = 0;
      target.downed = true;
      target.dest = null;
      target.pending = null;
      sk.events.push({ kind: 'down' });
      if (u.side === 'ally') {
        u.kills += 1;
        if (sk.t - sk.lastKillReport > 3) {
          sk.lastKillReport = sk.t;
          report(sk, u.id, `${target.name}を倒した`, 'info');
        }
      } else {
        target.bleedUntil = sk.t + BLEED_SEC;
        report(sk, target.id, `やられた……！（${BLEED_SEC}秒以内に手当てを）`, 'danger', sk.medkits > 0 ? { kind: 'medkit', unitId: target.id } : undefined);
      }
    } else if (target.side === 'ally' && !target.lowWarned && target.hp < target.maxHp * 0.35) {
      target.lowWarned = true;
      report(sk, target.id, 'もう持たない！', 'danger', { kind: 'fallback', unitId: target.id });
    }
  } else if (c) {
    damageCover(sk, c, gun.dmg * 0.35 * gun.coverDmg);
  }
}

/** 敵の動き：相手が見えないと詰めてくる。軽装の敵は横に回り込む */
function enemyMove(sk: Skirmish, u: SUnit) {
  u.idle += 0.3;
  if (u.idle < 2.5) return;
  u.idle = 0;
  const r = sk.r;
  if (u.role === 'anchor' && u.x < 520) return;
  const covers = sk.covers.filter((c) => c.hp > 0 && !COVER[c.kind].tall && c.x + c.w < u.x - 20 && c.x > Math.max(200, u.x - 240));
  let c: Cover | undefined;
  if (u.role === 'flanker') {
    // 味方の上下の端に近い遮蔽物を選ぶ
    const ay = allies(sk).filter(isActive).reduce((a, x) => a + x.y, 0) / Math.max(1, allies(sk).filter(isActive).length);
    const wantTop = ay > FIELD_H / 2;
    c = covers.sort((a, b) => (wantTop ? a.y - b.y : b.y - a.y))[0];
  } else c = covers.sort((a, b) => b.x - a.x)[0];
  if (c) u.dest = hideSpot(sk, c, 'enemy');
  else u.dest = { x: Math.max(220, u.x - 90), y: Math.max(20, Math.min(FIELD_H - 20, u.y + r.range(-60, 60))) };
}

function scan(sk: Skirmish) {
  const cap = captainOf(sk);
  sk.markers = sk.markers.filter((m) => m.until > sk.t);
  for (const e of enemies(sk).filter(isActive)) {
    if (cap && canSee(sk, cap, e)) {
      sk.markers = sk.markers.filter((m) => m.enemyId !== e.id);
      continue;
    }
    const spotter = allies(sk).find((a) => isActive(a) && !a.captain && canSee(sk, a, e));
    if (!spotter) continue;
    const eagle = spotter.traits.includes('eagle');
    const jitter = eagle ? 6 : 25;
    const x = e.x + sk.r.range(-jitter, jitter);
    const y = e.y + sk.r.range(-jitter, jitter);
    const old = sk.markers.find((m) => m.enemyId === e.id);
    const until = sk.t + (eagle ? 9 : 5);
    let mid: number;
    if (old) {
      Object.assign(old, { x, y, until, from: spotter.name });
      mid = old.id;
    } else {
      sk.markerSeq += 1;
      mid = sk.markerSeq;
      sk.markers.push({ id: mid, x, y, enemyId: e.id, from: spotter.name, until });
    }
    if (!sk.spotted.has(e.id)) {
      sk.spotted.add(e.id);
      const what = eagle ? `${e.name}（${GUNS[e.gun].name}）` : '敵';
      report(sk, spotter.id, `${direction(x, y)}に${what}！`, 'info', { kind: 'aimMarker', markerId: mid, unitId: spotter.id });
    }
  }
}

function zoneAt(sk: Skirmish, x: number, y: number) {
  return sk.zones.find((z) => x >= z.x && x <= z.x + z.w && y >= z.y && y <= z.y + z.h);
}

export function step(sk: Skirmish, dt = DT) {
  if (sk.outcome) return;
  sk.t += dt;
  if (sk.cp < CP_MAX) {
    sk.cpProgress += dt / sk.cpPeriod;
    if (sk.cpProgress >= 1) {
      sk.cpProgress -= 1;
      sk.cp += 1;
    }
  } else sk.cpProgress = 0;
  sk.fx = sk.fx.filter((f) => sk.t - f.t < 0.7);

  for (const u of sk.units) {
    if (u.pending && sk.t >= u.pending.at) {
      const p = u.pending;
      u.pending = null;
      if (isActive(u) || p.kind === 'medkit') applyOrder(sk, u, p);
    }
    if (u.downed && u.side === 'ally' && !u.critical && u.bleedUntil > 0 && sk.t >= u.bleedUntil) {
      u.critical = true;
      report(sk, u.id, '（応答がない……重体だ）', 'danger');
    }
    if (!isActive(u)) continue;
    if (u.dest) {
      const dx = u.dest.x - u.x, dy = u.dest.y - u.y;
      const d = Math.hypot(dx, dy);
      const slow = zoneAt(sk, u.x, u.y)?.kind === 'water' ? 0.45 : 1;
      const mv = u.speed * slow * dt;
      if (d <= mv) {
        u.x = u.dest.x;
        u.y = u.dest.y;
        u.dest = null;
        if (u.leaving) {
          u.withdrawn = true;
          report(sk, u.id, '戦場から離れた', 'info');
        }
      } else {
        u.x += (dx / d) * mv;
        u.y += (dy / d) * mv;
      }
    }
  }
  for (const u of sk.units) {
    if (!isActive(u) || u.leaving) continue;
    u.cool -= dt;
    if (u.cool <= 0) fire(sk, u);
  }

  if (sk.t >= sk.scanAt) {
    sk.scanAt = sk.t + 1;
    scan(sk);
  }
  if (!sk.ammoWarned && sk.ammo < sk.ammoStart * 0.2) {
    sk.ammoWarned = true;
    const c = captainOf(sk);
    if (c) report(sk, c.id, '弾が残り少ない！', 'warn');
  }
  if (!sk.reinforced && sk.reinforce.length > 0 && sk.t >= sk.reinforceAt) {
    sk.reinforced = true;
    let id = Math.max(...sk.units.map((u) => u.id));
    sk.reinforce.forEach((e, i) => {
      const u = baseUnit(++id, 'enemy', e.name, e.gun, e.power, [], FIELD_W - 12, 50 + i * 70, e.hp, e.hp, sk.night);
      u.cool = 1.5;
      sk.units.push(u);
    });
    const c = captainOf(sk);
    if (c) report(sk, c.id, '敵の増援だ！', 'warn');
  }

  if (enemies(sk).every((e) => !isActive(e))) sk.outcome = 'win';
  else if (allies(sk).every((a) => !isActive(a))) sk.outcome = allies(sk).some((a) => a.withdrawn) ? 'fled' : 'lose';
  else if (sk.t > 300) sk.outcome = 'fled'; // 長引きすぎたら撤収
}

/** 最後まで自動で進める（テスト・早送り用） */
export function runSkirmish(sk: Skirmish, maxSec = 400) {
  while (!sk.outcome && sk.t < maxSec) {
    step(sk);
    sk.events.length = 0;
  }
  return sk;
}
