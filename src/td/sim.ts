/**
 * TD版の試作：中身（シミュレーション）
 * 横から見た1本の甲板。本部が中央（x=0）、左右（side -1 / +1）から敵が来る。
 * 位置 x はマス単位。1つの列に「床・甲板・上の段」を重ねて置ける。
 * 描画や操作は main.ts が受け持つ。
 */
import { rng, type Rng } from '../core/rng';

export type Side = -1 | 1;
export const SIDES: Side[] = [-1, 1];
export const sideName = (s: Side) => (s < 0 ? '左' : '右');

export const RANKS = ['D', 'C', 'B', 'A', 'S'] as const;
export type Rank = (typeof RANKS)[number];
/** 能力値 1(D)〜5(S) を文字に */
export const rankOf = (v: number): Rank => RANKS[Math.max(0, Math.min(4, Math.round(v) - 1))];
/** 等級：4つの合計（4〜20）で決める */
export function gradeOf(st: Stats): Rank {
  const sum = Math.round(st.shoot) + Math.round(st.hp) + Math.round(st.move) + Math.round(st.calm);
  if (sum >= 19) return 'S';
  if (sum >= 16) return 'A';
  if (sum >= 12) return 'B';
  if (sum >= 8) return 'C';
  return 'D';
}

export interface Stats {
  /** 射撃：当たりやすさと傷の大きさ。射程も少し伸びる */
  shoot: number;
  /** 体力：打たれ強さ、瀕死で持ちこたえる時間 */
  hp: number;
  /** 機動：移動の速さ */
  move: number;
  /** 冷静：物陰の使い方（受ける傷が減る） */
  calm: number;
}

/* ───────── 置ける物 ───────── */

export type StructKind = 'wall' | 'spike' | 'gun' | 'scaffold';
/** 1つの列の中の置き場所。床＝トゲ、甲板＝壁か兵器、上の段＝足場の上の兵器 */
export type Layer = 'floor' | 'ground' | 'upper' | 'scaffold';
export interface Struct {
  kind: StructKind;
  lv: number;
  hp: number;
  /** これまでに払った額（売るときに半分戻る） */
  spent: number;
}
export interface Column {
  floor: Struct | null;
  ground: Struct | null;
  scaffold: Struct | null;
  upper: Struct | null;
}
export const emptyColumn = (): Column => ({ floor: null, ground: null, scaffold: null, upper: null });

export const HQ_HALF = 1.5;
export const CELL0 = 2.5; // 中央からいちばん近いマスの位置
export const SEA_GAP = 7; // 甲板の端から敵が現れる位置までの距離

export const ITEMS: Record<StructKind, { name: string; cost: number; up: number[]; maxLv: number }> = {
  wall: { name: '壁', cost: 50, up: [80, 140, 220], maxLv: 4 },
  spike: { name: 'トゲ', cost: 80, up: [120, 200], maxLv: 3 },
  gun: { name: '機関銃', cost: 300, up: [250, 400], maxLv: 3 },
  scaffold: { name: '足場', cost: 60, up: [], maxLv: 1 },
};
export const WALL_NAMES = ['土のう', '木の柵', 'コンクリート', '鉄板'];
export const WALL_HP = [120, 240, 420, 700];
export const LAYER_NAMES: Record<Layer, string> = { upper: '上の段', scaffold: '足場', ground: '甲板', floor: '床' };
export const structName = (s: Struct) => (s.kind === 'wall' ? WALL_NAMES[s.lv - 1] : ITEMS[s.kind].name);
export const maxHpOf = (s: Struct) => (s.kind === 'wall' ? WALL_HP[s.lv - 1] : 1);
export const GUN_RANGE = { ground: 7, upper: 8.5 };

/* ───────── 兵士と敵 ───────── */

export interface GunSlot {
  i: number;
  up: boolean;
}
export interface Soldier {
  id: number;
  name: string;
  stats: Stats;
  side: Side;
  x: number;
  hp: number;
  state: 'ok' | 'dying' | 'dead';
  dyingLeft: number;
  /** 移動先（反対側へ移す指示） */
  goSide: Side | null;
  gun: GunSlot | null;
  cooldown: number;
  xp: number;
  kills: number;
}
export const soldierMaxHp = (s: Soldier) => 60 + 20 * s.stats.hp;
export const rifleRange = (s: Soldier) => 6 + 0.4 * s.stats.shoot;
/** 上の段の兵器に付いて、着いている */
export const isUp = (s: Soldier) => !!s.gun?.up && Math.abs(Math.abs(s.x) - (CELL0 + s.gun.i)) < 0.3;

