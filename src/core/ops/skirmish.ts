import { rng, type Rng } from '../rng';
import { GUNS, bandOf, type GunId, type TraitId } from './gear';

/** 戦場の大きさ（画面の座標と同じ） */
export const FIELD_W = 900;
export const FIELD_H = 250;
export const DT = 0.1;
export const AIM_SEC = 6;
export const CP_MAX = 6;
export const ABORT_COST = 3;
/** 敵の攻撃の強さ（味方より少し弱くして遊びやすく） */
const ENEMY_DMG = 0.6;
/** 全体の威力（戦闘を1分前後で終わらせる） */
const DMG_SCALE = 0.9;

export type CoverKind = 'crate' | 'sandbag' | 'container' | 'wall';
export const COVER: Record<CoverKind, { name: string; hp: number; protect: number; tall: boolean; w: number; h: number }> = {
  crate: { name: '木箱', hp: 60, protect: 0.35, tall: false, w: 26, h: 34 },
  sandbag: { name: '土嚢', hp: 140, protect: 0.45, tall: false, w: 30, h: 26 },
  container: { name: 'コンテナ', hp: 320, protect: 0.55, tall: true, w: 80, h: 40 },
  wall: { name: 'コンクリート壁', hp: 900, protect: 0.6, tall: true, w: 16, h: 60 },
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
  cover: '一番近い遮蔽物に隠れる',
  support: 'その場で撃ち続け、撃った敵の命中を下げる',
  charge: '一番近い敵に詰め寄る',
  medkit: '救急キットで回復する。倒れた隊員も起こせる',
};
export const ORDER_IDS = Object.keys(ORDER_NAME) as OrderKind[];

export type AimTarget = { kind: 'unit'; id: number } | { kind: 'marker'; id: number };

type Pending = { kind: OrderKind; at: number } | { kind: 'aim'; target: AimTarget; at: number };

export type TrustWord = 'distrust' | 'normal' | 'loyal' | 'devoted';

