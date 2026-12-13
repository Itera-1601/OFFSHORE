/**
 * TD版の試作：中身（シミュレーション）
 * 斜め見下ろし（クラクラ風）。W×W のマス目の拠点が海に浮かび、中央に本部。
 * 敵は四方の海からボートで来て、上陸し、壁を壊すか回り込んで本部を目指す。
 * 位置はマス単位（マス (x,y) の中心は x+0.5, y+0.5）。描画と操作は main.ts。
 */
import { rng, type Rng } from '../core/rng';

/* ───────── 兵士の能力値 ───────── */

export const RANKS = ['D', 'C', 'B', 'A', 'S'] as const;
export type Rank = (typeof RANKS)[number];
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
  /** 射撃：当たりやすさ・傷の大きさ・射程 */
  shoot: number;
  /** 体力：打たれ強さ、瀕死で持ちこたえる時間 */
  hp: number;
  /** 機動：移動の速さ */
  move: number;
  /** 冷静：物陰の使い方（受ける傷が減る）、狙撃兵を先に撃つ */
  calm: number;
}

/* ───────── マス目と置ける物 ───────── */

export const W = 14;
/** 本部は中央の2×2 */
export const HQ = { x: 6, y: 6, size: 2 };
export const isHq = (x: number, y: number) => x >= HQ.x && x < HQ.x + HQ.size && y >= HQ.y && y < HQ.y + HQ.size;
export const inGrid = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < W;
export const CENTER = HQ.x + HQ.size / 2;

export type StructKind = 'wall' | 'spike' | 'tower' | 'perch' | 'light';
export interface Struct {
  kind: StructKind;
  lv: number;
  hp: number;
  /** これまでに払った額（売るときに9割戻る） */
  spent: number;
}
export const ITEMS: Record<StructKind, { name: string; cost: number; up: number[]; maxLv: number }> = {
  wall: { name: '土のう', cost: 10, up: [20, 40, 70], maxLv: 4 },
  spike: { name: 'トゲ', cost: 80, up: [120, 200], maxLv: 3 },
  tower: { name: '機関銃の塔', cost: 300, up: [250, 400], maxLv: 3 },
  perch: { name: '見張り台', cost: 120, up: [150, 250], maxLv: 3 },
  light: { name: '索敵塔', cost: 150, up: [200], maxLv: 2 },
};
export const WALL_NAMES = ['土のう', '木の柵', 'コンクリート', '鉄板'];
export const WALL_HP = [60, 120, 220, 380];
export const TOWER_HP = [200, 320, 480];
export const PERCH_HP = [160, 260, 380];
export const LIGHT_HP = [120, 200];
export const structName = (s: Struct) => (s.kind === 'wall' ? WALL_NAMES[s.lv - 1] : ITEMS[s.kind].name);
export function maxHpOf(s: Struct) {
  if (s.kind === 'wall') return WALL_HP[s.lv - 1];
  if (s.kind === 'tower') return TOWER_HP[s.lv - 1];
  if (s.kind === 'perch') return PERCH_HP[s.lv - 1];
  if (s.kind === 'light') return LIGHT_HP[s.lv - 1];
  return 1;
}
/** 敵の通り道をふさぐか（壊れていない壁と塔） */
export const blocks = (s: Struct | null) => !!s && s.kind !== 'spike' && s.hp > 0;
export const towerRange = (lv: number) => 4.2 + 0.4 * lv;
/** 高い所（塔・見張り台）から撃つと伸びる射程 */
export const HIGH_BONUS = 1.5;

/* ───────── 兵士と敵 ───────── */

/**
 * 部隊（Bad North 式）。隊長が能力値・等級を持ち、部下は数だけ持つ。
 * 傷はまず部下が受け、部下がいなくなってから隊長が受ける
 */
export interface Soldier {
  id: number;
  /** 隊長の名前（「ロイ隊」） */
  name: string;
  stats: Stats;
  weapon: Weapon;
  /** 向き（ラジアン。x軸が0）。見える扇の真ん中 */
  face: number;
  /** 部下の数と上限、先頭の部下の体力 */
  members: number;
  maxMembers: number;
  memberHp: number;
  /** 本部で補充中なら、補充のあとに戻る持ち場 */
  resupply: { x: number; y: number } | null;
  regen: number;
  /** 練度（0〜5）。襲撃を生き延びると上がり、新兵で補充すると下がる */
  drill: number;
  /** この時刻（襲撃の経過秒）まで、敵に位置がバレている */
  revealUntil: number;
  /** 持ち場（建築で決める・移すで変わる） */
  post: { x: number; y: number };
  x: number;
  y: number;
  hp: number;
  state: 'ok' | 'dying' | 'dead';
  dyingLeft: number;
  cooldown: number;
  xp: number;
  kills: number;
}
export const soldierMaxHp = (s: Soldier) => 60 + 20 * s.stats.hp;
export const MEMBER_HP = 40;
/** 切り合いの届く距離と、1人あたりの強さ */
export const MELEE_REACH = 1.0;
export const MELEE_DPS = 10;
export const SQUAD_SIZE = 3;
/** 部隊の人数（隊長を含む） */
export const squadSize = (s: Soldier) => (s.state === 'ok' ? s.members + 1 : 0);
/** 部隊全体の体力の割合（札のバー用） */
export const squadHpRatio = (s: Soldier) =>
  (s.members * MEMBER_HP - (s.members ? MEMBER_HP - s.memberHp : 0) + s.hp) / (s.maxMembers * MEMBER_HP + soldierMaxHp(s));
/** 隊長の武器。小隊の見える扇の形・撃つ強さ・制圧の強さが決まる（部下はアサルトライフル） */
export type Weapon = 'assault' | 'shotgun' | 'sniper';
export const WEAPONS: Record<Weapon, { name: string; range: number; half: number; dmg: number; cd: number; supp: number }> = {
  // range：扇の長さ（マス）、half：扇の半分の角度（度）、dmg：1人あたりの威力、cd：撃つ間隔、supp：当たったときの制圧
  assault: { name: 'アサルトライフル', range: 4, half: 45, dmg: 1, cd: 1.0, supp: 0.25 },
  shotgun: { name: 'ショットガン', range: 2.5, half: 70, dmg: 1.7, cd: 1.2, supp: 0.4 },
  sniper: { name: 'スナイパーライフル', range: 7, half: 15, dmg: 2.4, cd: 2.2, supp: 0.05 },
};
/** 本部から外へ向く向き */
export const outward = (p: { x: number; y: number }) => Math.atan2(p.y + 0.5 - CENTER, p.x + 0.5 - CENTER);
/** 角度の差（-π〜π） */
export const angDiff = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
/** 小隊の扇の長さ（撃てる距離。隊長の射撃で少し伸びる） */
export const rifleRange = (s: Soldier) => WEAPONS[s.weapon].range + 0.15 * s.stats.shoot;