export type EnemyKind = 'landing' | 'shield' | 'sniper';
export const ENEMY_NAMES: Record<EnemyKind, string> = { landing: '上陸兵', shield: '盾兵', sniper: '狙撃兵' };
export interface Enemy {
  id: number;
  kind: EnemyKind;
  side: Side;
  x: number;
  hp: number;
  maxHp: number;
  captain: boolean;
  onDeck: boolean;
  cd: number;
}

export type ReportKind = 'see' | 'break' | 'ammo' | 'dying' | 'cmd' | 'info';
export interface Report {
  t: number;
  kind: ReportKind;
  side: Side | null;
  text: string;
}

export type Command =
  | { type: 'move'; soldierId: number; to: Side }
  | { type: 'fallback'; side: Side }
  | { type: 'guns'; side: Side; on: boolean };

interface Pending {
  at: number;
  cmd: Command;
}

export interface Spawn {
  at: number;
  side: Side;
  kind: EnemyKind;
  captain: boolean;
}

export interface Raid {
  t: number;
  spawns: Spawn[];
  enemies: Enemy[];
  pending: Pending[];
  fallback: Record<string, number>;
  gunsOn: Record<string, boolean>;
  reported: Set<string>;
  kills: number;
  earned: number;
  ammoSpent: number;
  shots: { x1: number; x2: number; t: number; up: boolean; enemy: boolean }[];
  rnd: Rng;
  ended: boolean;
}

export interface Game {
  version: 2;
  seed: number;
  day: number;
  lastDay: number;
  money: number;
  hqHp: number;
  hqMax: number;
  /** cells[side][i]：中央から i 番目の列 */
  cells: Record<string, Column[]>;
  cellCount: number;
  soldiers: Soldier[];
  phase: 'build' | 'raid' | 'result' | 'lost' | 'won';
  raid: Raid | null;
  reports: Report[];
  nextId: number;
  lastResult: DayResult | null;
  /** 指示が届くまでの秒数 */
  delay: number;
}

export interface DayResult {
  day: number;
  kills: number;
  earned: number;
  ammoSpent: number;
  income: number;
  repair: number;
  dead: string[];
  saved: string[];
  time: number;
}

const NAMES = ['ケン', 'ロイ', 'サラ', 'ミナ', 'ジョー', 'ダン', 'アン', 'リョウ', 'ミオ', 'テツ', 'ユキ', 'ハル', 'ソラ', 'カイ', 'ノア', 'レン', 'エマ', 'ジン', 'ルカ', 'ナナ'];

export const key = (s: Side) => String(s);
export const cellX = (s: Side, i: number) => s * (CELL0 + i);
export const deckEdge = (g: Game) => CELL0 + g.cellCount - 0.5;
export const col = (g: Game, s: Side, i: number) => g.cells[key(s)][i];

export function newSoldier(g: Game, r: Rng, side: Side): Soldier {
  const stat = () => r.int(1, 3) + (r.next() < 0.15 ? 1 : 0);
  const s: Soldier = {
    id: g.nextId++,
    name: NAMES[(g.nextId * 7) % NAMES.length],
    stats: { shoot: stat(), hp: stat(), move: stat(), calm: stat() },
    side,
    x: side * (HQ_HALF + 0.8),
    hp: 0,
    state: 'ok',
    dyingLeft: 0,
    goSide: null,
    gun: null,
    cooldown: 0,
    xp: 0,
    kills: 0,
  };
  s.hp = soldierMaxHp(s);
  return s;
}

export function newGame(seed = 1): Game {
  const g: Game = {
    version: 2,
    seed,
    day: 1,
    lastDay: 10,
    money: 700,
    hqHp: 500,
    hqMax: 500,
    cells: { '-1': [], '1': [] },
    cellCount: 10,
    soldiers: [],
    phase: 'build',
    raid: null,
    reports: [],
    nextId: 1,
    lastResult: null,
    delay: 2,
  };
  for (const s of SIDES) g.cells[key(s)] = Array.from({ length: g.cellCount }, emptyColumn);
  const r = rng(seed * 7919);
  for (let i = 0; i < 6; i++) g.soldiers.push(newSoldier(g, r, i % 2 === 0 ? -1 : 1));
  return g;
}

export const isBigRaid = (day: number) => day % 10 === 0;
export const dayRng = (g: Game) => rng(g.seed * 1000 + g.day);

/**
 * 試作だけの出る日：盾兵は3日目、狙撃兵は6日目から混ざる
 * （本番は盾兵10日目・狙撃兵30日目。試作は10日しかないので早めている）
 */
export const SHIELD_FROM = 3;
export const SNIPER_FROM = 6;

