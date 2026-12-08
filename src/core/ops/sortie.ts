import { rng, type Rng } from '../rng';
import { makeMerc, trustTier, type Merc } from '../people';
import type { Mission } from '../missions';
import type { GameState, Resources } from '../types';
import { GUNS, bandOf, battleStats, soldierOf, type GunId, type TraitId } from './gear';

/**
 * 横スクロールの任務。部隊は自動で右へ進み、敵の群れと撃ち合う。
 * プレイヤーにできるのは「隠れる」「回復」と、瀕死の隊員の「救出」だけ。
 */

export const WORLD_H = 300;
export const AREA_W = 1100;
export const AREAS = 3;
export const WORLD_W = AREA_W * AREAS;
export const DT = 0.1;
export const DOWN_SEC = 15;
export const MAX_SQUAD = 4;
export const OP_MAX_AMMO = 40;
export const OP_MEDKITS = 3;
export const AREA_NAME = ['上陸地点', '前線', '目標地点'];

const ALLY_SIGHT = 560;
const ENEMY_SIGHT = 520;
const ALLY_DMG = 1.4;
const ENEMY_DMG = 0.5;
/** 瀕死のときに撃たれると死ぬ確率 */
const FATAL_CHANCE = 0.4;
const HIDE_TAKEN = 0.35;
const HIDE_ROF = 0.4;
const MEDKIT_HEAL = 55;

export type Objective = 'raid' | 'rescue' | 'destroy';
export const OBJECTIVE_NAME: Record<Objective, string> = { raid: '制圧', rescue: '救出', destroy: '破壊' };
export const OBJECTIVE_DESC: Record<Objective, string> = {
  raid: '目標地点の指揮官を倒す',
  rescue: '目標地点の指揮官を倒し、要人を連れ帰る',
  destroy: '目標地点の指揮官を倒し、施設を壊す',
};
export const objectiveOf = (m: Mission): Objective =>
  m.kind === 'escort' || m.kind === 'capture' ? 'rescue' : m.kind === 'salvage' || m.kind === 'special' ? 'destroy' : 'raid';
const PLACES = ['北の石油リグ', '密輸港', '岩礁の砦', '廃棄プラットフォーム'];
export const placeOf = (m: Mission) => PLACES[m.seed % PLACES.length];

export type AllyState = 'fight' | 'hide' | 'down' | 'rescuing' | 'carrying' | 'out' | 'dead';
export const STATE_NAME: Record<AllyState, string> = {
  fight: '交戦中',
  hide: '隠れている',
  down: '瀕死',
  rescuing: '救出に向かっている',
  carrying: '仲間を運んでいる',
  out: '戦線離脱（無事）',
  dead: '死亡',
};

export type EnemyKind = 'grunt' | 'elite' | 'boss';

export interface Fighter {
  id: number;
  side: 'ally' | 'enemy';
  name: string;
  gun: GunId;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  power: number;
  acc: number;
  speed: number;
  cool: number;
  mag: number;
  reloadUntil: number;
  // 味方
  mercId?: number;
  traits: TraitId[];
  trust: number;
  state: AllyState;
  downUntil: number;
  rescueOf: number | null; // 救出している相手
  carriedBy: number | null;
  lowWarned: boolean;
  kills: number;
  // 敵
  kind: EnemyKind;
  area: number;
  awake: boolean;
  rusher: boolean;
  alive: boolean;
}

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

export type SoundEvent =
  | { kind: 'shot'; gun: GunId; side: 'ally' | 'enemy' }
  | { kind: 'reload' }
  | { kind: 'hit' }
  | { kind: 'break' }
  | { kind: 'radio'; danger: boolean }
  | { kind: 'down' };

export interface Line {
  id: number;
  t: number;
  unitId: number;
  text: string;
  danger: boolean;
}

export interface Pop {
  id: number;
  t: number;
  x: number;
  y: number;
  text: string;
}

export interface Prop {
  x: number;
  y: number;
  w: number;
  h: number;
  kind: 'crate' | 'sandbag' | 'container' | 'wall' | 'barrel';
}

export interface Sortie {
  missionId: number;
  title: string;
  place: string;
  objective: Objective;
  stars: number;
  seed: number;
  r: Rng;
  t: number;
  squadX: number;
  area: number;
  allies: Fighter[];
  enemies: Fighter[];
  props: Prop[];
  fx: ShotFx[];
  fxSeq: number;
  pops: Pop[];
  popSeq: number;
  lines: Line[];
  lineSeq: number;
  events: SoundEvent[];
  ammo: number;
  ammoTaken: number;
  medkits: number;
  kills: number;
  streak: { n: number; at: number };
  slowUntil: number;
  outcome: null | 'win' | 'lose' | 'retreat';
  areaAnnounced: number;
}