export type EnemyKind = 'landing' | 'shield' | 'sniper';
export const ENEMY_NAMES: Record<EnemyKind, string> = { landing: '上陸兵', shield: '盾兵', sniper: '狙撃兵' };
/** 方角。0=北（y が小さい側）1=東 2=南 3=西 */
export type Dir = 0 | 1 | 2 | 3;
export const DIRS: Dir[] = [0, 1, 2, 3];
export const DIR_NAMES = ['北', '東', '南', '西'];
export interface Enemy {
  id: number;
  /** 乗ってきた船（同じ船の敵は一緒に進む） */
  boat: number;
  kind: EnemyKind;
  dir: Dir;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  captain: boolean;
  landed: boolean;
  cd: number;
  /** 壁や塔を壊している最中（止まっているので当たりやすい） */
  breaking?: boolean;
  /** 撃たれて伏せている残り秒（その間は進まず、壊さない） */
  pinned?: number;
  /** 制圧（0〜1）。たまるほど遅くなり、満タンで伏せる */
  supp?: number;
  /** 伏せたあと、制圧がたまりにくい残り秒 */
  guard?: number;
}

export type ReportKind = 'see' | 'break' | 'ammo' | 'dying' | 'cmd' | 'info';
export interface Report {
  t: number;
  kind: ReportKind;
  /** 押すと画面がそこへ動く場所 */
  at: { x: number; y: number } | null;
  text: string;
}

export type Command =
  | { type: 'move'; soldierId: number; x: number; y: number }
  | { type: 'fallback'; on: boolean }
  | { type: 'guns'; on: boolean }
  | { type: 'resupply'; soldierId: number };

interface Spawn {
  boat: number;
  at: number;
  dir: Dir;
  pos: number;
  kind: EnemyKind;
  captain: boolean;
}

export interface Raid {
  t: number;
  spawns: Spawn[];
  enemies: Enemy[];
  pending: { at: number; cmd: Command }[];
  fallback: boolean;
  gunsOn: boolean;
  reported: Set<string>;
  kills: number;
  drowned: number;
  ambushes: number;
  pins: number;
  ammoUsed: number;
  shots: { x1: number; y1: number; x2: number; y2: number; t: number; enemy: boolean; tower: boolean }[];
  rnd: Rng;
  ended: boolean;
  /** 本部までの道のり（敵が進む向きを決める） */
  flow: number[];
  flowAt: number;
}

export interface Game {
  version: 5;
  seed: number;
  day: number;
  lastDay: number;
  money: number;
  /** 機関銃の弾（発注で買った分だけ使える） */
  ammo: number;
  hqHp: number;
  hqMax: number;
  /** grid[y*W+x] */
  grid: (Struct | null)[];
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
  drowned: number;
  ambushes: number;
  pins: number;
  recruits: number;
  ammoUsed: number;
  income: number;
  bonus: number;
  dead: string[];
  saved: string[];
  time: number;
}

const NAMES = ['ケン', 'ロイ', 'サラ', 'ミナ', 'ジョー', 'ダン', 'アン', 'リョウ', 'ミオ', 'テツ', 'ユキ', 'ハル', 'ソラ', 'カイ', 'ノア', 'レン', 'エマ', 'ジン', 'ルカ', 'ナナ'];

export const at = (g: Game, x: number, y: number) => (inGrid(x, y) ? g.grid[y * W + x] : null);
const setAt = (g: Game, x: number, y: number, s: Struct | null) => {
  g.grid[y * W + x] = s;
};
export const cellOf = (v: number) => Math.floor(v);
const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

/** 本部のまわりの空いたマス（持ち場の初期値） */
function freePostNear(g: Game, taken: { x: number; y: number }[]) {
  for (let r = 1; r < W; r++) {
    for (const p of ring(r)) {
      if (at(g, p.x, p.y)) continue;
      if (taken.some((q) => q.x === p.x && q.y === p.y)) continue;
      return p;
    }
  }
  return { x: HQ.x - 1, y: HQ.y - 1 };
}

export function newSoldier(g: Game, r: Rng): Soldier {
  const stat = () => r.int(1, 3) + (r.next() < 0.15 ? 1 : 0);
  const post = freePostNear(g, g.soldiers.filter((s) => s.state !== 'dead').map((s) => s.post));
  const s: Soldier = {
    id: g.nextId++,
    name: NAMES[(g.nextId * 7) % NAMES.length],
    stats: { shoot: stat(), hp: stat(), move: stat(), calm: stat() },
    weapon: (['assault', 'assault', 'shotgun', 'sniper'] as const)[r.int(0, 3)],
    face: outward(post),
    members: SQUAD_SIZE,
    maxMembers: SQUAD_SIZE,
    memberHp: MEMBER_HP,
    resupply: null,
    regen: 0,
    drill: 0,
    revealUntil: -1,
    post,
    x: post.x + 0.5,
    y: post.y + 0.5,
    hp: 0,
    state: 'ok',
    dyingLeft: 0,
    cooldown: 0,
    xp: 0,
    kills: 0,
  };
  s.hp = soldierMaxHp(s);
  return s;
}

export function newGame(seed = 1): Game {
  const g: Game = {
    version: 5,
    seed,
    day: 1,
    lastDay: 10,
    money: 800,
    ammo: 100,
    hqHp: 500,
    hqMax: 500,
    grid: Array.from({ length: W * W }, () => null),
    soldiers: [],
    phase: 'build',
    raid: null,
    reports: [],
    nextId: 1,
    lastResult: null,
    delay: 0,
  };
  const r = rng(seed * 7919);
  // 最初は4部隊
  for (let i = 0; i < 4; i++) g.soldiers.push(newSoldier(g, r));
  return g;
}

export const isBigRaid = (day: number) => day % 10 === 0;
/** 襲撃の長さ（秒）：ふだんは60秒、大襲撃は90秒。時間が来たら残った敵は引き上げる */
export const raidLength = (day: number) => (isBigRaid(day) ? 90 : 60);
const dayRng = (g: Game) => rng(g.seed * 1000 + g.day);

/** 試作だけ：盾兵は3日目、狙撃兵は6日目から（本番は10日目・30日目） */
export const SHIELD_FROM = 3;
export const SNIPER_FROM = 6;

/** その日の襲撃の中身（乱数は日の始めに固定） */
export function planRaid(g: Game) {
  const r = dayRng(g);
  const big = isBigRaid(g.day);
  // 船でまとまって来るぶん、人数は 4＋2.5×日
  const total = Math.round((4 + 2.5 * g.day) * 1.0);
  // 方角ごとの重み（多い方角ができる）
  const weight = DIRS.map(() => 0.3 + r.next());
  const sum = weight.reduce((a, b) => a + b, 0);
  const pickDir = (): Dir => {
    let k = r.next() * sum;
    for (const d of DIRS) {
      k -= weight[d];
      if (k <= 0) return d;
    }
    return 3;
  };
  // 敵は襲撃の時間の最初の8割ほどに、3回の波で押し寄せる
  const span = raidLength(g.day) * 0.8;
  const spawns: Spawn[] = [];
  // 敵は3〜5人ずつ船に乗ってくる。同じ船の敵は同じ時・同じ場所に現れる
  let boat = 0;
  while (spawns.length < total) {
    boat++;
    const wave = r.int(0, 2);
    const t = 2 + wave * (span / 3) + r.next() * (span / 3) * 0.6;
    const dir = pickDir();
    const pos = 1.5 + r.next() * (W - 3);
    const n = Math.min(total - spawns.length, r.int(2, 4));
    for (let i = 0; i < n; i++) {
      const k = r.next();
      const kind: EnemyKind = g.day >= SNIPER_FROM && k < 0.08 ? 'sniper' : g.day >= SHIELD_FROM && k < 0.35 ? 'shield' : 'landing';
      spawns.push({ boat, at: t, dir, pos, kind, captain: false });
    }
  }
  if (big) spawns.push({ boat: ++boat, at: span * 0.7, dir: pickDir(), pos: W / 2, kind: 'landing', captain: true });
  spawns.sort((a, b) => a.at - b.at);
  const count = DIRS.map((d) => spawns.filter((s) => s.dir === d).length);
  const kinds = [...new Set(spawns.map((s) => s.kind))];
  return { spawns, total: spawns.length, count, big, kinds };
}