/** その日の襲撃の中身（乱数は日の始めに固定） */
export function planRaid(g: Game) {
  const r = dayRng(g);
  const big = isBigRaid(g.day);
  const total = Math.round((5 + 3 * g.day) * (big ? 1.3 : 1));
  const leftShare = 0.3 + 0.4 * r.next();
  const spawns: Spawn[] = [];
  const span = 100 + Math.min(50, g.day * 5);
  for (let i = 0; i < total; i++) {
    const side: Side = r.next() < leftShare ? -1 : 1;
    const wave = r.int(0, 2);
    const at = 3 + wave * (span / 3) + r.next() * (span / 3) * 0.6;
    const k = r.next();
    const kind: EnemyKind =
      g.day >= SNIPER_FROM && k < 0.08 ? 'sniper' : g.day >= SHIELD_FROM && k < 0.35 ? 'shield' : 'landing';
    spawns.push({ at, side, kind, captain: false });
  }
  if (big) spawns.push({ at: span * 0.7, side: r.next() < 0.5 ? -1 : 1, kind: 'landing', captain: true });
  spawns.sort((a, b) => a.at - b.at);
  const left = spawns.filter((s) => s.side < 0).length;
  const kinds = [...new Set(spawns.map((s) => s.kind))];
  return { spawns, total: spawns.length, left, right: spawns.length - left, big, kinds };
}

/** 予報（諜報：中）。規模、どちらに多いか、敵の種類の傾向 */
export function forecast(g: Game) {
  const p = planRaid(g);
  const size = p.total < 15 ? '小' : p.total < 28 ? '中' : '大';
  const lean = Math.abs(p.left - p.right) <= 2 ? '左右ほぼ同じ' : p.left > p.right ? '左が多い' : '右が多い';
  const kinds = p.kinds.map((k) => ENEMY_NAMES[k]);
  const fresh: string[] = [];
  if (g.day === SHIELD_FROM) fresh.push('盾兵');
  if (g.day === SNIPER_FROM) fresh.push('狙撃兵');
  return { size, lean, big: p.big, kinds, fresh };
}

export function enemyMaxHp(day: number, kind: EnemyKind, captain: boolean) {
  const base = 30 + 6 * day;
  const k = kind === 'shield' ? 1.3 : kind === 'sniper' ? 0.6 : 1;
  return Math.round(base * k * (captain ? 8 : 1));
}
const enemyWallDps = (day: number) => 7 + day * 0.8;
const enemyShotDps = (day: number) => 2.2 + day * 0.25;
export const SNIPER_RANGE = 7.5;

/* ───────── 建築 ───────── */

/** その物を、その列のどこに置くか（置けなければ null） */
export function layerFor(c: Column, kind: StructKind, prefer?: Layer): Layer | null {
  if (kind === 'spike') return c.floor ? null : 'floor';
  if (kind === 'wall') return c.ground ? null : 'ground';
  if (kind === 'scaffold') return c.scaffold ? null : 'scaffold';
  // 兵器：上を指していて足場があれば上の段、そうでなければ甲板、甲板がふさがっていれば上の段
  const upOk = !!c.scaffold && !c.upper;
  if (prefer === 'upper' && upOk) return 'upper';
  if (!c.ground) return 'ground';
  if (upOk) return 'upper';
  return null;
}
export function canPlace(g: Game, s: Side, i: number, kind: StructKind, prefer?: Layer) {
  if (g.phase !== 'build' || i < 0 || i >= g.cellCount || g.money < ITEMS[kind].cost) return null;
  return layerFor(col(g, s, i), kind, prefer);
}
export function place(g: Game, s: Side, i: number, kind: StructKind, prefer?: Layer) {
  const layer = canPlace(g, s, i, kind, prefer);
  if (!layer) return null;
  const st: Struct = { kind, lv: 1, hp: 0, spent: ITEMS[kind].cost };
  st.hp = maxHpOf(st);
  col(g, s, i)[layer] = st;
  g.money -= ITEMS[kind].cost;
  return layer;
}
export const upgradeCost = (st: Struct) => (st.lv < ITEMS[st.kind].maxLv ? ITEMS[st.kind].up[st.lv - 1] : null);
export function upgrade(g: Game, s: Side, i: number, layer: Layer) {
  const st = col(g, s, i)[layer];
  if (!st || g.phase !== 'build') return false;
  const c = upgradeCost(st);
  if (c === null || g.money < c) return false;
  const ratio = st.hp / maxHpOf(st);
  st.lv++;
  st.spent += c;
  st.hp = Math.round(maxHpOf(st) * ratio);
  g.money -= c;
  return true;
}
export const repairCost = (st: Struct) => Math.ceil(((maxHpOf(st) - st.hp) / maxHpOf(st)) * st.spent * 0.5);
export function repair(g: Game, s: Side, i: number, layer: Layer) {
  const st = col(g, s, i)[layer];
  if (!st || g.phase !== 'build') return false;
  const c = repairCost(st);
  if (c === 0 || g.money < c) return false;
  g.money -= c;
  st.hp = maxHpOf(st);
  return true;
}
const LAYERS: Layer[] = ['upper', 'scaffold', 'ground', 'floor'];
export function structsOf(c: Column) {
  return LAYERS.filter((l) => c[l]).map((l) => ({ layer: l, st: c[l]! }));
}
export function repairAllCost(g: Game) {
  let c = 0;
  for (const s of SIDES) for (const column of g.cells[key(s)]) for (const { st } of structsOf(column)) c += repairCost(st);
  return c;
}
export function repairAll(g: Game) {
  for (const s of SIDES) g.cells[key(s)].forEach((column, i) => structsOf(column).forEach(({ layer }) => repair(g, s, i, layer)));
}
export const sellValue = (st: Struct) => Math.floor(st.spent / 2);
/** 上に兵器が載っている足場は売れない */
export const canSell = (c: Column, layer: Layer) => !!c[layer] && !(layer === 'scaffold' && c.upper);
export function sell(g: Game, s: Side, i: number, layer: Layer) {
  const c = col(g, s, i);
  const st = c[layer];
  if (!st || g.phase !== 'build' || !canSell(c, layer)) return false;
  g.money += sellValue(st);
  c[layer] = null;
  return true;
}
export const HIRE_COST = 150;
export function hire(g: Game, side: Side) {
  if (g.phase !== 'build' || g.money < HIRE_COST) return null;
  g.money -= HIRE_COST;
  const s = newSoldier(g, dayRng(g), side);
  // 同じ日に何人雇っても同じ兵士にならないよう、id で少しずらす
  const r = rng(g.seed * 31 + s.id * 97);
  const stat = () => r.int(1, 3) + (r.next() < 0.15 ? 1 : 0);
  s.stats = { shoot: stat(), hp: stat(), move: stat(), calm: stat() };
  s.hp = soldierMaxHp(s);
  g.soldiers.push(s);
  return s;
}
/** 建築中に兵士の側を変える（襲撃前の配置） */
export function setSide(g: Game, id: number, side: Side) {
  const s = g.soldiers.find((x) => x.id === id);
  if (!s || g.phase !== 'build') return;
  s.side = side;
  s.x = side * (HQ_HALF + 0.8);
}