export interface SquadChoice {
  mercId: number;
  gun: GunId;
}

// ───────── 作る ─────────

function blank(id: number, side: 'ally' | 'enemy', name: string, gun: GunId, x: number, y: number, hp: number, power: number, acc: number, speed: number): Fighter {
  return {
    id, side, name, gun, x, y, hp, maxHp: hp, power, acc, speed, cool: 0.5 + (id % 5) * 0.2, mag: GUNS[gun].mag, reloadUntil: 0,
    traits: [], trust: 50, state: 'fight', downUntil: 0, rescueOf: null, carriedBy: null, lowWarned: false, kills: 0,
    kind: 'grunt', area: 0, awake: side === 'ally', rusher: false, alive: true,
  };
}

const LANES = [70, 125, 180, 235];
const GRUNT_NAMES = ['敵兵', '敵兵', '歩哨', '傭兵', '敵兵'];

export function createSortie(s: GameState, m: Mission, picks: SquadChoice[]): Sortie {
  const r = rng(m.seed ^ 0x51de);
  const allies: Fighter[] = picks.slice(0, MAX_SQUAD).map((p, i) => {
    const merc = s.mercs.find((x) => x.id === p.mercId)!;
    const st = soldierOf(merc);
    const bs = battleStats(st.power, st.traits, p.gun);
    const f = blank(i + 1, 'ally', merc.name, p.gun, 140 - (i % 2) * 30, LANES[i], bs.hp, st.power, bs.acc, bs.speed);
    Object.assign(f, { mercId: merc.id, traits: st.traits, trust: merc.trust });
    return f;
  });
  const enemies: Fighter[] = [];
  const props: Prop[] = [];
  let id = 100;
  const stars = m.stars;
  const gruntGuns: GunId[] = stars >= 3 ? ['ar', 'ar', 'smg', 'sg', 'smg'] : ['ar', 'smg', 'hg', 'hg', 'sg'];
  const addEnemy = (kind: EnemyKind, area: number, x: number, y: number) => {
    const gun: GunId = kind === 'boss' ? 'mg' : kind === 'elite' ? r.pick(['mg', 'sr'] as GunId[]) : r.pick(gruntGuns);
    const power = kind === 'boss' ? 45 + stars * 8 : kind === 'elite' ? 38 + stars * 7 : 24 + stars * 5;
    const hp = kind === 'boss' ? 260 + stars * 70 : kind === 'elite' ? 80 + stars * 18 : 22 + stars * 5;
    const name = kind === 'boss' ? '敵の指揮官' : kind === 'elite' ? (gun === 'mg' ? '機関銃手' : '狙撃手') : r.pick(GRUNT_NAMES);
    const e = blank(++id, 'enemy', name, gun, x, y, hp, power, 0.45 + power / 100, 40);
    Object.assign(e, { kind, area, rusher: kind === 'grunt' && (gun === 'smg' || gun === 'sg') && r.next() < 0.6 });
    enemies.push(e);
  };
  for (let a = 0; a < AREAS; a++) {
    const x0 = a * AREA_W;
    // 遮蔽物（見た目と敵の居場所）
    for (let i = 0; i < 6; i++) {
      const kind = a === 0 ? r.pick(['crate', 'barrel', 'sandbag'] as const) : a === 1 ? r.pick(['container', 'crate', 'sandbag'] as const) : r.pick(['wall', 'sandbag', 'crate'] as const);
      const size = { crate: [26, 26], barrel: [18, 22], sandbag: [34, 20], container: [70, 34], wall: [16, 54] }[kind];
      props.push({ x: x0 + 380 + i * 120 + r.range(-30, 30), y: r.range(55, 245), w: size[0], h: size[1], kind });
    }
    // 雑兵の群れ（2〜3群）
    const groups = a === 0 ? 2 : 3;
    for (let g = 0; g < groups; g++) {
      const gx = x0 + 560 + g * 220 + r.range(-40, 40);
      const n = 3 + Math.floor(stars / 2) + r.int(0, 2);
      for (let k = 0; k < n; k++) addEnemy('grunt', a, gx + r.range(0, 90), r.pick(LANES) + r.range(-18, 18));
    }
    const elites = a === 0 ? (stars >= 3 ? 1 : 0) : Math.min(3, 1 + Math.floor(stars / 2));
    for (let k = 0; k < elites; k++) addEnemy('elite', a, x0 + r.range(820, 1040), r.pick(LANES));
    if (a === AREAS - 1) addEnemy('boss', a, x0 + 1020, 150);
  }
  const ammo = Math.min(OP_MAX_AMMO, Math.floor(s.resources.ammo));
  return {
    missionId: m.id, title: m.title, place: placeOf(m), objective: objectiveOf(m), stars, seed: m.seed, r, t: 0,
    squadX: 140, area: 0, allies, enemies, props, fx: [], fxSeq: 0, pops: [], popSeq: 0, lines: [], lineSeq: 0, events: [],
    ammo, ammoTaken: ammo, medkits: OP_MEDKITS, kills: 0, streak: { n: 0, at: -9 }, slowUntil: 0, outcome: null, areaAnnounced: -1,
  };
}