/** 予報（諜報：中）。規模、多い方角、敵の種類 */
export function forecast(g: Game) {
  const p = planRaid(g);
  const size = p.total < 15 ? '小' : p.total < 28 ? '中' : '大';
  const many = DIRS.slice()
    .sort((a, b) => p.count[b] - p.count[a])
    .filter((d) => p.count[d] >= p.total * 0.3)
    .map((d) => DIR_NAMES[d]);
  const lean = many.length ? `${many.join('と')}が多い` : '四方から同じくらい';
  const fresh: string[] = [];
  if (g.day === SHIELD_FROM) fresh.push('盾兵');
  if (g.day === SNIPER_FROM) fresh.push('狙撃兵');
  return { size, lean, big: p.big, kinds: p.kinds.map((k) => ENEMY_NAMES[k]), fresh };
}

export function enemyMaxHp(day: number, kind: EnemyKind, captain: boolean) {
  const base = 30 + 6 * day;
  const k = kind === 'shield' ? 1.3 : kind === 'sniper' ? 0.6 : 1;
  return Math.round(base * k * (captain ? 5 : 1));
}
const enemyBreakDps = (day: number) => 9 + day * 1.0;
const enemyShotDps = (day: number) => 2.2 + day * 0.25;
export const SNIPER_RANGE = 4;

/* ───────── 建築 ───────── */

const isPost = (g: Game, x: number, y: number) => g.soldiers.some((s) => s.state !== 'dead' && s.post.x === x && s.post.y === y);

export function canPlace(g: Game, x: number, y: number, kind: StructKind) {
  if (g.phase !== 'build' || !inGrid(x, y) || isHq(x, y) || at(g, x, y)) return false;
  if (g.money < ITEMS[kind].cost) return false;
  // 兵士の持ち場に壁は置けない（塔とトゲは置ける）
  if (kind === 'wall' && isPost(g, x, y)) return false;
  return true;
}
export function place(g: Game, x: number, y: number, kind: StructKind) {
  if (!canPlace(g, x, y, kind)) return false;
  const st: Struct = { kind, lv: 1, hp: 0, spent: ITEMS[kind].cost };
  st.hp = maxHpOf(st);
  setAt(g, x, y, st);
  g.money -= ITEMS[kind].cost;
  return true;
}
export const upgradeCost = (st: Struct) => (st.lv < ITEMS[st.kind].maxLv ? ITEMS[st.kind].up[st.lv - 1] : null);
/** 傷んでいる物は、直してからでないと強化できない */
export const needsRepair = (st: Struct) => st.kind !== 'spike' && st.hp < maxHpOf(st);
export function upgrade(g: Game, x: number, y: number) {
  const st = at(g, x, y);
  if (!st || g.phase !== 'build' || needsRepair(st)) return false;
  const c = upgradeCost(st);
  if (c === null || g.money < c) return false;
  const ratio = st.hp / maxHpOf(st);
  st.lv++;
  st.spent += c;
  st.hp = Math.round(maxHpOf(st) * ratio);
  g.money -= c;
  return true;
}
export const repairCost = (st: Struct) => (st.kind === 'spike' ? 0 : Math.ceil(((maxHpOf(st) - st.hp) / maxHpOf(st)) * st.spent * 0.5));
export function repair(g: Game, x: number, y: number) {
  const st = at(g, x, y);
  if (!st || g.phase !== 'build') return false;
  const c = repairCost(st);
  if (c === 0 || g.money < c) return false;
  g.money -= c;
  st.hp = maxHpOf(st);
  return true;
}
export const repairAllCost = (g: Game) => g.grid.reduce((a, st) => a + (st ? repairCost(st) : 0), 0);
/** 傷んだ物の数 */
export const damagedCount = (g: Game) => g.grid.filter((st) => st && repairCost(st) > 0).length;
/**
 * まとめて直す。お金が足りなければ、本部に近い物から直せるだけ直す
 * 直した数と使ったお金を返す
 */
export function repairAll(g: Game) {
  const list: { x: number; y: number; d: number }[] = [];
  for (let y = 0; y < W; y++)
    for (let x = 0; x < W; x++) {
      const st = at(g, x, y);
      if (st && repairCost(st) > 0) list.push({ x, y, d: Math.hypot(x + 0.5 - CENTER, y + 0.5 - CENTER) });
    }
  list.sort((a, b) => a.d - b.d);
  let n = 0;
  const m0 = g.money;
  for (const p of list) if (repair(g, p.x, p.y)) n++;
  return { fixed: n, left: list.length - n, spent: m0 - g.money };
}
/** 売ると、払った額（強化の分も含む）の9割が戻る */
export const sellValue = (st: Struct) => Math.floor(st.spent * 0.9);
export function sell(g: Game, x: number, y: number) {
  const st = at(g, x, y);
  if (!st || g.phase !== 'build') return false;
  g.money += sellValue(st);
  setAt(g, x, y, null);
  return true;
}

/** 発注：機関銃の弾をまとめて買う */
export const AMMO_PACK = { count: 50, cost: 40 };
export function buyAmmo(g: Game) {
  if (g.phase !== 'build' || g.money < AMMO_PACK.cost) return false;
  g.money -= AMMO_PACK.cost;
  g.ammo += AMMO_PACK.count;
  return true;
}
export const HIRE_COST = 150;
export function hire(g: Game) {
  if (g.phase !== 'build' || g.money < HIRE_COST) return null;
  g.money -= HIRE_COST;
  const s = newSoldier(g, rng(g.seed * 31 + g.nextId * 97));
  g.soldiers.push(s);
  return s;
}
/** 兵士が立てるマス：拠点の中で、本部と壊れていない壁の上ではない（塔は登れる） */
export function canStand(g: Game, x: number, y: number) {
  if (!inGrid(x, y) || isHq(x, y)) return false;
  const st = at(g, x, y);
  if (st && st.kind === 'light') return false;
  if (!st || st.kind !== 'wall') return true;
  // 襲撃中は崩れた壁の上なら立てる。建築中は壁のマス（崩れていても）を持ち場にできない（直すと埋まるため）
  return g.phase === 'raid' && st.hp <= 0;
}