/* ───────── 襲撃 ───────── */

export function startRaid(g: Game) {
  if (g.phase !== 'build') return;
  const plan = planRaid(g);
  g.phase = 'raid';
  g.reports = [];
  g.raid = {
    t: 0,
    spawns: plan.spawns,
    enemies: [],
    pending: [],
    fallback: { '-1': 0, '1': 0 },
    gunsOn: { '-1': true, '1': true },
    reported: new Set(),
    kills: 0,
    earned: 0,
    ammoSpent: 0,
    shots: [],
    rnd: rng(g.seed * 1000 + g.day + 500),
    ended: false,
  };
  for (const s of alive(g)) {
    s.x = s.side * (HQ_HALF + 0.8);
    s.goSide = null;
    s.gun = null;
    s.cooldown = 0;
  }
  if (plan.big) report(g, 'info', null, `大襲撃！ ${plan.total}の敵。隊長が来る`);
}

const alive = (g: Game) => g.soldiers.filter((s) => s.state !== 'dead');
const ready = (g: Game) => g.soldiers.filter((s) => s.state === 'ok');

function report(g: Game, kind: ReportKind, side: Side | null, text: string, once?: string) {
  const raid = g.raid;
  if (once && raid) {
    if (raid.reported.has(once)) return;
    raid.reported.add(once);
  }
  g.reports.push({ t: raid ? raid.t : 0, kind, side, text });
}

export function issue(g: Game, cmd: Command) {
  const raid = g.raid;
  if (!raid || g.phase !== 'raid') return;
  raid.pending.push({ at: raid.t + g.delay, cmd });
  if (cmd.type === 'move') {
    const s = g.soldiers.find((x) => x.id === cmd.soldierId);
    if (s) report(g, 'cmd', cmd.to, `${s.name}、${sideName(cmd.to)}へ回れ`);
  } else if (cmd.type === 'fallback') {
    report(g, 'cmd', cmd.side, `${sideName(cmd.side)}、内側の壁まで下がれ`);
  } else {
    report(g, 'cmd', cmd.side, `${sideName(cmd.side)}の兵器を${cmd.on ? '撃て' : '止めろ'}`);
  }
}