// ───────── 状態 ─────────

export const canShoot = (f: Fighter) => f.side === 'enemy' ? f.alive && f.awake : f.state === 'fight' || f.state === 'hide';
export const isFighting = (f: Fighter) => f.state === 'fight' || f.state === 'hide' || f.state === 'rescuing' || f.state === 'carrying';
const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

function say(so: Sortie, unitId: number, text: string, danger = false) {
  so.lineSeq += 1;
  so.lines = [...so.lines, { id: so.lineSeq, t: so.t, unitId, text, danger }].slice(-6);
  so.events.push({ kind: 'radio', danger });
}

function pop(so: Sortie, x: number, y: number, text: string) {
  so.popSeq += 1;
  so.pops.push({ id: so.popSeq, t: so.t, x, y, text });
}

export function hitChance(so: Sortie, a: Fighter, b: Fighter) {
  let p = GUNS[a.gun].range[bandOf(dist(a, b))] * a.acc;
  if (b.side === 'ally' && b.state === 'hide') p *= 0.5;
  if (b.side === 'ally' && (b.state === 'rescuing' || b.state === 'carrying')) p *= 1.2;
  if (b.state === 'down') p *= 0.8;
  return Math.max(0.03, Math.min(0.95, p));
}

// ───────── プレイヤーの操作 ─────────

export function hideBlocker(so: Sortie, id: number): string | null {
  const a = so.allies.find((x) => x.id === id);
  if (!a || so.outcome) return '選べない';
  if (a.state !== 'fight' && a.state !== 'hide') return STATE_NAME[a.state];
  return null;
}

/** 隠れる／戦闘に戻る を切り替える */
export function toggleHide(so: Sortie, id: number): boolean {
  if (hideBlocker(so, id)) return false;
  const a = so.allies.find((x) => x.id === id)!;
  a.state = a.state === 'hide' ? 'fight' : 'hide';
  return true;
}

export function healBlocker(so: Sortie, id: number): string | null {
  const a = so.allies.find((x) => x.id === id);
  if (!a || so.outcome) return '選べない';
  if (so.medkits <= 0) return '救急キットがない';
  if (a.state === 'down') return '瀕死の隊員は救出が必要';
  if (a.state !== 'fight' && a.state !== 'hide' && a.state !== 'rescuing' && a.state !== 'carrying') return STATE_NAME[a.state];
  if (a.hp >= a.maxHp) return 'けがをしていない';
  return null;
}

export function heal(so: Sortie, id: number): boolean {
  if (healBlocker(so, id)) return false;
  const a = so.allies.find((x) => x.id === id)!;
  so.medkits -= 1;
  a.hp = Math.min(a.maxHp, a.hp + MEDKIT_HEAL);
  a.lowWarned = a.hp < a.maxHp * 0.35;
  pop(so, a.x, a.y - 20, `+${MEDKIT_HEAL}`);
  return true;
}

/** 救出に向かう仲間（一番近い、戦えている隊員） */
export function rescuerFor(so: Sortie, downedId: number): Fighter | null {
  const d = so.allies.find((x) => x.id === downedId);
  if (!d || d.state !== 'down') return null;
  return so.allies.filter((x) => x.state === 'fight' || x.state === 'hide').sort((a, b) => dist(a, d) - dist(b, d))[0] ?? null;
}