/** 持ち場が壁のマスになってしまった兵士を、いちばん近い空いたマスへ移す */
export function fixPosts(g: Game) {
  const moved: string[] = [];
  for (const s of g.soldiers) {
    if (s.state === 'dead') continue;
    const st = at(g, s.post.x, s.post.y);
    if (!(st && st.kind === 'wall') && !isHq(s.post.x, s.post.y)) continue;
    const taken = g.soldiers.filter((o) => o !== s && o.state !== 'dead').map((o) => o.post);
    let best: { x: number; y: number } | null = null;
    let bd = Infinity;
    for (let y = 0; y < W; y++)
      for (let x = 0; x < W; x++) {
        if (isHq(x, y) || at(g, x, y)?.kind === 'wall' || taken.some((q) => q.x === x && q.y === y)) continue;
        const d = Math.hypot(x - s.post.x, y - s.post.y);
        if (d < bd) ((bd = d), (best = { x, y }));
      }
    if (best) {
      s.post = best;
      s.x = best.x + 0.5;
      s.y = best.y + 0.5;
      moved.push(s.name);
    }
  }
  return moved;
}
/** 建築中に持ち場を決める（ほかの兵士の持ち場なら入れかえる） */
export function setPost(g: Game, id: number, x: number, y: number) {
  const s = g.soldiers.find((o) => o.id === id);
  if (!s || g.phase !== 'build' || !canStand(g, x, y)) return false;
  const other = g.soldiers.find((o) => o !== s && o.state !== 'dead' && o.post.x === x && o.post.y === y);
  if (other) {
    other.post = { ...s.post };
    other.x = other.post.x + 0.5;
    other.y = other.post.y + 0.5;
  }
  s.post = { x, y };
  s.x = x + 0.5;
  s.y = y + 0.5;
  return true;
}

/* ───────── 襲撃 ───────── */

export function startRaid(g: Game) {
  for (const s of g.soldiers) s.face = outward(s.post);
  if (g.phase !== 'build') return;
  const plan = planRaid(g);
  g.phase = 'raid';
  g.reports = [];
  g.raid = {
    t: 0,
    spawns: plan.spawns,
    enemies: [],
    pending: [],
    fallback: false,
    gunsOn: true,
    reported: new Set(),
    kills: 0,
    drowned: 0,
    ambushes: 0,
    pins: 0,
    ammoUsed: 0,
    shots: [],
    rnd: rng(g.seed * 1000 + g.day + 500),
    ended: false,
    flow: [],
    flowAt: -99,
  };
  for (const s of alive(g)) {
    s.x = s.post.x + 0.5;
    s.y = s.post.y + 0.5;
    s.cooldown = 0;
  }
  updateFlow(g);
  if (plan.big) report(g, 'info', null, `大襲撃！ ${plan.total}の敵。隊長が来る`);
  // 兵士のいない塔は撃たない
  let empty = 0;
  let where: { x: number; y: number } | null = null;
  for (let y = 0; y < W; y++)
    for (let x = 0; x < W; x++) {
      const st = at(g, x, y);
      if (st?.kind === 'tower' && st.hp > 0 && !alive(g).some((s) => s.post.x === x && s.post.y === y)) {
        empty++;
        where = { x: x + 0.5, y: y + 0.5 };
      }
    }
  if (empty) report(g, 'info', where, `部隊のいない塔が${empty}基。その塔は撃ちません`);
  if (g.ammo <= 0) report(g, 'ammo', null, '機関銃の弾がありません。塔は撃てず、部隊のアサルトライフルなどだけで戦います');
}

const alive = (g: Game) => g.soldiers.filter((s) => s.state !== 'dead');
const ready = (g: Game) => g.soldiers.filter((s) => s.state === 'ok');

function report(g: Game, kind: ReportKind, where: { x: number; y: number } | null, text: string, once?: string) {
  const raid = g.raid;
  if (once && raid) {
    if (raid.reported.has(once)) return;
    raid.reported.add(once);
  }
  g.reports.push({ t: raid ? raid.t : 0, kind, at: where, text });
}

export function issue(g: Game, cmd: Command) {
  const raid = g.raid;
  if (!raid || g.phase !== 'raid') return;
  if (g.delay <= 0) apply(g, cmd);
  else raid.pending.push({ at: raid.t + g.delay, cmd });
  if (cmd.type === 'resupply') {
    const s = g.soldiers.find((x) => x.id === cmd.soldierId);
    if (s) report(g, 'cmd', null, `${s.name}隊、本部で補充しろ`);
  } else if (cmd.type === 'move') {
    const s = g.soldiers.find((x) => x.id === cmd.soldierId);
    if (s) report(g, 'cmd', { x: cmd.x + 0.5, y: cmd.y + 0.5 }, `${s.name}、持ち場を移れ`);
  } else if (cmd.type === 'fallback') {
    report(g, 'cmd', null, cmd.on ? '全員、本部のまわりまで下がれ' : '全員、持ち場に戻れ');
  } else {
    report(g, 'cmd', null, `兵器を${cmd.on ? '撃て' : '止めろ'}`);
  }
}

function apply(g: Game, cmd: Command) {
  const raid = g.raid!;
  if (cmd.type === 'move') {
    const s = g.soldiers.find((x) => x.id === cmd.soldierId);
    if (s && s.state === 'ok' && canStand(g, cmd.x, cmd.y)) {
      s.post = { x: cmd.x, y: cmd.y };
      s.resupply = null; // 動かしたら補充はやめる
    }
  } else if (cmd.type === 'resupply') {
    const s = g.soldiers.find((x) => x.id === cmd.soldierId);
    if (!s || s.state !== 'ok' || s.resupply) return;
    // 本部のすぐまわりの空いたマスへ。終わったら元の持ち場に戻る
    const taken = g.soldiers.filter((o) => o !== s && o.state !== 'dead').map((o) => o.post);
    const cells = ring(1).filter((p) => canStand(g, p.x, p.y) && !taken.some((q) => q.x === p.x && q.y === p.y));
    if (!cells.length) return;
    cells.sort((a, b) => dist(a, s) - dist(b, s));
    s.resupply = { ...s.post };
    s.post = cells[0];
    s.regen = 0;
  } else if (cmd.type === 'fallback') raid.fallback = cmd.on;
  else raid.gunsOn = cmd.on;
}

/** 新兵を1人入れる。お金がかかり、練度が下がる */
function recruit(g: Game, s: Soldier) {
  if (g.money < RECRUIT_COST) return false;
  g.money -= RECRUIT_COST;
  s.members++;
  s.memberHp = MEMBER_HP;
  s.drill = Math.max(0, s.drill - 1);
  return true;
}

/** 補充が必要か（部下が減っている、または隊長が傷んでいる） */
export const needsResupply = (s: Soldier) => s.members < s.maxMembers || s.hp < soldierMaxHp(s);

/** 本部のそばにいる補充中の部隊は、部下が戻り、隊長の傷も治る。その間は戦えない */
function resupplyTick(g: Game, dt: number) {
  for (const s of g.soldiers) {
    if (s.state !== 'ok' || !s.resupply) continue;
    if (dist(s, { x: s.post.x + 0.5, y: s.post.y + 0.5 }) > 0.3) continue;
    s.regen += dt;
    s.hp = Math.min(soldierMaxHp(s), s.hp + 10 * dt);
    if (s.members < s.maxMembers && s.regen >= 2.5) {
      s.regen = 0;
      if (!recruit(g, s)) {
        // お金がなければ、隊長の傷だけ治して戻る
        if (s.hp >= soldierMaxHp(s)) {
          s.post = s.resupply;
          s.resupply = null;
          report(g, 'cmd', { x: s.x, y: s.y }, `お金が足りず、${s.name}隊は欠けたまま持ち場へ戻る`);
        }
        continue;
      }
    }
    if (!needsResupply(s)) {
      s.post = s.resupply;
      s.resupply = null;
      report(g, 'cmd', { x: s.x, y: s.y }, `${s.name}隊、補充を終えて持ち場へ戻る`);
    }
  }
}
/** 補充中で、まだ戦えない */
export const isResupplying = (s: Soldier) => !!s.resupply;