function apply(g: Game, cmd: Command) {
  const raid = g.raid!;
  if (cmd.type === 'move') {
    const s = g.soldiers.find((x) => x.id === cmd.soldierId);
    if (s && s.state === 'ok' && s.side !== cmd.to) {
      s.goSide = cmd.to;
      s.gun = null;
    }
  } else if (cmd.type === 'fallback') {
    const walls = intactWallIdx(g, cmd.side);
    const cur = raid.fallback[key(cmd.side)];
    raid.fallback[key(cmd.side)] = Math.min(cur + 1, Math.max(0, walls.length));
  } else {
    raid.gunsOn[key(cmd.side)] = cmd.on;
    if (!cmd.on) for (const s of g.soldiers) if (s.side === cmd.side) s.gun = null;
  }
}

/** 立っている壁の列番号（外側から順） */
function intactWallIdx(g: Game, s: Side) {
  const out: number[] = [];
  const cells = g.cells[key(s)];
  for (let i = cells.length - 1; i >= 0; i--) {
    const st = cells[i].ground;
    if (st && st.kind === 'wall' && st.hp > 0) out.push(i);
  }
  return out;
}

/** 兵士が守る位置：外側から数えて fallback 番目の、立っている壁のすぐ内側 */
export function anchorX(g: Game, s: Side) {
  const raid = g.raid;
  const walls = intactWallIdx(g, s);
  const skip = raid ? raid.fallback[key(s)] : 0;
  const w = walls[skip];
  if (w === undefined) return s * (HQ_HALF + 0.8);
  return s * (CELL0 + w - 0.75);
}

/** その側の兵器の置き場所（上の段を先に） */
function gunSlots(g: Game, side: Side): GunSlot[] {
  const out: GunSlot[] = [];
  g.cells[key(side)].forEach((c, i) => {
    if (c.upper?.kind === 'gun') out.push({ i, up: true });
    if (c.ground?.kind === 'gun') out.push({ i, up: false });
  });
  return out.sort((a, b) => Number(b.up) - Number(a.up));
}
const sameSlot = (a: GunSlot | null, b: GunSlot) => !!a && a.i === b.i && a.up === b.up;

function assignGuns(g: Game) {
  const raid = g.raid!;
  for (const side of SIDES) {
    const slots = gunSlots(g, side);
    const crew = ready(g).filter((s) => s.side === side && s.goSide === null);
    for (const s of crew) if (s.gun && !slots.some((sl) => sameSlot(s.gun, sl))) s.gun = null;
    if (!raid.gunsOn[key(side)]) continue;
    // 兵器には弱い兵士から付く（強い兵士は前線へ）
    const free = crew.filter((s) => s.gun === null).sort((a, b) => gradeScore(a) - gradeScore(b));
    for (const sl of slots) {
      if (crew.some((s) => sameSlot(s.gun, sl))) continue;
      // 前線に1人は残す
      if (crew.filter((s) => s.gun === null).length <= 1) break;
      const s = free.shift();
      if (!s) break;
      s.gun = sl;
    }
  }
}
const gradeScore = (s: Soldier) => s.stats.shoot + s.stats.hp + s.stats.move + s.stats.calm;

export function step(g: Game, dt: number) {
  const raid = g.raid;
  if (!raid || g.phase !== 'raid') return;
  raid.t += dt;
  const t = raid.t;

  // 指示が届く
  for (const p of raid.pending.filter((p) => p.at <= t)) apply(g, p.cmd);
  raid.pending = raid.pending.filter((p) => p.at > t);

  // 敵が現れる
  while (raid.spawns.length && raid.spawns[0].at <= t) {
    const sp = raid.spawns.shift()!;
    const hp = enemyMaxHp(g.day, sp.kind, sp.captain);
    raid.enemies.push({
      id: g.nextId++,
      kind: sp.kind,
      side: sp.side,
      x: sp.side * (deckEdge(g) + SEA_GAP + raid.rnd.next() * 2),
      hp,
      maxHp: hp,
      captain: sp.captain,
      onDeck: false,
      cd: 1 + raid.rnd.next() * 2,
    });
    if (sp.kind !== 'landing') report(g, 'see', sp.side, `${sideName(sp.side)}に${ENEMY_NAMES[sp.kind]}がいます！`, `kind${sp.kind}${sp.side}`);
  }

  assignGuns(g);
  moveSoldiers(g, dt);
  moveEnemies(g, dt);
  soldiersShoot(g, dt);
  gunsShoot(g, dt);

  // 瀕死
  for (const s of g.soldiers) {
    if (s.state !== 'dying') continue;
    s.dyingLeft -= dt;
    if (s.dyingLeft <= 0) {
      s.state = 'dead';
      report(g, 'info', s.side, `${s.name}が死んだ`);
    }
  }

  raid.enemies = raid.enemies.filter((e) => {
    if (e.hp > 0) return true;
    raid.kills++;
    const pay = e.captain ? 200 : e.kind === 'landing' ? 15 : 22;
    raid.earned += pay;
    g.money += pay;
    if (e.captain) report(g, 'info', e.side, '隊長を倒した！');
    return false;
  });
  raid.shots = raid.shots.filter((s) => t - s.t < 0.12);

  if (g.hqHp <= 0) {
    g.hqHp = 0;
    finishRaid(g, true);
    return;
  }
  if (!raid.spawns.length && !raid.enemies.length) finishRaid(g, false);
  else if (t > 200) {
    // 長引いたら敵は引き上げる
    raid.enemies = [];
    raid.spawns = [];
    finishRaid(g, false);
  }
}