export function rescueBlocker(so: Sortie, downedId: number): string | null {
  const d = so.allies.find((x) => x.id === downedId);
  if (!d || so.outcome) return '選べない';
  if (d.state !== 'down') return '瀕死ではない';
  if (so.allies.some((x) => x.rescueOf === downedId)) return 'もう向かっている';
  if (!rescuerFor(so, downedId)) return '助けに行ける仲間がいない';
  return null;
}

export function rescue(so: Sortie, downedId: number): boolean {
  if (rescueBlocker(so, downedId)) return false;
  const h = rescuerFor(so, downedId)!;
  h.state = 'rescuing';
  h.rescueOf = downedId;
  say(so, h.id, `${so.allies.find((x) => x.id === downedId)!.name}、今行く！`);
  return true;
}

/** 任務をあきらめて全員で撤退する（瀕死の隊員も連れて帰る） */
export function retreat(so: Sortie) {
  if (so.outcome) return;
  so.outcome = 'retreat';
}

// ───────── 1コマ進める ─────────

function fire(so: Sortie, u: Fighter) {
  const r = so.r;
  const gun = GUNS[u.gun];
  if (u.reloadUntil > so.t) return;
  if (u.mag <= 0) {
    u.mag = gun.mag;
    u.reloadUntil = so.t + gun.reload;
    if (u.side === 'ally') so.events.push({ kind: 'reload' });
    return;
  }
  // 狙う相手
  let target: Fighter | null = null;
  if (u.side === 'ally') {
    let best = 0;
    for (const e of so.enemies) {
      if (!e.alive || !e.awake || dist(u, e) > ALLY_SIGHT) continue;
      const p = hitChance(so, u, e) * (e.kind === 'boss' ? 0.9 : 1) + (e.rusher ? 0.1 : 0);
      if (p > best) {
        best = p;
        target = e;
      }
    }
  } else {
    const list = so.allies.filter((a) => (isFighting(a) || a.state === 'down') && dist(u, a) <= ENEMY_SIGHT);
    const up = list.filter((a) => a.state !== 'down');
    const downs = list.filter((a) => a.state === 'down');
    if (downs.length && (up.length === 0 || r.next() < 0.25)) target = r.pick(downs);
    else if (up.length) target = up.sort((a, b) => hitChance(so, u, b) - hitChance(so, u, a))[0];
  }
  if (!target) {
    u.cool = 0.3;
    return;
  }
  let rof = gun.rof;
  let dmg = gun.dmg * (u.side === 'ally' ? ALLY_DMG : ENEMY_DMG);
  if (u.side === 'ally') {
    if (u.state === 'hide') rof *= HIDE_ROF;
    if (so.ammo > 0) so.ammo = Math.max(0, so.ammo - gun.ammo);
    else {
      rof *= 0.4;
      dmg *= 0.6;
    }
  }
  u.cool = (1 / rof) * r.range(0.85, 1.15);
  u.mag -= 1;
  const hit = r.next() < hitChance(so, u, target);
  so.fxSeq += 1;
  so.fx.push({
    id: so.fxSeq, t: so.t, gun: u.gun, x1: u.x, y1: u.y,
    x2: target.x + (hit ? 0 : r.range(-20, 20)), y2: target.y + (hit ? 0 : r.range(-20, 20)), hit, side: u.side,
  });
  so.events.push({ kind: 'shot', gun: u.gun, side: u.side });
  if (!hit) return;
  so.events.push({ kind: 'hit' });
  if (target.side === 'enemy') {
    target.hp -= dmg * r.range(0.85, 1.15);
    if (target.hp <= 0) {
      target.hp = 0;
      target.alive = false;
      u.kills += 1;
      so.kills += 1;
      so.streak = so.t - so.streak.at < 2.5 ? { n: so.streak.n + 1, at: so.t } : { n: 1, at: so.t };
      pop(so, target.x, target.y - 18, target.kind === 'boss' ? '指揮官 撃破！' : so.streak.n >= 3 ? `${so.streak.n}連続撃破！` : '撃破');
      so.events.push({ kind: 'down' });
      if (target.kind === 'boss') say(so, u.id, '指揮官を仕留めた！');
      else if (so.streak.n === 4) say(so, u.id, 'まとめて片付けた！');
    }
    return;
  }
  // 味方が撃たれた
  if (target.state === 'down') {
    if (r.next() < FATAL_CHANCE) {
      target.state = 'dead';
      target.hp = 0;
      so.events.push({ kind: 'down' });
      say(so, target.id, `（${target.name}が撃たれた……）`, true);
      so.slowUntil = so.t + 2;
    }
    return;
  }
  target.hp -= dmg * r.range(0.85, 1.15) * (target.state === 'hide' ? HIDE_TAKEN : 1);
  if (target.hp <= 0) {
    // 運んでいた仲間も地面に落ちる
    if (target.rescueOf) {
      const carried = so.allies.find((x) => x.id === target!.rescueOf);
      if (carried) carried.carriedBy = null;
    }
    target.hp = 0;
    target.state = 'down';
    target.rescueOf = null;
    target.downUntil = so.t + DOWN_SEC;
    so.events.push({ kind: 'down' });
    say(so, target.id, `やられた……！ 救出を！（${DOWN_SEC}秒）`, true);
    so.slowUntil = so.t + 2.5;
  } else if (!target.lowWarned && target.hp < target.maxHp * 0.35) {
    target.lowWarned = true;
    say(so, target.id, 'もう持たない！', true);
    so.slowUntil = so.t + 1.5;
  }
}