const STEPS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

/** 本部までの道のり。壁や塔は「壊すのにかかる時間」の分だけ遠いと考える（壊すか回り込むかを敵が選ぶ） */
export function updateFlow(g: Game) {
  const raid = g.raid!;
  const INF = 1e9;
  const d = new Array(W * W).fill(INF);
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) if (isHq(x, y)) d[y * W + x] = 0;
  const dps = enemyBreakDps(g.day);
  const enterCost = (x: number, y: number) => {
    if (isHq(x, y)) return 1;
    const st = at(g, x, y);
    if (!blocks(st)) return 1;
    return 1 + st!.hp / dps + (st!.kind === 'tower' || st!.kind === 'perch' ? 3 : 0);
  };
  const done = new Array(W * W).fill(false);
  for (;;) {
    let best = -1;
    let bd = INF;
    for (let i = 0; i < W * W; i++) if (!done[i] && d[i] < bd) ((bd = d[i]), (best = i));
    if (best < 0) break;
    done[best] = true;
    const bx = best % W;
    const by = (best / W) | 0;
    for (const [dx, dy] of STEPS) {
      const nx = bx + dx;
      const ny = by + dy;
      if (!inGrid(nx, ny)) continue;
      // 敵は (nx,ny) から (bx,by) へ進む。手間は入る先 (bx,by) の中身で決まる
      const c = bd + enterCost(bx, by);
      if (c < d[ny * W + nx]) d[ny * W + nx] = c;
    }
  }
  raid.flow = d;
  raid.flowAt = raid.t;
}

export function step(g: Game, dt: number) {
  const raid = g.raid;
  if (!raid || g.phase !== 'raid') return;
  raid.t += dt;
  const t = raid.t;

  for (const p of raid.pending.filter((p) => p.at <= t)) apply(g, p.cmd);
  raid.pending = raid.pending.filter((p) => p.at > t);

  // 敵が現れる（海の上、拠点から少し離れたところ）
  while (raid.spawns.length && raid.spawns[0].at <= t) {
    const sp = raid.spawns.shift()!;
    const hp = enemyMaxHp(g.day, sp.kind, sp.captain);
    // 船は遠くの海に現れ、まっすぐ上陸する場所へ向かう（進路が読める）
    const off = 8 + (sp.boat % 3) * 0.6;
    const jitter = ((raid.enemies.filter((e) => e.boat === sp.boat).length % 5) - 2) * 0.18;
    const pos = [
      [sp.pos + jitter, -off],
      [W + off, sp.pos + jitter],
      [sp.pos + jitter, W + off],
      [-off, sp.pos + jitter],
    ][sp.dir];
    raid.enemies.push({
      id: g.nextId++,
      boat: sp.boat,
      kind: sp.kind,
      dir: sp.dir,
      x: pos[0],
      y: pos[1],
      hp,
      maxHp: hp,
      captain: sp.captain,
      landed: false,
      cd: 1 + raid.rnd.next() * 2,
    });
    report(g, 'see', { x: pos[0], y: pos[1] }, `${DIR_NAMES[sp.dir]}から船が来る！`, `boat${sp.dir}${Math.floor(t / 15)}`);
    if (sp.kind !== 'landing') report(g, 'see', null, `${DIR_NAMES[sp.dir]}に${ENEMY_NAMES[sp.kind]}がいます！`, `kind${sp.kind}${sp.dir}`);
  }

  if (t - raid.flowAt > 1) updateFlow(g);
  moveSoldiers(g, dt);
  resupplyTick(g, dt);
  moveEnemies(g, dt);
  soldiersShoot(g, dt);

  for (const s of g.soldiers) {
    if (s.state !== 'dying') continue;
    s.dyingLeft -= dt;
    if (s.dyingLeft <= 0) {
      s.state = 'dead';
      report(g, 'info', { x: s.x, y: s.y }, `${s.name}が死んだ`);
    }
  }

  raid.enemies = raid.enemies.filter((e) => {
    if (e.hp > 0) return true;
    raid.kills++;
    if (e.captain) report(g, 'info', { x: e.x, y: e.y }, '隊長を倒した！');
    return false;
  });
  raid.shots = raid.shots.filter((s) => t - s.t < 0.12);

  if (g.hqHp <= 0) {
    g.hqHp = 0;
    finishRaid(g, true);
    return;
  }
  if (!raid.spawns.length && !raid.enemies.length) finishRaid(g, false);
  else if (t >= raidLength(g.day)) {
    if (raid.enemies.length) report(g, 'info', null, `時間切れ。残った敵（${raid.enemies.length}）は引き上げた`);
    raid.enemies = [];
    raid.spawns = [];
    finishRaid(g, false);
  }
}

/** 下がるときの持ち場：本部のすぐまわり */
function fallbackPost(g: Game, s: Soldier, idx: number) {
  const cells = ring(1).filter((p) => canStand(g, p.x, p.y));
  if (!cells.length) return s.post;
  cells.sort((a, b) => dist(a, s.post) - dist(b, s.post));
  return cells[idx % Math.min(cells.length, 3)];
}

function targetOf(g: Game, s: Soldier, idx: number) {
  const raid = g.raid!;
  const far = Math.max(Math.abs(s.post.x + 0.5 - CENTER), Math.abs(s.post.y + 0.5 - CENTER)) > 2.5;
  const p = raid.fallback && far ? fallbackPost(g, s, idx) : s.post;
  return { x: p.x + 0.5, y: p.y + 0.5 };
}

/** 小隊の向き：見えている敵（味方が見つけた敵を含む）のうち近いものへ向く。いなければ外を向く。回るのに時間がかかる */
export const TURN_SPEED = 2.2;
function turnSquads(g: Game, dt: number) {
  const raid = g.raid!;
  for (const s of ready(g)) {
    const r = rifleRange(s) + 1.5;
    const foe = raid.enemies
      .filter((e) => e.hp > 0 && dist(e, s) <= r && seenByUs(g, e.x, e.y))
      .sort((a, b) => dist(a, s) - dist(b, s))[0];
    const want = foe ? Math.atan2(foe.y - s.y, foe.x - s.x) : outward(s.post);
    const d = angDiff(want, s.face);
    const m = Math.min(Math.abs(d), TURN_SPEED * dt);
    s.face += Math.sign(d) * m;
  }
}
function moveSoldiers(g: Game, dt: number) {
  turnSquads(g, dt);
  ready(g).forEach((s, idx) => {
    const tgt = targetOf(g, s, idx);
    const d = dist(tgt, s);
    if (d < 0.01) return;
    const m = Math.min(d, (1.6 + 0.35 * s.stats.move) * dt);
    s.x += ((tgt.x - s.x) / d) * m;
    s.y += ((tgt.y - s.y) / d) * m;
  });
}