function moveSoldiers(g: Game, dt: number) {
  for (const s of ready(g)) {
    const speed = 1.8 + 0.4 * s.stats.move;
    let tx: number;
    if (s.goSide !== null) {
      tx = s.goSide * (HQ_HALF + 0.8);
      if (Math.sign(s.x) === s.goSide && Math.abs(s.x - tx) < 0.2) {
        s.side = s.goSide;
        s.goSide = null;
      }
    } else if (s.gun) {
      tx = cellX(s.side, s.gun.i);
    } else {
      const ax = anchorX(g, s.side);
      // 守る位置のまわりに並ぶ
      const team = ready(g).filter((o) => o.side === s.side && o.goSide === null && o.gun === null);
      const idx = team.indexOf(s);
      tx = ax - s.side * idx * 0.45;
      if (Math.abs(tx) < HQ_HALF + 0.3) tx = s.side * (HQ_HALF + 0.3);
    }
    const d = tx - s.x;
    const m = Math.min(Math.abs(d), speed * dt);
    s.x += Math.sign(d) * m;
  }
}

function frontWall(g: Game, e: Enemy) {
  // 敵より内側にある、いちばん外の立っている壁
  const cells = g.cells[key(e.side)];
  for (let i = cells.length - 1; i >= 0; i--) {
    const st = cells[i].ground;
    if (!st || st.kind !== 'wall' || st.hp <= 0) continue;
    const wx = Math.abs(cellX(e.side, i));
    if (wx < Math.abs(e.x)) return { st, i, wx };
  }
  return null;
}

/** 甲板にいる（上の段にいない）兵士 */
const onGround = (s: Soldier) => !isUp(s);

function moveEnemies(g: Game, dt: number) {
  const raid = g.raid!;
  const day = g.day;
  for (const e of raid.enemies) {
    const ax = Math.abs(e.x);
    const edge = deckEdge(g);
    if (!e.onDeck && ax <= edge) {
      e.onDeck = true;
      report(g, 'see', e.side, `${sideName(e.side)}に敵が上陸！`, `see${e.side}`);
    }
    // 隊長はまわりの敵を強くする
    const buff = raid.enemies.some((c) => c.captain && c.side === e.side && Math.abs(c.x - e.x) < 4) ? 1.5 : 1;

    if (e.kind === 'sniper') {
      moveSniper(g, e, dt);
      continue;
    }

    const wall = frontWall(g, e);
    const blockedAt = wall ? wall.wx + 0.55 : -1;
    // 目の前の兵士（甲板にいる者だけ。上の段には手が届かない）
    const near = ready(g)
      .filter((s) => onGround(s) && Math.sign(s.x) === e.side && Math.abs(s.x) < ax && ax - Math.abs(s.x) < 0.6)
      .sort((a, b) => Math.abs(b.x) - Math.abs(a.x))[0];
    if (wall && ax <= blockedAt + 0.01) {
      // 壁を壊す
      wall.st.hp -= enemyWallDps(day) * buff * dt;
      if (wall.st.hp <= 0) {
        wall.st.hp = 0;
        report(g, 'info', e.side, `${sideName(e.side)}の${structName(wall.st)}が崩れた`);
      } else if (wall.st.hp < maxHpOf(wall.st) * 0.3) {
        report(g, 'break', e.side, `${sideName(e.side)}の${structName(wall.st)}がもちません！`, `brk${e.side}${wall.i}`);
      }
      // 壁越しに撃ってくる
      shootSoldier(g, e, dt, buff, 3.5);
    } else if (near) {
      hurt(g, near, enemyShotDps(day) * 3 * buff * dt);
    } else if (ax <= HQ_HALF + 0.1) {
      g.hqHp -= enemyWallDps(day) * buff * dt;
    } else {
      let speed = e.onDeck ? 1.0 : 2.2;
      if (e.kind === 'shield') speed *= 0.8;
      if (e.captain) speed *= 0.7;
      // トゲで遅く、傷も
      const ci = Math.round(ax - CELL0);
      const spike = ci >= 0 && ci < g.cellCount ? g.cells[key(e.side)][ci].floor : null;
      if (spike && Math.abs(ax - (CELL0 + ci)) < 0.5) {
        speed *= 0.4;
        e.hp -= (6 + 5 * spike.lv) * dt;
      }
      let nx = ax - speed * dt;
      if (wall) nx = Math.max(nx, blockedAt);
      nx = Math.max(nx, HQ_HALF);
      e.x = e.side * nx;
      if (e.onDeck) shootSoldier(g, e, dt, buff, 3.5);
    }
  }
}