function moveToward(f: Fighter, x: number, y: number, speed: number, dt: number) {
  const dx = x - f.x, dy = y - f.y;
  const d = Math.hypot(dx, dy);
  if (d <= speed * dt) {
    f.x = x;
    f.y = y;
    return true;
  }
  f.x += (dx / d) * speed * dt;
  f.y += (dy / d) * speed * dt;
  return false;
}

export function step(so: Sortie, dt = DT) {
  if (so.outcome) return;
  so.t += dt;
  so.fx = so.fx.filter((f) => so.t - f.t < 0.7);
  so.pops = so.pops.filter((p) => so.t - p.t < 1.2);

  // 敵が目を覚ます（部隊が近づいたら）
  for (const e of so.enemies) if (!e.awake && e.x - so.squadX < 700) e.awake = true;
  const engaged = so.enemies.some((e) => e.alive && e.awake && e.x - so.squadX < ALLY_SIGHT - 40);

  // 部隊の前進：敵がいなければ進む
  const movers = so.allies.filter((a) => a.state === 'fight' || a.state === 'hide');
  if (!engaged && movers.length) {
    const speed = Math.min(...movers.map((a) => a.speed)) * 1.2;
    so.squadX = Math.min(WORLD_W - 80, so.squadX + speed * dt);
  }
  so.allies.forEach((a, i) => {
    if (a.state === 'fight' || a.state === 'hide') {
      const hx = so.squadX - (i % 2) * 30 - (a.state === 'hide' ? 20 : 0);
      moveToward(a, hx, LANES[i], a.speed * 1.5, dt);
    }
  });

  // 救出
  for (const h of so.allies) {
    if (h.state === 'rescuing' && h.rescueOf) {
      const d = so.allies.find((x) => x.id === h.rescueOf)!;
      if (d.state !== 'down') {
        h.state = 'fight';
        h.rescueOf = null;
        continue;
      }
      if (moveToward(h, d.x - 12, d.y, h.speed * 1.6, dt)) {
        h.state = 'carrying';
        d.carriedBy = h.id;
      }
    } else if (h.state === 'carrying' && h.rescueOf) {
      const d = so.allies.find((x) => x.id === h.rescueOf)!;
      const backX = Math.max(20, so.squadX - 260);
      const arrived = moveToward(h, backX, h.y, h.speed * 0.8, dt);
      d.x = h.x - 14;
      d.y = h.y + 6;
      if (arrived) {
        d.state = 'out';
        d.carriedBy = null;
        h.state = 'fight';
        h.rescueOf = null;
        say(so, d.id, '助かった……すまない');
      }
    }
  }

  // 瀕死の時間切れ
  for (const a of so.allies) {
    if (a.state === 'down' && !a.carriedBy && so.t >= a.downUntil) {
      a.state = 'dead';
      so.events.push({ kind: 'down' });
      say(so, a.id, `（${a.name}の応答が途絶えた……）`, true);
    }
  }

  // 突撃してくる雑兵
  for (const e of so.enemies) {
    if (!e.alive || !e.awake || !e.rusher) continue;
    if (e.x - so.squadX > 150) e.x -= e.speed * dt;
  }

  for (const u of [...so.allies, ...so.enemies]) {
    if (!canShoot(u)) continue;
    u.cool -= dt;
    if (u.cool <= 0) fire(so, u);
  }

  // 区画の案内
  const area = Math.min(AREAS - 1, Math.floor(so.squadX / AREA_W));
  so.area = area;
  if (so.areaAnnounced < area) {
    so.areaAnnounced = area;
    const lead = so.allies.find(canShoot);
    if (lead) say(so, lead.id, area === AREAS - 1 ? '目標地点だ。指揮官がいるぞ' : area === 0 ? '上陸成功。前進する' : '前線に入った。敵が増えるぞ');
  }

  if (so.enemies.every((e) => !e.alive)) so.outcome = 'win';
  else if (!so.allies.some(isFighting)) so.outcome = 'lose';
}