/** 部隊が今立っている高い所（塔・見張り台。着いていれば） */
export function onHigh(g: Game, s: Soldier) {
  const x = cellOf(s.x);
  const y = cellOf(s.y);
  const st = at(g, x, y);
  if (!st || (st.kind !== 'tower' && st.kind !== 'perch') || st.hp <= 0) return null;
  if (Math.hypot(s.x - (x + 0.5), s.y - (y + 0.5)) > 0.2) return null;
  return st;
}
/** 部隊が今立っている塔（機関銃を撃てる） */
export function onTower(g: Game, s: Soldier) {
  const st = onHigh(g, s);
  return st && st.kind === 'tower' ? st : null;
}

function moveEnemies(g: Game, dt: number) {
  const raid = g.raid!;
  const day = g.day;
  for (const e of raid.enemies) {
    const buff = raid.enemies.some((c) => c.captain && dist(c, e) < 3) ? 1.5 : 1;
    const inside = e.x >= 0 && e.y >= 0 && e.x < W && e.y < W;
    if (!e.landed && inside) {
      e.landed = true;
      report(g, 'see', { x: e.x, y: e.y }, `${DIR_NAMES[e.dir]}に敵が上陸！`, `land${e.dir}`);
    }
    if (!inside) {
      // 海の上：まっすぐ拠点の端へ
      const tx = Math.max(0.5, Math.min(W - 0.5, e.x));
      const ty = Math.max(0.5, Math.min(W - 0.5, e.y));
      const d = Math.hypot(tx - e.x, ty - e.y) || 1;
      const m = Math.min(1.6 * dt, d);
      e.x += ((tx - e.x) / d) * m;
      e.y += ((ty - e.y) / d) * m;
      continue;
    }
    if (e.kind === 'sniper' && sniperAct(g, e, dt)) continue;
    if (e.supp) e.supp = Math.max(0, e.supp - SUPP_DECAY * dt);
    if (e.guard) e.guard = Math.max(0, e.guard - dt);
    // 撃たれて伏せている間は進まず、壁も壊さない（撃ち返しはする）
    if (e.pinned && e.pinned > 0) {
      e.pinned -= dt;
      e.breaking = false;
      shootNearby(g, e, dt, buff);
      continue;
    }

    const cx = cellOf(e.x);
    const cy = cellOf(e.y);
    // 目の前の兵士（塔の上には手が届かない）
    const near = ready(g).find((s) => !onHigh(g, s) && dist(s, e) < MELEE_REACH);
    if (near) {
      hurt(g, near, enemyShotDps(day) * 3 * buff * dt);
      continue;
    }
    // 本部のとなりなら本部を壊す
    if (isHq(cx, cy) || STEPS.some(([dx, dy]) => isHq(cx + dx, cy + dy))) {
      g.hqHp -= enemyBreakDps(day) * buff * dt;
      shootNearby(g, e, dt, buff);
      continue;
    }
    // 道のりのいちばん短いとなりへ
    let nx = cx;
    let ny = cy;
    let best = raid.flow[cy * W + cx];
    for (const [dx, dy] of STEPS) {
      const ax = cx + dx;
      const ay = cy + dy;
      if (!inGrid(ax, ay)) continue;
      const v = raid.flow[ay * W + ax];
      if (v < best) ((best = v), (nx = ax), (ny = ay));
    }
    const ahead = at(g, nx, ny);
    e.breaking = (nx !== cx || ny !== cy) && blocks(ahead);
    if (e.breaking) {
      // 壁や塔を壊す
      ahead!.hp -= enemyBreakDps(day) * buff * dt * (1 - 0.5 * (e.supp ?? 0));
      const tx = cx + 0.5 + (nx - cx) * 0.3;
      const ty = cy + 0.5 + (ny - cy) * 0.3;
      e.x += (tx - e.x) * Math.min(1, dt * 4);
      e.y += (ty - e.y) * Math.min(1, dt * 4);
      if (ahead!.hp <= 0) {
        ahead!.hp = 0;
        report(g, 'info', { x: nx + 0.5, y: ny + 0.5 }, `${DIR_NAMES[e.dir]}の${structName(ahead!)}が崩れた`);
        updateFlow(g);
      } else if (ahead!.hp < maxHpOf(ahead!) * 0.3) {
        report(g, 'break', { x: nx + 0.5, y: ny + 0.5 }, `${DIR_NAMES[e.dir]}：${structName(ahead!)}がもちません！`, `brk${nx},${ny}`);
      }
      shootNearby(g, e, dt, buff);
      continue;
    }
    let speed = suppSlow(e);
    if (e.kind === 'shield') speed *= 0.8;
    if (e.captain) speed *= 0.7;
    const here = at(g, cx, cy);
    if (here && here.kind === 'spike') {
      speed *= 0.4;
      e.hp -= (6 + 5 * here.lv) * dt;
    }
    const tx = nx + 0.5;
    const ty = ny + 0.5;
    const d = Math.hypot(tx - e.x, ty - e.y);
    if (d > 0.001) {
      const m = Math.min(d, speed * dt);
      e.x += ((tx - e.x) / d) * m;
      e.y += ((ty - e.y) / d) * m;
    }
    shootNearby(g, e, dt, buff);
  }
}

/** 狙撃兵：上陸したら、4マス以内に兵士がいるところで止まり、重い一発を撃つ */
function sniperAct(g: Game, e: Enemy, dt: number) {
  const raid = g.raid!;
  const targets = ready(g).filter((s) => dist(s, e) <= SNIPER_RANGE && seenByEnemy(g, s, e));
  if (!targets.length) return false;
  e.cd -= dt;
  if (e.cd > 0) return true;
  e.cd = 4.5;
  const t = targets.sort((a, b) => dist(a, e) - dist(b, e))[0];
  raid.shots.push({ x1: e.x, y1: e.y, x2: t.x, y2: t.y, t: raid.t, enemy: true, tower: false });
  if (raid.rnd.next() < (onHigh(g, t) ? 0.4 : 0.6)) {
    // 一発で瀕死にはしない：重いが、最大体力の4割まで
    const max = soldierMaxHp(t);
    const dmg = Math.min(12 + g.day * 1.5, max * 0.4);
    if (t.hp - dmg <= 0 && t.hp > max * 0.4) t.hp = 1;
    else hurt(g, t, dmg, true);
  }
  return true;
}

function shootNearby(g: Game, e: Enemy, dt: number, buff: number) {
  const target = ready(g)
    .filter((s) => dist(s, e) <= 2.5 && seenByEnemy(g, s, e))
    .sort((a, b) => dist(a, e) - dist(b, e))[0];
  if (target) hurt(g, target, enemyShotDps(g.day) * buff * dt);
}

// ---- 視界と奇襲 ----
export const lightSight = (lv: number) => 6 + lv;
/** 敵に見つかる距離：開けた場所／土のうの陰／高い所 */
export const DETECT_OPEN = 3;
export const DETECT_COVER = 1.5;
export const DETECT_HIGH = 4;
/** 撃つと位置がバレる秒数 */
export const REVEAL_TIME = 6;
/** バレていない部隊の一撃の倍率 */
export const AMBUSH = 3;
/** 補充で新兵1人を入れる値段と、下がる練度 */
export const RECRUIT_COST = 20;
export const DRILL_MAX = 5;