/** 狙撃兵：兵士が射程に入るところで止まり、ゆっくり狙って重い一発を撃つ */
function moveSniper(g: Game, e: Enemy, dt: number) {
  const raid = g.raid!;
  const ax = Math.abs(e.x);
  // 船からは撃てない。甲板に上がってから狙う
  const targets = e.onDeck
    ? ready(g).filter((s) => Math.sign(s.x) === e.side && Math.abs(s.x) < ax && ax - Math.abs(s.x) <= SNIPER_RANGE)
    : [];
  if (!targets.length) {
    const wall = frontWall(g, e);
    let nx = ax - (e.onDeck ? 0.9 : 2.2) * dt;
    if (wall) nx = Math.max(nx, wall.wx + 0.55);
    e.x = e.side * Math.max(nx, HQ_HALF + 0.1);
    if (wall && Math.abs(nx - (wall.wx + 0.55)) < 0.02) {
      // 壁の前まで来たら壁を壊す（弱い）
      wall.st.hp -= enemyWallDps(g.day) * 0.5 * dt;
    }
    return;
  }
  e.cd -= dt;
  if (e.cd > 0) return;
  e.cd = 4.5;
  // いちばん外にいる兵士を狙う
  const t = targets.sort((a, b) => Math.abs(b.x) - Math.abs(a.x))[0];
  raid.shots.push({ x1: e.x, x2: t.x, t: raid.t, up: isUp(t), enemy: true });
  if (raid.rnd.next() < (isUp(t) ? 0.4 : 0.6)) {
    // 一発で瀕死にはしない：重いが、最大体力の40%まで
    const dmg = Math.min(12 + g.day * 1.5, soldierMaxHp(t) * 0.4);
    if (t.hp - dmg <= 0 && t.hp > soldierMaxHp(t) * 0.4) t.hp = 1;
    else hurt(g, t, dmg, true);
  }
}

function shootSoldier(g: Game, e: Enemy, dt: number, buff: number, range: number) {
  const target = ready(g)
    .filter((s) => Math.sign(s.x) === e.side && Math.abs(Math.abs(e.x) - Math.abs(s.x)) <= range)
    .sort((a, b) => Math.abs(b.x) - Math.abs(a.x))[0];
  if (target) hurt(g, target, enemyShotDps(g.day) * buff * dt);
}

function hurt(g: Game, s: Soldier, dmg: number, raw = false) {
  // 冷静な兵士ほど物陰を上手く使う。上の段にいると当たりにくい
  const k = raw ? 1 : (1.1 - 0.1 * s.stats.calm) * (isUp(s) ? 0.5 : 1);
  s.hp -= dmg * k;
  if (s.hp <= 0 && s.state === 'ok') {
    s.hp = 0;
    s.state = 'dying';
    s.dyingLeft = 12 + 6 * s.stats.hp;
    s.gun = null;
    s.goSide = null;
    report(g, 'dying', s.side, `${s.name}がやられた！ 動けません`);
  }
}

/** 盾兵は前からの弾を盾で防ぐ。上の段からなら盾は効かない */
export const shieldK = (e: Pick<Enemy, 'kind'>, fromUp: boolean) => (e.kind === 'shield' && !fromUp ? 0.6 : 1);

function soldiersShoot(g: Game, dt: number) {
  const raid = g.raid!;
  for (const s of ready(g)) {
    if (s.gun !== null || s.goSide !== null) continue;
    s.cooldown -= dt;
    if (s.cooldown > 0) continue;
    const range = rifleRange(s);
    const inRange = raid.enemies.filter((e) => e.side === s.side && Math.abs(e.x) > Math.abs(s.x) && Math.abs(e.x) - Math.abs(s.x) <= range);
    // 冷静な兵士は、狙ってくる狙撃兵を先に撃つ
    const sniper = s.stats.calm >= 3 ? inRange.find((e) => e.kind === 'sniper') : undefined;
    const target = sniper ?? inRange.sort((a, b) => Math.abs(a.x) - Math.abs(b.x))[0];
    if (!target) continue;
    s.cooldown = 1.1;
    raid.shots.push({ x1: s.x, x2: target.x, t: raid.t, up: false, enemy: false });
    if (raid.rnd.next() < 0.5 + 0.08 * s.stats.shoot) {
      target.hp -= (7 + 2.5 * s.stats.shoot) * shieldK(target, false);
      if (target.hp <= 0) {
        s.kills++;
        s.xp++;
      }
    }
  }
}