export function runSortie(so: Sortie, maxSec = 900, onTick?: (so: Sortie) => void) {
  while (!so.outcome && so.t < maxSec) {
    step(so);
    onTick?.(so);
    so.events.length = 0;
  }
  return so;
}

// ───────── 本部へ反映 ─────────

export interface SortieSummary {
  result: 'success' | 'fail' | 'retreat';
  title: string;
  gained: Partial<Resources>;
  dead: string[];
  injured: string[];
  recruits: number;
  ammoUsed: number;
  kills: number;
}

/** 瀕死のまま任務が終わったときに死ぬ確率 */
export const LEFT_DOWN_DEATH = 0.5;

export function applySortie(prev: GameState, so: Sortie, m: Mission | undefined, now: number, capacity: number): { state: GameState; summary: SortieSummary } {
  const s: GameState = structuredClone(prev);
  const r = rng(so.seed ^ 0xbeef);
  const result = so.outcome === 'win' ? 'success' : so.outcome === 'retreat' ? 'retreat' : 'fail';
  const gained: Partial<Resources> = {};
  const add = (k: keyof Resources, v: number) => {
    if (!v) return;
    gained[k] = (gained[k] ?? 0) + v;
    s.resources[k] = (s.resources[k] ?? 0) + v;
  };
  s.resources.ammo = Math.max(0, s.resources.ammo - so.ammoTaken) + Math.floor(so.ammo);
  add('funds', so.kills * (4 + so.stars * 2));
  if (result === 'success' && m) {
    for (const [k, v] of Object.entries(m.rewards)) add(k as keyof Resources, v as number);
    s.missions = s.missions.filter((x) => x.id !== m.id);
  }
  const dead: string[] = [];
  const injured: string[] = [];
  for (const a of so.allies) {
    const merc = s.mercs.find((x) => x.id === a.mercId);
    if (!merc) continue;
    let died = a.state === 'dead';
    if (a.state === 'down') {
      const chance = result === 'fail' ? 1 : LEFT_DOWN_DEATH * (a.traits.includes('tough') ? 0.5 : 1);
      died = r.next() < chance;
    }
    if (died) {
      dead.push(merc.name);
      s.mercs = s.mercs.filter((x) => x.id !== merc.id);
      continue;
    }
    if (a.state === 'out' || a.state === 'down') {
      merc.injuredUntil = now + 2 * 3_600_000;
      injured.push(merc.name);
    } else if (a.hp < a.maxHp * 0.5) {
      merc.injuredUntil = now + 30 * 60_000;
      injured.push(merc.name);
    }
    if (result === 'success') merc.trust = Math.min(100, merc.trust + 3);
  }
  let recruits = 0;
  if (result === 'success' && r.next() < 0.5 && s.mercs.length < capacity) {
    s.mercSeq += 1;
    s.mercs.push(makeMerc(s.mercSeq, so.seed + 31, true, now));
    recruits = 1;
  }
  const head = result === 'success' ? '任務成功' : result === 'fail' ? '任務失敗' : '撤退';
  s.noticeSeq += 1;
  s.notices = [...s.notices, { id: s.noticeSeq, at: now, text: `${head}：${so.title}（撃破 ${so.kills}${dead.length ? `・戦死 ${dead.join('・')}` : ''}）` }].slice(-20);
  return { state: s, summary: { result, title: so.title, gained, dead, injured, recruits, ammoUsed: so.ammoTaken - Math.floor(so.ammo), kills: so.kills } };
}

/** 任務に出せる傭兵 */
export function candidates(s: GameState, now: number, busy: Set<number>): Merc[] {
  return s.mercs.filter((m) => m.recruitUntil <= now && m.injuredUntil <= now && !busy.has(m.id) && trustTier(m.trust) !== 'distrust');
}