/** 味方から見える点か（部隊・塔・見張り台・索敵塔の視界） */
export function seenByUs(g: Game, x: number, y: number) {
  for (const s of g.soldiers) {
    if (s.state === 'dead') continue;
    if (inCone(g, s, x, y)) return true;
  }
  for (let i = 0; i < g.grid.length; i++) {
    const st = g.grid[i];
    if (!st || st.hp <= 0 || st.kind !== 'light') continue;
    if (Math.hypot((i % W) + 0.5 - x, Math.floor(i / W) + 0.5 - y) <= lightSight(st.lv)) return true;
  }
  return false;
}
/** 小隊の見える範囲：高い所はまわり全部、地上は武器の形の扇。すぐそば（1マス）は扇の外でも見える */
export function coneOf(g: Game, s: Soldier) {
  const high = onHigh(g, s);
  if (high) return { r: (high.kind === 'tower' ? towerRange(high.lv) : rifleRange(s) + HIGH_BONUS) + 0.5, half: Math.PI, face: s.face };
  return { r: rifleRange(s) + 0.5, half: (WEAPONS[s.weapon].half * Math.PI) / 180, face: s.face };
}
export function inCone(g: Game, s: Soldier, x: number, y: number) {
  const d = Math.hypot(x - s.x, y - s.y);
  if (d <= 1.2) return true;
  const c = coneOf(g, s);
  if (d > c.r) return false;
  return Math.abs(angDiff(Math.atan2(y - s.y, x - s.x), c.face)) <= c.half;
}

/** 土のうなど（壁）がとなりにあって、その陰にいるか */
export function inCover(g: Game, s: Soldier) {
  const cx = cellOf(s.x);
  const cy = cellOf(s.y);
  return STEPS.some(([dx, dy]) => {
    const st = at(g, cx + dx, cy + dy);
    return !!st && st.kind === 'wall' && st.hp > 0;
  });
}
/** 敵から部隊が見えるか */
export function seenByEnemy(g: Game, s: Soldier, e: Enemy) {
  if (isRevealed(g, s)) return true;
  const d = dist(s, e);
  if (onHigh(g, s)) return d <= DETECT_HIGH;
  return d <= (inCover(g, s) ? DETECT_COVER : DETECT_OPEN);
}
export const isRevealed = (g: Game, s: Soldier) => !!g.raid && g.raid.t < s.revealUntil;

function hurt(g: Game, s: Soldier, dmg: number, raw = false) {
  // 冷静な隊長の部隊ほど物陰を上手く使う。高い所にいると当たりにくい
  const k = raw ? 1 : (1.1 - 0.1 * s.stats.calm) * (onHigh(g, s) ? 0.5 : 1);
  let d = dmg * k;
  // 傷はまず部下が受ける
  while (d > 0 && s.members > 0) {
    const take = Math.min(d, s.memberHp);
    s.memberHp -= take;
    d -= take;
    if (s.memberHp <= 0) {
      s.members--;
      s.memberHp = MEMBER_HP;
      if (s.members === 1) report(g, 'dying', { x: s.x, y: s.y }, `${s.name}隊、残り2人！`, `low${s.id}`);
    }
  }
  if (d <= 0) return;
  s.hp -= d;
  if (s.hp <= 0 && s.state === 'ok') {
    s.hp = 0;
    s.state = 'dying';
    s.dyingLeft = 12 + 6 * s.stats.hp;
    report(g, 'dying', { x: s.x, y: s.y }, `${s.name}隊の隊長がやられた！ 動けません`);
  }
}

/** 盾兵は地上からの弾を盾で防ぐ。塔の上からなら盾は効かない */
export const shieldK = (e: Pick<Enemy, 'kind'>, fromTower: boolean) => (e.kind === 'shield' && !fromTower ? 0.6 : 1);