export interface SUnit {
  id: number;
  side: 'ally' | 'enemy';
  name: string;
  mercId?: number;
  gun: GunId;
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
  dest: { x: number; y: number } | null;
  leaving: boolean;
  pending: Pending | null;
  aim: AimTarget | null;
  aimUntil: number;
  supportUntil: number;
  suppressedUntil: number;
  downed: boolean;
  withdrawn: boolean;
  lowWarned: boolean;
  kills: number;
  idle?: number;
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
export interface SReport {
  id: number;
  t: number;
  unitId: number;
  text: string;
  kind: ReportKind;
}

export interface Skirmish {
  t: number;
  r: Rng;
  units: SUnit[];
  covers: Cover[];
  markers: Marker[];
  reports: SReport[];
  reportSeq: number;
  markerSeq: number;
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
}

const accOf = (power: number, traits: TraitId[]) => (power / 60) * (traits.includes('precise') ? 1.15 : 1);
const speedOf = (gun: GunId, traits: TraitId[]) => 48 * GUNS[gun].speed * (traits.includes('swift') ? 1.3 : 1);

export function createSkirmish(o: SkirmishSetup): Skirmish {
  const r = rng(o.seed);
  const covers: Cover[] = [];
  let cid = 0;
  const addCover = (kind: CoverKind, cx: number, cy: number) => {
    const c = COVER[kind];
    const x = Math.round(Math.max(4, Math.min(FIELD_W - c.w - 4, cx - c.w / 2)));
    const y = Math.round(Math.max(18, Math.min(FIELD_H - c.h - 18, cy - c.h / 2)));
    covers.push({ id: ++cid, kind, x, y, w: c.w, h: c.h, hp: c.hp, maxHp: c.hp, warned: false });
    return covers[covers.length - 1];
  };
  const sight = (base: number, traits: TraitId[]) => base * (o.night ? 0.8 : 1) * (traits.includes('eagle') ? 1.25 : 1);

  // 味方：左側。半分は遮蔽物の陰から始める
  const units: SUnit[] = [];
  let uid = 0;
  const n = o.allies.length;
  o.allies.forEach((a, i) => {
    const y = 40 + ((FIELD_H - 80) * (i + 0.5)) / Math.max(1, n) + r.range(-10, 10);
    let x = r.range(60, 140);
    if (i % 2 === 0) {
      const c = addCover(r.next() < 0.5 ? 'crate' : 'sandbag', x + 30, y);
      x = c.x - 14;
    }
    units.push({
      id: ++uid, side: 'ally', name: a.name, mercId: a.mercId, gun: a.gun, x, y, hp: a.hp, maxHp: a.maxHp,
      power: a.power, traits: a.traits, trust: a.trust, captain: a.captain, lag: a.lag,
      acc: accOf(a.power, a.traits), speed: speedOf(a.gun, a.traits),
      sight: sight(a.captain ? 580 : 480, a.traits), cool: r.range(0.2, 1.2), dest: null, leaving: false,
      pending: null, aim: null, aimUntil: 0, supportUntil: 0, suppressedUntil: 0, downed: a.hp <= 0, withdrawn: false,
      lowWarned: false, kills: 0,
    });
  });
  // 中央の大きな遮蔽物
  addCover(r.next() < 0.7 ? 'container' : 'wall', r.range(390, 470), r.range(70, 180));
  addCover(r.next() < 0.5 ? 'crate' : 'sandbag', r.range(250, 330), r.range(40, 210));

  // 敵：右側
  const placeEnemy = (e: EnemySpec, i: number, count: number, x0: number) => {
    const y = 35 + ((FIELD_H - 70) * (i + 0.5)) / Math.max(1, count) + r.range(-12, 12);
    let x = x0 + r.range(0, 200);
    if (r.next() < 0.55 && x0 < 800) {
      const c = addCover(r.next() < 0.5 ? 'crate' : 'sandbag', x - 26, y);
      x = c.x + c.w + 12;
    }
    units.push({
      id: ++uid, side: 'enemy', name: e.name, gun: e.gun, x: Math.min(FIELD_W - 20, x), y, hp: e.hp, maxHp: e.hp,
      power: e.power, traits: [], trust: 'normal', captain: false, lag: 0, acc: accOf(e.power, []), speed: speedOf(e.gun, []),
      sight: 480 * (o.night ? 0.8 : 1), cool: r.range(0.5, 2), dest: null, leaving: false, pending: null, aim: null,
      aimUntil: 0, supportUntil: 0, suppressedUntil: 0, downed: false, withdrawn: false, lowWarned: false, kills: 0,
    });
  };
  o.enemies.forEach((e, i) => placeEnemy(e, i, o.enemies.length, 620));

  return {
    t: 0, r, units, covers, markers: [], reports: [], reportSeq: 0, markerSeq: 0,
    cp: 3, cpProgress: 0, cpPeriod: o.cpPeriod, night: o.night, ammo: o.ammo, ammoStart: Math.max(1, o.ammo),
    ammoWarned: false, medkits: o.medkits, outcome: null, reinforce: o.reinforce ?? [], reinforceAt: 25,
    reinforced: false, lastKillReport: -99, scanAt: 0, spotted: new Set(),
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
  const range = a.sight * (b.traits.includes('stealthy') ? 0.8 : 1);
  return dist(a, b) <= range && lineOfSight(sk, a.x, a.y, b.x, b.y);
}

/** 隊長に見えている敵（画面ではっきり見える） */
export function seenByCaptain(sk: Skirmish, e: SUnit) {
  const c = captainOf(sk);
  return !!c && canSee(sk, c, e);
}

/** 撃たれる側が隠れている遮蔽物（撃つ側との間にあるもの） */
export function coverFor(sk: Skirmish, u: SUnit, shooter: { x: number }): Cover | null {
  for (const c of sk.covers) {
    if (c.hp <= 0) continue;
    const cx = c.x + c.w / 2, cy = c.y + c.h / 2;
    if (Math.abs(u.x - cx) > c.w / 2 + 22 || Math.abs(u.y - cy) > c.h / 2 + 22) continue;
    if ((cx - u.x) * (shooter.x - u.x) >= 0 || Math.abs(cx - u.x) < c.w / 2) return c;
  }
  return null;
}

export function hitChance(sk: Skirmish, a: SUnit, b: { x: number; y: number } & Partial<SUnit>, area = false) {
  const base = GUNS[a.gun].range[bandOf(dist(a, b))];
  let p = base * a.acc * (sk.night ? 0.85 : 1);
  if (a.dest) p *= 0.8;
  if (a.suppressedUntil > sk.t) p *= 0.7;
  if (b.id !== undefined) {
    const c = coverFor(sk, b as SUnit, a);
    if (c) p *= 1 - COVER[c.kind].protect;
  }
  if (area) p *= 0.4;
  return Math.max(0.02, Math.min(0.95, p));
}

// ───────── 報告 ─────────

function report(sk: Skirmish, unitId: number, text: string, kind: ReportKind) {
  sk.reportSeq += 1;
  sk.reports = [...sk.reports, { id: sk.reportSeq, t: sk.t, unitId, text, kind }].slice(-8);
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

export function orderBlocker(sk: Skirmish, unitIds: number[], kind: OrderKind | 'aim'): string | null {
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
  const who = unitIds.length > 1 ? cap : sk.units.find((x) => x.id === unitIds[0]);
  if (who) report(sk, who.id, (unitIds.length > 1 ? '全員、' : '') + ACK[who.trust](ORDER_NAME[kind]), 'ack');
  return true;
}

export function issueAim(sk: Skirmish, unitIds: number[], target: AimTarget): boolean {
  if (orderBlocker(sk, unitIds, 'aim')) return false;
  sk.cp -= orderCost(unitIds);
  for (const id of unitIds) {
    const u = sk.units.find((x) => x.id === id)!;
    if (!isActive(u)) continue;
    u.pending = { kind: 'aim', target, at: sk.t + u.lag };
  }
  const cap = captainOf(sk);
  const who = unitIds.length > 1 ? cap : sk.units.find((x) => x.id === unitIds[0]);
  const what = target.kind === 'unit' ? `${sk.units.find((x) => x.id === target.id)?.name ?? '敵'}を狙う` : 'あのあたりを撃つ';
  if (who) report(sk, who.id, (unitIds.length > 1 ? '全員、' : '') + ACK[who.trust](what), 'ack');
  return true;
}

/** 戦闘から離脱する */
export function abortBattle(sk: Skirmish): boolean {
  if (sk.outcome || sk.cp < ABORT_COST) return false;
  sk.cp -= ABORT_COST;
  sk.outcome = 'fled';
  return true;
}

const sideX = (c: Cover) => c.x - 14;

function applyOrder(sk: Skirmish, u: SUnit, p: Pending) {
  const covers = sk.covers.filter((c) => c.hp > 0);
  const near = (list: Cover[]) => list.sort((a, b) => dist(u, { x: sideX(a), y: a.y + a.h / 2 }) - dist(u, { x: sideX(b), y: b.y + b.h / 2 }))[0];
  switch (p.kind) {
    case 'aim':
      u.aim = p.target;
      u.aimUntil = sk.t + AIM_SEC;
      return;
    case 'advance': {
      const c = near(covers.filter((c) => sideX(c) > u.x + 30 && sideX(c) < u.x + 280 && sideX(c) < 600));
      u.dest = c ? { x: sideX(c), y: c.y + c.h / 2 } : { x: Math.min(560, u.x + 130), y: u.y };
      return;
    }
    case 'fallback': {
      if (u.x <= 70) {
        u.dest = { x: -10, y: u.y };
        u.leaving = true;
        return;
      }
      const c = near(covers.filter((c) => sideX(c) < u.x - 30 && sideX(c) > u.x - 280));
      u.dest = c ? { x: sideX(c), y: c.y + c.h / 2 } : { x: Math.max(20, u.x - 130), y: u.y };
      return;
    }
    case 'cover': {
      const c = near(covers.filter((c) => sideX(c) < 620));
      if (c) u.dest = { x: sideX(c), y: c.y + c.h / 2 };
      return;
    }
    case 'support':
      u.supportUntil = sk.t + 6;
      return;
    case 'charge': {
      const foes = enemies(sk).filter(isActive).sort((a, b) => dist(u, a) - dist(u, b));
      if (foes[0]) u.dest = { x: Math.max(20, foes[0].x - 70), y: foes[0].y };
      return;
    }
    case 'medkit':
      if (sk.medkits <= 0) return;
      sk.medkits -= 1;
      if (u.downed) {
        u.downed = false;
        u.hp = Math.round(u.maxHp * 0.3);
        report(sk, u.id, 'まだやれる…！', 'info');
      } else {
        u.hp = Math.min(u.maxHp, u.hp + 45);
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
  const hiding = allies(sk).find((u) => isActive(u) && Math.abs(u.x - (c.x + c.w / 2)) < c.w / 2 + 24 && Math.abs(u.y - (c.y + c.h / 2)) < c.h / 2 + 24);
  if (c.hp === 0) {
    if (hiding) report(sk, hiding.id, `${COVER[c.kind].name}が壊れた！`, 'danger');
  } else if (!c.warned && c.hp < c.maxHp * 0.3) {
    c.warned = true;
    if (hiding) report(sk, hiding.id, `${COVER[c.kind].name}が崩れそう`, 'warn');
  }
}

function fire(sk: Skirmish, u: SUnit) {
  const r = sk.r;
  const gun = GUNS[u.gun];
  let rof = gun.rof * (u.supportUntil > sk.t ? 1.3 : 1);
  let dmgMul = u.side === 'enemy' ? ENEMY_DMG : 1;
  if (u.side === 'ally') {
    if (sk.ammo > 0) sk.ammo = Math.max(0, sk.ammo - gun.ammo);
    else {
      rof *= 0.4; // 弾切れ：拳銃で応戦
      dmgMul *= 0.6;
    }
  }
  const pick = pickTarget(sk, u);
  if (!pick) {
    u.cool = 0.3;
    if (u.side === 'enemy' && !u.dest) {
      u.idle = (u.idle ?? 0) + 0.3;
      if (u.idle > 3) {
        u.idle = 0;
        // 敵は相手が見えないと、左の遮蔽物へ詰めてくる
        const c = sk.covers
          .filter((c) => c.hp > 0 && !COVER[c.kind].tall && c.x + c.w + 14 < u.x - 20 && c.x + c.w + 14 > Math.max(280, u.x - 260))
          .sort((a, b) => b.x - a.x)[0];
        const y = Math.max(25, Math.min(FIELD_H - 25, u.y + sk.r.range(-60, 60)));
        u.dest = c ? { x: c.x + c.w + 14, y: c.y + c.h / 2 } : { x: Math.max(280, u.x - 90), y };
      }
    }
    return;
  }
  u.idle = 0;
  u.cool = (1 / rof) * r.range(0.85, 1.15);
  const { target, area } = pick;
  const p = hitChance(sk, u, target, area);
  const c = coverFor(sk, target, u);
  if (u.supportUntil > sk.t) target.suppressedUntil = sk.t + 3;
  if (r.next() < p) {
    target.hp -= gun.dmg * DMG_SCALE * r.range(0.85, 1.15) * dmgMul;
    if (c) damageCover(sk, c, gun.dmg * 0.1 * gun.coverDmg);
    if (target.hp <= 0) {
      target.hp = 0;
      target.downed = true;
      target.dest = null;
      target.pending = null;
      if (u.side === 'ally') {
        u.kills += 1;
        if (sk.t - sk.lastKillReport > 3) {
          sk.lastKillReport = sk.t;
          report(sk, u.id, `${target.name}を倒した`, 'info');
        }
      } else {
        report(sk, target.id, 'やられた……！', 'danger');
      }
    } else if (target.side === 'ally' && !target.lowWarned && target.hp < target.maxHp * 0.35) {
      target.lowWarned = true;
      report(sk, target.id, 'もう持たない！', 'danger');
    }
  } else if (c) {
    damageCover(sk, c, gun.dmg * 0.35 * gun.coverDmg);
  }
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
    const jitter = spotter.traits.includes('eagle') ? 8 : 25;
    const x = e.x + sk.r.range(-jitter, jitter);
    const y = e.y + sk.r.range(-jitter, jitter);
    const old = sk.markers.find((m) => m.enemyId === e.id);
    const until = sk.t + (spotter.traits.includes('eagle') ? 8 : 5);
    if (old) Object.assign(old, { x, y, until, from: spotter.name });
    else {
      sk.markerSeq += 1;
      sk.markers.push({ id: sk.markerSeq, x, y, enemyId: e.id, from: spotter.name, until });
    }
    if (!sk.spotted.has(e.id)) {
      sk.spotted.add(e.id);
      report(sk, spotter.id, `${direction(x, y)}に敵！`, 'info');
    }
  }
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

  for (const u of sk.units) {
    if (u.pending && sk.t >= u.pending.at) {
      const p = u.pending;
      u.pending = null;
      if (isActive(u) || p.kind === 'medkit') applyOrder(sk, u, p);
    }
    if (!isActive(u)) continue;
    if (u.dest) {
      const dx = u.dest.x - u.x, dy = u.dest.y - u.y;
      const d = Math.hypot(dx, dy);
      const mv = u.speed * dt;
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
      sk.units.push({
        id: ++id, side: 'enemy', name: e.name, gun: e.gun, x: FIELD_W - 15, y: 50 + i * 70, hp: e.hp, maxHp: e.hp,
        power: e.power, traits: [], trust: 'normal', captain: false, lag: 0, acc: accOf(e.power, []), speed: speedOf(e.gun, []),
        sight: 480 * (sk.night ? 0.8 : 1), cool: 1.5, dest: null, leaving: false, pending: null, aim: null, aimUntil: 0,
        supportUntil: 0, suppressedUntil: 0, downed: false, withdrawn: false, lowWarned: false, kills: 0,
      });
    });
    const c = captainOf(sk);
    if (c) report(sk, c.id, '敵の増援だ！', 'warn');
  }

  if (enemies(sk).every((e) => !isActive(e))) sk.outcome = 'win';
  else if (allies(sk).every((a) => !isActive(a))) sk.outcome = allies(sk).some((a) => a.withdrawn) ? 'fled' : 'lose';
  else if (sk.t > 240) sk.outcome = 'fled'; // 長引きすぎたら撤収
}

/** 最後まで自動で進める（テスト・早送り用） */
export function runSkirmish(sk: Skirmish, maxSec = 300) {
  while (!sk.outcome && sk.t < maxSec) step(sk);
  return sk;
}