export const GUN_SHOT_COST = 1;
function gunsShoot(g: Game, dt: number) {
  const raid = g.raid!;
  for (const s of ready(g)) {
    if (!s.gun) continue;
    const c = col(g, s.side, s.gun.i);
    const st = s.gun.up ? c.upper : c.ground;
    if (!st || st.kind !== 'gun') continue;
    if (Math.abs(s.x - cellX(s.side, s.gun.i)) > 0.3) continue; // まだ着いていない
    s.cooldown -= dt;
    if (s.cooldown > 0) continue;
    const gx = Math.abs(cellX(s.side, s.gun.i));
    const range = s.gun.up ? GUN_RANGE.upper : GUN_RANGE.ground;
    const target = raid.enemies
      .filter((e) => e.side === s.side && Math.abs(e.x) > gx && Math.abs(e.x) - gx <= range)
      .sort((a, b) => Math.abs(a.x) - Math.abs(b.x))[0];
    if (!target) continue;
    if (g.money < GUN_SHOT_COST) {
      report(g, 'ammo', s.side, `${sideName(s.side)}の機関銃、専用弾が買えません`, `ammo${s.side}`);
      continue;
    }
    g.money -= GUN_SHOT_COST;
    raid.ammoSpent += GUN_SHOT_COST;
    s.cooldown = 0.25;
    raid.shots.push({ x1: cellX(s.side, s.gun.i), x2: target.x, t: raid.t, up: s.gun.up, enemy: false });
    if (raid.rnd.next() < 0.7) {
      target.hp -= (4 + 3 * st.lv) * shieldK(target, s.gun.up);
      if (target.hp <= 0) s.xp++;
    }
  }
}

function finishRaid(g: Game, lost: boolean) {
  const raid = g.raid!;
  if (raid.ended) return;
  raid.ended = true;
  const dead: string[] = [];
  const saved: string[] = [];
  for (const s of g.soldiers) {
    if (s.state === 'dying') {
      // 襲撃が終わるまで持ちこたえたら助かる
      s.state = 'ok';
      s.hp = Math.round(soldierMaxHp(s) * 0.3);
      saved.push(s.name);
    }
  }
  for (const s of g.soldiers) if (s.state === 'dead') dead.push(s.name);
  g.soldiers = g.soldiers.filter((s) => s.state !== 'dead');
  // 戦うと伸びる
  for (const s of g.soldiers) {
    while (s.xp >= 6) {
      s.xp -= 6;
      const k = (['shoot', 'calm', 'hp', 'move'] as const)[s.kills % 4];
      s.stats[k] = Math.min(5, s.stats[k] + 1);
    }
    s.hp = Math.min(soldierMaxHp(s), s.hp + soldierMaxHp(s) * 0.5);
    s.gun = null;
  }
  const income = 200 + 40 * g.day;
  g.money += income;
  g.lastResult = {
    day: g.day,
    kills: raid.kills,
    earned: raid.earned,
    ammoSpent: raid.ammoSpent,
    income,
    repair: repairAllCost(g),
    dead,
    saved,
    time: Math.round(raid.t),
  };
  if (lost) {
    g.phase = 'lost';
    return;
  }
  g.phase = g.day >= g.lastDay ? 'won' : 'result';
}

export function nextDay(g: Game) {
  if (g.phase !== 'result') return;
  g.day++;
  g.phase = 'build';
  g.raid = null;
  g.reports = [];
}

/** テストやバランス確認用：ふつうのプレイヤーのつもりで建てる */
export function autoBuild(g: Game) {
  repairAll(g);
  const plan: [number, StructKind][] = [
    [7, 'wall'],
    [7, 'spike'],
    [4, 'gun'],
    [5, 'wall'],
    [6, 'spike'],
    [3, 'wall'],
  ];
  for (const [i, kind] of plan) for (const s of SIDES) place(g, s, i, kind);
  for (const s of SIDES) upgrade(g, s, 7, 'ground');
  while (g.soldiers.length < 6 && g.money > HIRE_COST + 100) hire(g, g.soldiers.length % 2 ? 1 : -1);
  // 盾兵が出たら、足場と上の段の機関銃
  if (g.day >= SHIELD_FROM) {
    for (const s of SIDES) place(g, s, 5, 'scaffold');
    for (const s of SIDES) place(g, s, 5, 'gun', 'upper');
  }
  for (const s of SIDES) upgrade(g, s, 5, 'ground');
  for (const s of SIDES) upgrade(g, s, 4, 'ground');
  for (const s of SIDES) upgrade(g, s, 7, 'ground');
  for (const s of SIDES) upgrade(g, s, 7, 'floor');
}