function soldiersShoot(g: Game, dt: number) {
  const raid = g.raid!;
  for (const s of ready(g)) {
    if (s.resupply) continue; // 補充中は戦えない
    // 地上の部隊は、目の前の敵と切り合う（Bad North 式。人数が多いほど強い）
    if (!onHigh(g, s)) {
      const foe = raid.enemies.find((e) => e.landed && e.hp > 0 && dist(e, s) < MELEE_REACH);
      if (foe) {
        hit(g, s, foe, MELEE_DPS * squadSize(s) * dt * (0.8 + 0.1 * s.stats.shoot) * (1 + 0.03 * s.drill), false, 0, 0);
        s.revealUntil = raid.t + REVEAL_TIME;
        continue;
      }
    }
    s.cooldown -= dt;
    if (s.cooldown > 0) continue;
    const tower = onTower(g, s);
    const high = onHigh(g, s);
    const useGun = !!tower && raid.gunsOn && g.ammo > 0;
    const range = useGun ? towerRange(tower!.lv) : rifleRange(s) + (high ? HIGH_BONUS : 0);
    // 自分の扇の中で、見えている敵だけを撃つ
    const near = raid.enemies.filter((e) => dist(e, s) <= range && inCone(g, s, e.x, e.y));
    const sniper = s.stats.calm >= 3 ? near.find((e) => e.kind === 'sniper') : undefined;
    const target = sniper ?? near.sort((a, b) => dist(a, s) - dist(b, s))[0];
    if (!target) continue;
    raid.shots.push({ x1: s.x, y1: s.y, x2: target.x, y2: target.y, t: raid.t, enemy: false, tower: !!high });
    // まだバレていなければ奇襲。撃ったら位置がバレる
    const amb = isRevealed(g, s) ? 1 : AMBUSH;
    if (amb > 1) {
      raid.ambushes++;
      report(g, 'info', { x: s.x, y: s.y }, `${s.name}隊の奇襲！`, `amb${s.id}`);
    }
    s.revealUntil = raid.t + REVEAL_TIME;
    const drillK = 1 + 0.015 * s.drill;
    const aimBonus = (target.breaking ? 0.15 : 0) + 0.015 * s.drill;
    if (useGun) {
      g.ammo--;
      raid.ammoUsed++;
      if (g.ammo === 20) report(g, 'ammo', { x: s.x, y: s.y }, '機関銃の弾が残りわずか', 'ammo20');
      if (g.ammo === 0) report(g, 'ammo', { x: s.x, y: s.y }, '機関銃の弾が切れた！', 'ammo0');
      // 撃つのは2人、残りは装填と見張り。人数が減ると遅くなる
      const n = squadSize(s);
      s.cooldown = (0.25 * (n >= 3 ? 1 : n === 2 ? 1.4 : 2)) / drillK;
      if (raid.rnd.next() < 0.7 + aimBonus) hit(g, s, target, (4 + 3 * tower!.lv) * amb, true, 0.06, SUPP_GUN);
      else suppress(g, target, SUPP_GUN * 0.5);
    } else {
      // 部隊の人数ぶん、まとめて撃つ（人数が減ると弱くなる）
      const w = WEAPONS[s.weapon];
      s.cooldown = w.cd / drillK;
      const volley = 0.56 * squadSize(s) * w.dmg;
      if (raid.rnd.next() < 0.5 + 0.08 * s.stats.shoot + aimBonus) hit(g, s, target, (7 + 2.5 * s.stats.shoot) * volley * amb, !!high, 0.3, w.supp);
      else suppress(g, target, w.supp * 0.5); // 外れても、かすめた弾で身をすくめる
    }
  }
}
// ---- 制圧 ----
/** 機関銃の1発でたまる制圧 */
export const SUPP_GUN = 0.2;
/** 満タンで伏せる秒数、そのあとたまりにくい秒数、1秒で減る量 */
export const PIN_TIME = 1.0;
export const PIN_GUARD = 2.5;
export const SUPP_DECAY = 0.2;
/** 制圧をためる。盾兵は半分で伏せない、隊長は効かない、隊長のそばは半分 */
function suppress(g: Game, e: Enemy, amt: number) {
  if (!e.landed || e.captain || e.hp <= 0) return;
  const raid = g.raid!;
  let k = 1;
  if (e.kind === 'shield') k *= 0.5;
  if (raid.enemies.some((c) => c.captain && dist(c, e) < 3)) k *= 0.5;
  if ((e.guard ?? 0) > 0) k *= 0.25;
  e.supp = Math.min(1, (e.supp ?? 0) + amt * k);
  if (e.supp >= 1 && e.kind !== 'shield') {
    e.pinned = PIN_TIME;
    raid.pins++;
    e.guard = PIN_TIME + PIN_GUARD;
    e.supp = 0.3;
  }
}
/** テスト用：当てる */
export const hitForTest = (g: Game, s: Soldier, e: Enemy, dmg: number, supp: number) => hit(g, s, e, dmg, false, 0, supp);
/** 制圧で遅くなる割合（1＝ふつう） */
export const suppSlow = (e: Enemy) => 1 - 0.6 * (e.supp ?? 0);
function hit(g: Game, s: Soldier, e: Enemy, dmg: number, fromTower: boolean, drown: number, supp: number) {
  const raid = g.raid!;
  const before = e.hp;
  // 船の上の敵は、当たると海に落ちて溺れることがある
  if (!e.landed && !e.captain && raid.rnd.next() < drown) {
    e.hp = 0;
    raid.drowned++;
    report(g, 'info', { x: e.x, y: e.y }, '船の上の敵を撃ち落とした（溺れた）', `drown${Math.floor(raid.t / 10)}`);
  } else {
    e.hp -= dmg * shieldK(e, fromTower);
    suppress(g, e, supp);
  }
  if (before > 0 && e.hp <= 0) {
    s.kills++;
    s.xp++;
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
      // 試作：襲撃が終わるまで持ちこたえたら助かる（本番はスタッフが救護）
      s.state = 'ok';
      s.hp = Math.round(soldierMaxHp(s) * 0.3);
      saved.push(s.name);
    }
  }
  for (const s of g.soldiers) if (s.state === 'dead') dead.push(s.name);
  g.soldiers = g.soldiers.filter((s) => s.state !== 'dead');
  for (const s of g.soldiers) {
    while (s.xp >= 6) {
      s.xp -= 6;
      const k = (['shoot', 'calm', 'hp', 'move'] as const)[s.kills % 4];
      s.stats[k] = Math.min(5, s.stats[k] + 1);
    }
    s.hp = Math.min(soldierMaxHp(s), s.hp + soldierMaxHp(s) * 0.5);
    // 生き延びた部隊は練度が上がる（欠けた部下は、お金が入ったあとに新兵で補う）
    if (s.state === 'ok') s.drill = Math.min(DRILL_MAX, s.drill + 1);
    s.memberHp = MEMBER_HP;
    s.revealUntil = -1;
    if (s.resupply) {
      s.post = s.resupply;
      s.resupply = null;
    }
    s.x = s.post.x + 0.5;
    s.y = s.post.y + 0.5;
  }
  fixPosts(g);
  // お金は1日の終わりにまとめて入る（倒した数のぶんも上乗せ）
  const income = 200 + 40 * g.day;
  const bonus = raid.kills * 10;
  g.money += income + bonus;
  let recruits = 0;
  for (const s of alive(g)) while (s.members < s.maxMembers && recruit(g, s)) recruits++;
  g.lastResult = { day: g.day, kills: raid.kills, drowned: raid.drowned, ambushes: raid.ambushes, pins: raid.pins, recruits, ammoUsed: raid.ammoUsed, income, bonus, dead, saved, time: Math.round(raid.t) };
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

/* ───────── テストやバランス確認用 ───────── */

/** 本部を囲む四角（本部の端から r マス外側）のマス */
export function ring(r: number) {
  const out: { x: number; y: number }[] = [];
  const lo = HQ.x - r;
  const hi = HQ.x + HQ.size - 1 + r;
  for (let y = lo; y <= hi; y++)
    for (let x = lo; x <= hi; x++) if (inGrid(x, y) && (x === lo || x === hi || y === lo || y === hi)) out.push({ x, y });
  return out;
}

const gradeScoreOf = (s: Soldier) => s.stats.shoot + s.stats.hp + s.stats.move + s.stats.calm;

/** ふつうのプレイヤーのつもりで建てる：塔を2〜4つ、本部から3マス外を土のうで囲む、外にトゲ */
export function autoBuild(g: Game) {
  repairAll(g);
  const towers = [
    { x: HQ.x - 2, y: HQ.y - 2 },
    { x: HQ.x + 3, y: HQ.y + 3 },
    { x: HQ.x + 3, y: HQ.y - 2 },
    { x: HQ.x - 2, y: HQ.y + 3 },
  ];
  // 持ち場：塔に弱い兵士、残りは本部の四隅
  const ss = g.soldiers.slice().sort((a, b) => gradeScoreOf(a) - gradeScoreOf(b));
  // 2部隊は本部のそばで待ち、敵の来た方へ走る（Bad North 式）
  const corners = [{ x: HQ.x - 1, y: HQ.y - 1 }, { x: HQ.x + 2, y: HQ.y + 2 }, { x: HQ.x + 2, y: HQ.y - 1 }, { x: HQ.x - 1, y: HQ.y + 2 }];
  const posts = [towers[0], towers[1], corners[0], corners[1], towers[2], towers[3], corners[2], corners[3]];
  ss.forEach((s, i) => setPost(g, s.id, posts[i % posts.length].x, posts[i % posts.length].y));
  place(g, towers[0].x, towers[0].y, 'tower');
  place(g, towers[1].x, towers[1].y, 'tower');
  for (const p of ring(3)) place(g, p.x, p.y, 'wall');
  // 大襲撃の前は弾を多めに買う
  while (g.ammo < (150 + g.day * 30) * (isBigRaid(g.day) ? 1.6 : 1) && buyAmmo(g));
  for (const t of towers.slice(2)) place(g, t.x, t.y, 'tower');
  for (const p of ring(4).filter((_, i) => i % 3 === 0)) place(g, p.x, p.y, 'spike');
  while (g.soldiers.filter((x) => x.state !== 'dead').length < 6 && g.money > HIRE_COST + 100) hire(g);
  // 塔に乗れない部隊は見張り台へ（高い所から撃つ）
  for (const p of corners.slice(2)) if (g.money > 400 && g.soldiers.some((x) => x.state !== 'dead' && x.post.x === p.x && x.post.y === p.y)) place(g, p.x, p.y, 'perch');
  for (const p of ring(3)) upgrade(g, p.x, p.y);
}
