/**
 * TD版の試作：中身（シミュレーション）
 * 斜め見下ろし（クラクラ風）。海上要塞が海に浮かび、中央に本部。本部のレベルで四方に広がる（10×10〜24×24）。
 * 敵は四方の海から船で来て、横づけして乗り込み、壁を壊すか回り込んで本部を目指す。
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

/** マス目の最大（24×24）。今使える広さは本部のレベルで決まる（baseSize） */
export const W = 24;
/** 本部は中央の2×2 */
export const HQ = { x: 11, y: 11, size: 2 };
export const isHq = (x: number, y: number) => x >= HQ.x && x < HQ.x + HQ.size && y >= HQ.y && y < HQ.y + HQ.size;
export const inGrid = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < W;
export const CENTER = HQ.x + HQ.size / 2;

/** 本部のレベル（1〜10）と要塞の広さ：Lv1 10×10 から2列ずつ、Lv8 以上は 24×24 */
export const HQ_MAX_LV = 10;
export const sizeOfLv = (lv: number) => Math.min(W, 8 + 2 * lv);
export const baseSize = (g: Game) => sizeOfLv(g.hqLv);
/** 今の要塞の範囲（lo 以上 hi 未満） */
export function baseRange(g: Game) {
  const size = baseSize(g);
  const lo = CENTER - size / 2;
  return { lo, hi: lo + size, size };
}
export const inBase = (g: Game, x: number, y: number) => {
  const { lo, hi } = baseRange(g);
  return x >= lo && y >= lo && x < hi && y < hi;
};
/** 本部を上げる値段（今のレベル → 次） */
export const hqUpCost = (lv: number) => 400 * lv;
export const hqMaxHp = (lv: number) => 500 + 100 * (lv - 1);
/** レベルごとの上限：部隊の数、兵器（機関銃の塔・大砲）の数 */
export const squadCap = (lv: number) => 3 + lv;
export const gunCap = (lv: number) => 1 + lv;
/** 大砲を置けるようになるレベル */
export const CANNON_LV = 3;

export type StructKind = 'wall' | 'spike' | 'tower' | 'perch' | 'light' | 'cannon';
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
  cannon: { name: '大砲', cost: 450, up: [350, 500], maxLv: 3 },
};
export const WALL_NAMES = ['土のう', '木の柵', 'コンクリート', '鉄板'];
export const WALL_HP = [60, 120, 220, 380];
export const TOWER_HP = [200, 320, 480];
export const PERCH_HP = [160, 260, 380];
export const LIGHT_HP = [120, 200];
export const CANNON_HP = [240, 360, 520];
export const structName = (s: Struct) => (s.kind === 'wall' ? WALL_NAMES[s.lv - 1] : ITEMS[s.kind].name);
export function maxHpOf(s: Struct) {
  if (s.kind === 'wall') return WALL_HP[s.lv - 1];
  if (s.kind === 'tower') return TOWER_HP[s.lv - 1];
  if (s.kind === 'perch') return PERCH_HP[s.lv - 1];
  if (s.kind === 'light') return LIGHT_HP[s.lv - 1];
  if (s.kind === 'cannon') return CANNON_HP[s.lv - 1];
  return 1;
}
/** 敵の通り道をふさぐか（壊れていない壁と塔） */
export const blocks = (s: Struct | null) => !!s && s.kind !== 'spike' && s.hp > 0;
export const towerRange = (lv: number) => 4.2 + 0.4 * lv;
/** 大砲：海の上の船だけを撃つ。船体を大きく削る */
export const cannonRange = (lv: number) => 7 + 0.5 * lv;
export const cannonDmg = (lv: number) => 90 + 30 * lv;
export const CANNON_CD = 3.5;
/** 大砲の1発で使う弾 */
export const CANNON_AMMO = 3;
/** 高い所（塔・見張り台）から撃つと伸びる射程 */
export const HIGH_BONUS = 1.5;
/** 兵器（数に上限がある物） */
export const isGun = (k: StructKind) => k === 'tower' || k === 'cannon';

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
  /** 敵がいないとき扇を左右に振る、その位相 */
  sweep: number;
  /** グレネードの残り（襲撃ごとに戻る） */
  nades: number;
  /** 部下の数と上限、先頭の部下の体力 */
  members: number;
  maxMembers: number;
  memberHp: number;
  /** 本部で補充中なら、補充のあとに戻る持ち場 */
  resupply: { x: number; y: number } | null;
  regen: number;
  /** 練度（0〜4 の5段階。画面では1〜5）。襲撃を生き延びると上がり、新兵で補充すると下がる */
  drill: number;
  /** この時刻（襲撃の経過秒）まで、敵に位置がバレている */
  revealUntil: number;
  /** 任務・けがで要塞にいない。この日の朝に戻る（0 なら要塞にいる） */
  away: number;
  awayWhy: 'mission' | 'hurt' | null;
  /** けがで休んでいる部下の数と、戻る日の朝 */
  hurtMembers: number;
  hurtBack: number;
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
/** 切り合いになるのは、乗り込み・上陸の直後（この秒数）の敵とだけ */
export const FRESH_TIME = 4;
export const SQUAD_SIZE = 3;
/** 部隊の人数（隊長を含む） */
export const squadSize = (s: Soldier) => (s.state === 'ok' ? s.members + 1 : 0);
/** 部隊全体の体力の割合（札のバー用） */
export const squadHpRatio = (s: Soldier) =>
  (s.members * MEMBER_HP - (s.members ? MEMBER_HP - s.memberHp : 0) + s.hp) / (s.maxMembers * MEMBER_HP + soldierMaxHp(s));
/** 隊長の武器。小隊の見える扇の形・撃つ強さ・制圧の強さが決まる（部下はアサルトライフル） */
export type Weapon = 'assault' | 'shotgun' | 'sniper' | 'grenade';
export const WEAPON_LIST: Weapon[] = ['assault', 'shotgun', 'sniper', 'grenade'];
export const WEAPONS: Record<
  Weapon,
  { name: string; short: string; range: number; half: number; swing: number; period: number; dmg: number; cd: number; supp: number }
> = {
  // range：扇の長さ（マス）、half：扇の半分の角度（度）、swing：左右に振る幅（度）、period：振る1往復の秒数
  // dmg：1人あたりの威力、cd：撃つ間隔、supp：当たったときの制圧
  assault: { name: 'アサルトライフル', short: 'AR', range: 4, half: 30, swing: 30, period: 4, dmg: 1, cd: 1.0, supp: 0.25 },
  shotgun: { name: 'ショットガン', short: 'SG', range: 2.5, half: 55, swing: 20, period: 3, dmg: 1.7, cd: 1.2, supp: 0.4 },
  sniper: { name: 'スナイパーライフル', short: 'SR', range: 7, half: 10, swing: 40, period: 9, dmg: 2.4, cd: 2.2, supp: 0.05 },
  // グレネード：隊長が山なりに投げ、まわり1マスを巻き込む。数に限りがあり、尽きたらアサルトライフルで撃つ
  grenade: { name: 'グレネード', short: 'GL', range: 3, half: 40, swing: 25, period: 4, dmg: 1, cd: 1.6, supp: 0.5 },
};
/** グレネードの数（1回の襲撃）、巻き込む半径、隊長の1発の威力（射撃1あたりの基本の何倍か） */
export const NADES = 6;
export const NADE_RADIUS = 1.0;
export const NADE_K = 2.0;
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

/** 船の種類。船体を壊せるのは要塞の兵器（機関銃の塔・大砲）だけ */
export type BoatKind = 'skiff' | 'craft' | 'armored';
export const BOATS: Record<BoatKind, { name: string; men: [number, number]; speed: number; hull: number; armor: number }> = {
  // armor：機関銃の弾が船体に効く割合。装甲艇は乗っている敵を小銃で狙えない
  skiff: { name: '小型ボート', men: [2, 2], speed: 2.4, hull: 40, armor: 1 },
  craft: { name: '上陸艇', men: [4, 5], speed: 1.4, hull: 140, armor: 1 },
  armored: { name: '装甲艇', men: [3, 3], speed: 1.1, hull: 320, armor: 0.3 },
};
/** 試作：装甲艇は10日目（最初の大襲撃）から */
export const ARMORED_FROM = 10;
export interface Boat {
  id: number;
  kind: BoatKind;
  dir: Dir;
  x: number;
  y: number;
  /** 横づけする場所（要塞の縁のすぐ外） */
  tx: number;
  ty: number;
  hp: number;
  maxHp: number;
  docked: boolean;
  /** 味方が一度でも見つけたか（見つけるまで進路も着く場所も分からない） */
  spotted: boolean;
  /** 乗っている敵の種類（見つけたときの報告用） */
  crew: EnemyKind[];
  /** 次の1人がはしごを登り始めるまで */
  next: number;
}
/** 横づけしてから1人ずつ登る間隔、はしごを登るのにかかる秒数（その間は無防備） */
export const CLIMB_GAP = 1.0;
export const CLIMB_TIME = 2.0;
export const CLIMB_HURT = 1.5;
/** 揺れる船からの弾は当たりにくい */
export const BOAT_AIM = 0.4;

export interface Enemy {
  id: number;
  /** 乗ってきた船の番号 */
  boat: number;
  /** 船に乗っている間は true */
  aboard: boolean;
  kind: EnemyKind;
  dir: Dir;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  captain: boolean;
  landed: boolean;
  /** はしごを登っている残り秒（その間は無防備） */
  climb?: number;
  /** 上陸した時刻（直後だけ切り合いになる） */
  landedAt?: number;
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

export interface Spawn {
  boat: number;
  kind: BoatKind;
  at: number;
  dir: Dir;
  pos: number;
  men: EnemyKind[];
  captain: boolean;
}

export interface Raid {
  t: number;
  big: boolean;
  spawns: Spawn[];
  boats: Boat[];
  enemies: Enemy[];
  pending: { at: number; cmd: Command }[];
  fallback: boolean;
  gunsOn: boolean;
  reported: Set<string>;
  kills: number;
  drowned: number;
  sunk: number;
  ambushes: number;
  pins: number;
  ammoUsed: number;
  /** 評価のための記録：倒れた部下、やられた隊長、始めの修理額 */
  lostMembers: number;
  leadersDown: number;
  repairAtStart: number;
  shots: { x1: number; y1: number; x2: number; y2: number; t: number; enemy: boolean; tower: boolean; nade?: boolean; cannon?: boolean }[];
  rnd: Rng;
  ended: boolean;
  /** 本部までの道のり（敵が進む向きを決める） */
  flow: number[];
  flowAt: number;
}

export interface Game {
  version: 7;
  seed: number;
  day: number;
  lastDay: number;
  money: number;
  fame: number;
  /** 機関銃の弾（発注で買った分だけ使える。大砲も使う） */
  ammo: number;
  hqLv: number;
  /** 勝った大襲撃の数（本部はこの数＋1まで上げられる） */
  bigWins: number;
  hqHp: number;
  hqMax: number;
  /** grid[y*W+x] */
  grid: (Struct | null)[];
  /** しまった物（手持ち）。置くときはお金がかからない */
  stock: Struct[];
  soldiers: Soldier[];
  /** 襲撃のある日（大襲撃は10日ごと、そのあいだは小襲撃） */
  raidDays: number[];
  /** くじを買った日（1日1回） */
  lotteryDay: number;
  phase: 'build' | 'raid' | 'result' | 'lost' | 'won';
  raid: Raid | null;
  reports: Report[];
  nextId: number;
  hires: number;
  lastResult: DayResult | null;
  /** 指示が届くまでの秒数 */
  delay: number;
  /** 今日の依頼（毎朝3件） */
  offers: Offer[];
  /** 出ている任務 */
  missions: Mission[];
  /** 襲撃のあいだ、要塞にいない部隊（任務・けが）をよけておく */
  benched: Soldier[];
  /** 借金と、限度を超えた日数 */
  debt: number;
  overDays: number;
  /** 偵察で予報が正確になった襲撃の日 */
  scoutedFor: number;
  /** 朝の知らせ（任務から帰った・けがが治った・利子） */
  morning: string[];
  /** 負けた理由（借金なら 'debt'） */
  lostWhy: 'debt' | null;
}

export type Grade = 'S' | 'A' | 'B' | 'C' | 'D';
export interface DayResult {
  day: number;
  big: boolean;
  grade: Grade;
  score: number;
  /** 減点の内訳 */
  minus: { hq: number; struct: number; men: number; ammo: number; left: number };
  reward: number;
  fame: number;
  kills: number;
  drowned: number;
  sunk: number;
  ambushes: number;
  pins: number;
  recruits: number;
  recruitCost: number;
  ammoUsed: number;
  left: number;
  dead: string[];
  saved: string[];
  time: number;
  /** 大襲撃の報酬から自動で返した借金 */
  repaid: number;
}

const NAMES = ['ケン', 'ロイ', 'サラ', 'ミナ', 'ジョー', 'ダン', 'アン', 'リョウ', 'ミオ', 'テツ', 'ユキ', 'ハル', 'ソラ', 'カイ', 'ノア', 'レン', 'エマ', 'ジン', 'ルカ', 'ナナ'];

export const at = (g: Game, x: number, y: number) => (inBase(g, x, y) ? g.grid[y * W + x] : null);
const setAt = (g: Game, x: number, y: number, s: Struct | null) => {
  g.grid[y * W + x] = s;
};
export const cellOf = (v: number) => Math.floor(v);
const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

/** 要塞のマスを全部まわる */
export function forBase(g: Game, f: (x: number, y: number) => void) {
  const { lo, hi } = baseRange(g);
  for (let y = lo; y < hi; y++) for (let x = lo; x < hi; x++) f(x, y);
}

/** 本部のまわりの空いたマス（持ち場の初期値） */
function freePostNear(g: Game, taken: { x: number; y: number }[]) {
  for (let r = 1; r < W; r++) {
    for (const p of ring(g, r)) {
      if (at(g, p.x, p.y)) continue;
      if (taken.some((q) => q.x === p.x && q.y === p.y)) continue;
      return p;
    }
  }
  return { x: HQ.x - 1, y: HQ.y - 1 };
}

/** 雇う候補（能力値と武器）。部隊になる前の形 */
export interface Candidate {
  name: string;
  stats: Stats;
  weapon: Weapon;
}
function makeCandidate(r: Rng, weapon: Weapon, nameIdx: number): Candidate {
  const stat = () => r.int(1, 3) + (r.next() < 0.15 ? 1 : 0);
  return { name: NAMES[nameIdx % NAMES.length], stats: { shoot: stat(), hp: stat(), move: stat(), calm: stat() }, weapon };
}
function fromCandidate(g: Game, c: Candidate): Soldier {
  const post = freePostNear(g, g.soldiers.filter((s) => s.state !== 'dead').map((s) => s.post));
  const s: Soldier = {
    id: g.nextId++,
    name: c.name,
    stats: { ...c.stats },
    weapon: c.weapon,
    face: outward(post),
    sweep: 0,
    nades: NADES,
    members: SQUAD_SIZE,
    maxMembers: SQUAD_SIZE,
    memberHp: MEMBER_HP,
    resupply: null,
    regen: 0,
    drill: 0,
    revealUntil: -1,
    away: 0,
    awayWhy: null,
    hurtMembers: 0,
    hurtBack: 0,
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
/** テスト用：決まった武器の部隊を足す */
export function newSoldier(g: Game, r: Rng, weapon?: Weapon): Soldier {
  return fromCandidate(g, makeCandidate(r, weapon ?? r.pick(WEAPON_LIST), g.nextId * 7));
}

/**
 * 襲撃の日程：大襲撃は10日ごと。そのあいだは小襲撃を、前の襲撃から2日か3日あけて入れる（五分五分）。
 * 大襲撃の前の日には入れない。大襲撃のあいだの小襲撃は2〜3回
 */
export function makeSchedule(seed: number, lastDay: number) {
  const r = rng(seed * 4241 + 17);
  const days: number[] = [];
  let d = 0;
  let inCycle = 0;
  while (d < lastDay) {
    const big = (Math.floor(d / 10) + 1) * 10;
    let next = d + (r.next() < 0.5 ? 2 : 3);
    if (next === big - 1) next = d + 2;
    if (next >= big - 1 || inCycle >= 3) next = big;
    if (next > lastDay) break;
    days.push(next);
    if (next % 10 === 0) inCycle = 0;
    else inCycle++;
    d = next;
  }
  return days;
}

export function newGame(seed = 1): Game {
  const lastDay = 30;
  const g: Game = {
    version: 7,
    seed,
    day: 1,
    lastDay,
    money: 800,
    fame: 0,
    ammo: 100,
    hqLv: 1,
    bigWins: 0,
    hqHp: hqMaxHp(1),
    hqMax: hqMaxHp(1),
    grid: Array.from({ length: W * W }, () => null),
    stock: [],
    soldiers: [],
    raidDays: makeSchedule(seed, lastDay),
    lotteryDay: 0,
    phase: 'build',
    raid: null,
    reports: [],
    nextId: 1,
    hires: 0,
    lastResult: null,
    delay: 0,
    offers: [],
    missions: [],
    benched: [],
    debt: 0,
    overDays: 0,
    scoutedFor: 0,
    morning: [],
    lostWhy: null,
  };
  const r = rng(seed * 7919);
  // 最初は4部隊（アサルト2・ショットガン・スナイパー）
  for (const w of ['assault', 'shotgun', 'assault', 'sniper'] as Weapon[]) g.soldiers.push(newSoldier(g, r, w));
  g.offers = makeOffers(g);
  return g;
}

export const isBigRaid = (day: number) => day % 10 === 0;
export const isRaidDay = (g: Game, day = g.day) => g.raidDays.includes(day);
/** 次の襲撃の日（今日を含む） */
export const nextRaidDay = (g: Game) => g.raidDays.find((d) => d >= g.day) ?? null;
/** 襲撃の長さ（秒）：小襲撃は60秒、大襲撃は90秒。時間が来たら残った敵は引き上げる */
export const raidLength = (day: number) => (isBigRaid(day) ? 90 : 60);
const dayRng = (g: Game, day = g.day) => rng(g.seed * 1000 + day);

/** 試作だけ：盾兵は3日目、狙撃兵は6日目から（本番は10日目・30日目） */
export const SHIELD_FROM = 3;
export const SNIPER_FROM = 6;

/** その日の敵の数：小襲撃は短く終わる規模、大襲撃は多い */
export const raidSize = (day: number) => (isBigRaid(day) ? Math.round(4 + 1.4 * day) : Math.round(4 + 0.7 * day));

/** その日の襲撃の中身（乱数は日の始めに固定） */
export function planRaid(g: Game, day = g.day) {
  const r = dayRng(g, day);
  const big = isBigRaid(day);
  const total = raidSize(day);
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
  const span = raidLength(day) * 0.8;
  const spawns: Spawn[] = [];
  let boat = 0;
  let men = 0;
  while (men < total) {
    boat++;
    const wave = r.int(0, 2);
    const t = 2 + wave * (span / 3) + r.next() * (span / 3) * 0.6;
    const k = r.next();
    const kind: BoatKind = day >= ARMORED_FROM && k < 0.15 ? 'armored' : k < 0.45 ? 'skiff' : 'craft';
    const [a, b] = BOATS[kind].men;
    const n = Math.min(total - men, r.int(a, b));
    const list: EnemyKind[] = [];
    for (let i = 0; i < n; i++) {
      const q = r.next();
      list.push(day >= SNIPER_FROM && q < 0.08 ? 'sniper' : day >= SHIELD_FROM && q < 0.35 ? 'shield' : 'landing');
    }
    // 着く場所は要塞の辺のどこか（中心からの割合。広さが変わっても同じ乱数で決まる）
    spawns.push({ boat, kind, at: t, dir: pickDir(), pos: r.next(), men: list, captain: false });
    men += n;
  }
  if (big) spawns.push({ boat: ++boat, kind: 'armored', at: span * 0.7, dir: pickDir(), pos: 0.5, men: ['landing', 'shield'], captain: true });
  spawns.sort((a, b) => a.at - b.at);
  const count = DIRS.map((d) => spawns.filter((s) => s.dir === d).reduce((a, s) => a + s.men.length, 0));
  const kinds = [...new Set(spawns.flatMap((s) => s.men))];
  const boatKinds = [...new Set(spawns.map((s) => s.kind))];
  return { spawns, total: spawns.reduce((a, s) => a + s.men.length + (s.captain ? 1 : 0), 0), count, big, kinds, boatKinds };
}

/** 予報が方角を外す割合（諜報：中） */
export const FORECAST_MISS = 0.3;
/** 予報（諜報：中）。規模、多いらしい方角（外れることがある）、敵と船の種類 */
export function forecast(g: Game, day = g.day) {
  const p = planRaid(g, day);
  const size = p.total < 12 ? '小' : p.total < 28 ? '中' : '大';
  // 方角は「らしい」までしか分からない（諜報：中。3割は外れる）。割合は出さない
  const r = rng(g.seed * 1000 + day + 313);
  const top = DIRS.slice().sort((a, b) => p.count[b] - p.count[a])[0];
  const even = p.count[top] < p.total * 0.35;
  const scouted = g.scoutedFor === day;
  const miss = !scouted && r.next() < FORECAST_MISS;
  const guess = miss ? ((top + 1 + r.int(0, 2)) % 4) : top;
  // 偵察済みなら外れず、方角ごとの割合も出す
  const lean = scouted
    ? DIRS.filter((d) => p.count[d] > 0)
        .sort((a, b) => p.count[b] - p.count[a])
        .map((d) => `${DIR_NAMES[d]}${Math.round((p.count[d] / Math.max(1, p.count.reduce((x, y) => x + y, 0))) * 100)}%`)
        .join('・')
    : even && !miss ? '方角はつかめない' : `${DIR_NAMES[guess]}が多いらしい`;
  const fresh: string[] = [];
  if (day >= SHIELD_FROM && !g.raidDays.some((d) => d < day && d >= SHIELD_FROM)) fresh.push('盾兵');
  if (day >= SNIPER_FROM && !g.raidDays.some((d) => d < day && d >= SNIPER_FROM)) fresh.push('狙撃兵');
  if (day === ARMORED_FROM) fresh.push('装甲艇');
  return { size, lean, scouted, big: p.big, kinds: p.kinds.map((k) => ENEMY_NAMES[k]), boats: p.boatKinds.map((k) => BOATS[k].name), fresh };
}

export function enemyMaxHp(day: number, kind: EnemyKind, captain: boolean) {
  const base = 30 + 2.5 * day;
  const k = kind === 'shield' ? 1.3 : kind === 'sniper' ? 0.6 : 1;
  return Math.round(base * k * (captain ? 5 : 1));
}
const enemyBreakDps = (day: number) => 9 + day * 0.5;
const enemyShotDps = (day: number) => 2.2 + day * 0.12;
export const SNIPER_RANGE = 4;

/* ───────── 建築 ───────── */

const isPost = (g: Game, x: number, y: number) => g.soldiers.some((s) => s.state !== 'dead' && s.post.x === x && s.post.y === y);
/** 置いている兵器（機関銃の塔・大砲）の数 */
export const gunCount = (g: Game) => g.grid.filter((s) => s && isGun(s.kind)).length;
/** 手持ちにある、その種類の物 */
export const stockOf = (g: Game, kind: StructKind) => g.stock.filter((s) => s.kind === kind);

/** 置けない理由（置けるなら null） */
export function whyNot(g: Game, x: number, y: number, kind: StructKind): string | null {
  if (g.phase !== 'build') return '建築のときだけ置けます';
  if (!inBase(g, x, y)) return '要塞の上をタップしてください';
  if (isHq(x, y)) return '本部の上には置けません';
  if (at(g, x, y)) return 'もう物があります';
  if (kind === 'cannon' && g.hqLv < CANNON_LV) return `大砲は本部レベル${CANNON_LV}から`;
  if (isGun(kind) && gunCount(g) >= gunCap(g.hqLv)) return `兵器（塔・大砲）は本部レベル${g.hqLv}で${gunCap(g.hqLv)}基まで`;
  if (!stockOf(g, kind).length && g.money < ITEMS[kind].cost) return 'お金が足りません';
  // 兵士の持ち場に壁は置けない（塔とトゲは置ける）
  if (kind === 'wall' && isPost(g, x, y)) return '部隊の持ち場には土のうを置けません';
  return null;
}
export const canPlace = (g: Game, x: number, y: number, kind: StructKind) => whyNot(g, x, y, kind) === null;
/** 置く。手持ちにあればそれを（お金はかからない。いちばん強化した物から）、なければ買う */
export function place(g: Game, x: number, y: number, kind: StructKind) {
  if (!canPlace(g, x, y, kind)) return false;
  const have = stockOf(g, kind).sort((a, b) => b.lv - a.lv || b.hp - a.hp)[0];
  if (have) {
    g.stock.splice(g.stock.indexOf(have), 1);
    setAt(g, x, y, have);
    return true;
  }
  const st: Struct = { kind, lv: 1, hp: 0, spent: ITEMS[kind].cost };
  st.hp = maxHpOf(st);
  setAt(g, x, y, st);
  g.money -= ITEMS[kind].cost;
  return true;
}
/** しまう：置いた物を手持ちに戻す（お金はかからない・戻らない）。置き直して配置を変える */
export function stow(g: Game, x: number, y: number) {
  const st = at(g, x, y);
  if (!st || g.phase !== 'build') return false;
  g.stock.push(st);
  setAt(g, x, y, null);
  return true;
}
/** 全部どける：置いた物を全部手持ちに戻す */
export function stowAll(g: Game) {
  let n = 0;
  forBase(g, (x, y) => {
    if (stow(g, x, y)) n++;
  });
  return n;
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
const placed = (g: Game) => {
  const out: { x: number; y: number; st: Struct }[] = [];
  forBase(g, (x, y) => {
    const st = at(g, x, y);
    if (st) out.push({ x, y, st });
  });
  return out;
};
export const repairAllCost = (g: Game) => placed(g).reduce((a, p) => a + repairCost(p.st), 0);
/** 傷んだ物の数 */
export const damagedCount = (g: Game) => placed(g).filter((p) => repairCost(p.st) > 0).length;
/**
 * まとめて直す。お金が足りなければ、本部に近い物から直せるだけ直す
 * 直した数と使ったお金を返す
 */
export function repairAll(g: Game) {
  const list = placed(g)
    .filter((p) => repairCost(p.st) > 0)
    .map((p) => ({ ...p, d: Math.hypot(p.x + 0.5 - CENTER, p.y + 0.5 - CENTER) }))
    .sort((a, b) => a.d - b.d);
  let n = 0;
  const m0 = g.money;
  for (const p of list) if (repair(g, p.x, p.y)) n++;
  return { fixed: n, left: list.length - n, spent: m0 - g.money };
}
/** 売ると、払った額（強化の分も含む）の9割が戻る。もう使わない物を手放すとき用（配置換えは「しまう」で無料） */
export const sellValue = (st: Struct) => Math.floor(st.spent * 0.9);
export function sell(g: Game, x: number, y: number) {
  const st = at(g, x, y);
  if (!st || g.phase !== 'build') return false;
  g.money += sellValue(st);
  setAt(g, x, y, null);
  return true;
}
/** 手持ちの物を売る（その種類で、いちばん弱い物から） */
export function sellStock(g: Game, kind: StructKind) {
  const st = stockOf(g, kind).sort((a, b) => a.lv - b.lv)[0];
  if (!st || g.phase !== 'build') return false;
  g.stock.splice(g.stock.indexOf(st), 1);
  g.money += sellValue(st);
  return true;
}

/** 本部を上げる：勝った大襲撃の数＋1まで。お金がかかる。要塞が四方に広がる */
export const canRaiseHq = (g: Game) =>
  g.phase === 'build' && g.hqLv < HQ_MAX_LV && g.hqLv < 1 + g.bigWins && g.money >= hqUpCost(g.hqLv);
export function raiseHq(g: Game) {
  if (!canRaiseHq(g)) return false;
  g.money -= hqUpCost(g.hqLv);
  g.hqLv++;
  g.hqMax = hqMaxHp(g.hqLv);
  g.hqHp = g.hqMax;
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
/** 雇う候補：武器の違う3人（その日・その回で決まる） */
export function candidates(g: Game): Candidate[] {
  const r = rng(g.seed * 31 + g.day * 977 + g.hires * 97);
  const ws = WEAPON_LIST.slice();
  for (let i = ws.length - 1; i > 0; i--) {
    const j = r.int(0, i);
    [ws[i], ws[j]] = [ws[j], ws[i]];
  }
  return ws.slice(0, 3).map((w, i) => makeCandidate(r, w, g.seed + g.hires * 3 + i + 5));
}
export const aliveCount = (g: Game) => g.soldiers.filter((s) => s.state !== 'dead').length;
export const canHire = (g: Game) => g.phase === 'build' && g.money >= HIRE_COST && aliveCount(g) < squadCap(g.hqLv);
export function hire(g: Game, idx = 0) {
  if (!canHire(g)) return null;
  const c = candidates(g)[idx];
  if (!c) return null;
  g.money -= HIRE_COST;
  g.hires++;
  const s = fromCandidate(g, c);
  g.soldiers.push(s);
  return s;
}

/** くじ：発注のときに1日1回。賭けられるのは手持ちの30%まで。運0での確率（運は指揮官の能力。試作は0） */
export const LOTTERY_SHARE = 0.3;
export const lotteryOdds = (luck = 0) => ({ p2: 0.07 + 0.01 * luck, p10: 0.03 + 0.0055 * luck });
export const lotteryEV = (luck = 0) => {
  const o = lotteryOdds(luck);
  return 2 * o.p2 + 10 * o.p10;
};
export const lotteryMax = (g: Game) => Math.floor(g.money * LOTTERY_SHARE);
export const canLottery = (g: Game) => g.phase === 'build' && g.lotteryDay !== g.day && lotteryMax(g) > 0;
/** 賭ける。結果（倍率 0・2・10）はその日の始めに決まっている（何度読み込んでも同じ） */
export function lottery(g: Game, amount: number, luck = 0) {
  if (!canLottery(g)) return null;
  const bet = Math.max(1, Math.min(lotteryMax(g), Math.floor(amount)));
  const roll = rng(g.seed * 1000 + g.day + 777).next();
  const o = lotteryOdds(luck);
  const mult = roll < o.p10 ? 10 : roll < o.p10 + o.p2 ? 2 : 0;
  g.money += bet * (mult - 1);
  g.lotteryDay = g.day;
  return { bet, mult, win: bet * mult };
}

/** 兵士が立てるマス：要塞の中で、本部と壊れていない壁の上ではない（塔は登れる） */
export function canStand(g: Game, x: number, y: number) {
  if (!inBase(g, x, y) || isHq(x, y)) return false;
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
    if (!(st && st.kind === 'wall') && !isHq(s.post.x, s.post.y) && inBase(g, s.post.x, s.post.y)) continue;
    const taken = g.soldiers.filter((o) => o !== s && o.state !== 'dead').map((o) => o.post);
    let best: { x: number; y: number } | null = null;
    let bd = Infinity;
    forBase(g, (x, y) => {
      if (isHq(x, y) || at(g, x, y)?.kind === 'wall' || at(g, x, y)?.kind === 'light' || taken.some((q) => q.x === x && q.y === y)) return;
      const d = Math.hypot(x - s.post.x, y - s.post.y);
      if (d < bd) ((bd = d), (best = { x, y }));
    });
    if (best) {
      s.post = best;
      s.x = (best as { x: number }).x + 0.5;
      s.y = (best as { y: number }).y + 0.5;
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
  if (g.phase !== 'build') return;
  departAll(g);
  const plan = planRaid(g);
  // 任務・けがで出ている部隊は、襲撃のあいだよけておく
  g.benched = g.soldiers.filter((s) => s.away > 0);
  g.soldiers = g.soldiers.filter((s) => s.away === 0);
  for (const s of g.soldiers) {
    s.face = outward(s.post);
    s.sweep = 0;
    s.nades = NADES;
  }
  g.phase = 'raid';
  g.reports = [];
  g.raid = {
    t: 0,
    big: plan.big,
    spawns: plan.spawns,
    boats: [],
    enemies: [],
    pending: [],
    fallback: false,
    gunsOn: true,
    reported: new Set(),
    kills: 0,
    drowned: 0,
    sunk: 0,
    ambushes: 0,
    pins: 0,
    ammoUsed: 0,
    lostMembers: 0,
    leadersDown: 0,
    repairAtStart: repairAllCost(g),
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
  // 兵士のいない兵器は撃たない
  let empty = 0;
  let where: { x: number; y: number } | null = null;
  forBase(g, (x, y) => {
    const st = at(g, x, y);
    if (st && isGun(st.kind) && st.hp > 0 && !alive(g).some((s) => s.post.x === x && s.post.y === y)) {
      empty++;
      where = { x: x + 0.5, y: y + 0.5 };
    }
  });
  if (empty) report(g, 'info', where, `部隊のいない兵器が${empty}基。その兵器は撃ちません`);
  if (g.ammo <= 0) report(g, 'ammo', null, '弾がありません。塔と大砲は撃てず、部隊の銃だけで戦います');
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
    const cells = ring(g, 1).filter((p) => canStand(g, p.x, p.y) && !taken.some((q) => q.x === p.x && q.y === p.y));
    if (!cells.length) return;
    cells.sort((a, b) => dist(a, s) - dist(b, s));
    s.resupply = { ...s.post };
    s.post = cells[0];
    s.regen = 0;
  } else if (cmd.type === 'fallback') raid.fallback = cmd.on;
  else raid.gunsOn = cmd.on;
}

/** 新兵1人の値段：隊長の等級で決まる */
export const recruitCost = (s: Soldier) => ({ D: 15, C: 20, B: 25, A: 30, S: 40 })[gradeOf(s.stats)];
/** 練度の上限（0〜4 の5段階） */
export const DRILL_MAX = 4;
/** 新兵を1人入れる。お金がかかり、練度が下がる */
function recruit(g: Game, s: Soldier) {
  const c = recruitCost(s);
  if (g.money < c) return 0;
  g.money -= c;
  s.members++;
  s.memberHp = MEMBER_HP;
  s.drill = Math.max(0, s.drill - 1);
  return c;
}

/** 補充が必要か（部下が減っている、または隊長が傷んでいる） */
/** けがで休んでいる部下を除いた、今いられる部下の上限 */
export const memberCap = (s: Soldier) => s.maxMembers - (s.hurtMembers ?? 0);
export const needsResupply = (s: Soldier) => s.members < memberCap(s) || s.hp < soldierMaxHp(s);

/** 本部のそばにいる補充中の部隊は、部下が戻り、隊長の傷も治る。その間は戦えない */
function resupplyTick(g: Game, dt: number) {
  for (const s of g.soldiers) {
    if (s.state !== 'ok' || !s.resupply) continue;
    if (dist(s, { x: s.post.x + 0.5, y: s.post.y + 0.5 }) > 0.3) continue;
    s.regen += dt;
    s.hp = Math.min(soldierMaxHp(s), s.hp + 10 * dt);
    if (s.members < memberCap(s) && s.regen >= 2.5) {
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
  forBase(g, (x, y) => {
    if (isHq(x, y)) d[y * W + x] = 0;
  });
  const dps = enemyBreakDps(g.day);
  const enterCost = (x: number, y: number) => {
    if (isHq(x, y)) return 1;
    const st = at(g, x, y);
    if (!blocks(st)) return 1;
    return 1 + st!.hp / dps + (st!.kind === 'tower' || st!.kind === 'perch' || st!.kind === 'cannon' ? 3 : 0);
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
      if (!inBase(g, nx, ny)) continue;
      // 敵は (nx,ny) から (bx,by) へ進む。手間は入る先 (bx,by) の中身で決まる
      const c = bd + enterCost(bx, by);
      if (c < d[ny * W + nx]) d[ny * W + nx] = c;
    }
  }
  raid.flow = d;
  raid.flowAt = raid.t;
}

/** 船を出す：遠くの海から、要塞の辺の決まった場所へまっすぐ向かう（進路が読める） */
function launch(g: Game, sp: Spawn) {
  const raid = g.raid!;
  const { lo, hi, size } = baseRange(g);
  const along = lo + 0.8 + sp.pos * (size - 1.6);
  // 遠くの海から来る。索敵塔や外を向いた扇で早く見つけるほど、構える時間ができる
  const off = 10;
  const edge = 0.35;
  const P = [
    { x: along, y: lo - off, tx: along, ty: lo - edge },
    { x: hi + off, y: along, tx: hi + edge, ty: along },
    { x: along, y: hi + off, tx: along, ty: hi + edge },
    { x: lo - off, y: along, tx: lo - edge, ty: along },
  ][sp.dir];
  const B = BOATS[sp.kind];
  const hull = Math.round(B.hull * (1 + g.day / 30) * (sp.captain ? 2 : 1));
  raid.boats.push({ id: sp.boat, kind: sp.kind, dir: sp.dir, x: P.x, y: P.y, tx: P.tx, ty: P.ty, hp: hull, maxHp: hull, docked: false, spotted: false, crew: sp.men, next: 0.5 });
  const crew = sp.men.map((k) => ({ kind: k, captain: false }));
  if (sp.captain) crew.unshift({ kind: 'landing', captain: true });
  for (const c of crew) {
    const hp = enemyMaxHp(g.day, c.kind, c.captain);
    raid.enemies.push({ id: g.nextId++, boat: sp.boat, aboard: true, kind: c.kind, dir: sp.dir, x: P.x, y: P.y, hp, maxHp: hp, captain: c.captain, landed: false, cd: 1 + raid.rnd.next() * 2 });
  }
}

/** 船を進める。横づけしたら1人ずつはしごを登る */
function moveBoats(g: Game, dt: number) {
  const raid = g.raid!;
  for (const b of raid.boats) {
    const crew = raid.enemies.filter((e) => e.aboard && e.boat === b.id && e.hp > 0);
    // 味方の視界（部隊の扇・索敵塔の光）に入ったら見つける。見つけた船は進路と着く場所が分かる
    if (!b.spotted && boatSeen(g, b.x, b.y)) {
      b.spotted = true;
      report(g, 'see', { x: b.x, y: b.y }, `${DIR_NAMES[b.dir]}から${BOATS[b.kind].name}！`);
      for (const k of new Set(b.crew)) if (k !== 'landing') report(g, 'see', { x: b.x, y: b.y }, `${DIR_NAMES[b.dir]}の船に${ENEMY_NAMES[k]}がいます！`, `kind${k}${b.dir}`);
    }
    if (!b.docked) {
      const d = Math.hypot(b.tx - b.x, b.ty - b.y);
      const m = Math.min(d, BOATS[b.kind].speed * dt);
      if (d > 0.001) {
        b.x += ((b.tx - b.x) / d) * m;
        b.y += ((b.ty - b.y) / d) * m;
      }
      if (d - m < 0.01) {
        b.docked = true;
        if (b.spotted) report(g, 'see', { x: b.tx, y: b.ty }, `${DIR_NAMES[b.dir]}に${BOATS[b.kind].name}が横づけ！ 乗り込んでくる`, `dock${b.dir}${Math.floor(raid.t / 10)}`);
      }
    } else if (crew.length) {
      b.next -= dt;
      if (b.next <= 0) {
        b.next = CLIMB_GAP;
        const e = crew[0];
        e.aboard = false;
        e.climb = CLIMB_TIME;
        // 縁のマスに取りつく
        const { lo, hi } = baseRange(g);
        e.x = Math.max(lo + 0.5, Math.min(hi - 0.5, b.tx));
        e.y = Math.max(lo + 0.5, Math.min(hi - 0.5, b.ty));
        e.landed = true;
      }
    }
    // 乗っている敵は船と一緒に動く（少しずつずらして並べる）
    crew.forEach((e, i) => {
      e.x = b.x + ((i % 3) - 1) * 0.22;
      e.y = b.y + (Math.floor(i / 3) - 0.5) * 0.22;
    });
  }
  raid.boats = raid.boats.filter((b) => b.hp > 0 && (!b.docked || raid.enemies.some((e) => e.aboard && e.boat === b.id)));
}

/** 船体に傷を与える（要塞の兵器だけ）。沈むと乗っている敵は溺れる（大襲撃の隊長は泳いで来る） */
function hurtBoat(g: Game, b: Boat, dmg: number) {
  const raid = g.raid!;
  if (b.hp <= 0) return;
  b.hp -= dmg * BOATS[b.kind].armor;
  if (b.hp > 0) return;
  b.hp = 0;
  raid.sunk++;
  let drowned = 0;
  for (const e of raid.enemies) {
    if (!e.aboard || e.boat !== b.id) continue;
    if (e.captain) {
      // 隊長は泳いで縁にたどり着く
      e.aboard = false;
      e.x = b.x;
      e.y = b.y;
      continue;
    }
    e.hp = 0;
    drowned++;
  }
  raid.drowned += drowned;
  report(g, 'info', { x: b.x, y: b.y }, `${BOATS[b.kind].name}を沈めた！（${drowned}人が溺れた）`);
}

export function step(g: Game, dt: number) {
  const raid = g.raid;
  if (!raid || g.phase !== 'raid') return;
  raid.t += dt;
  const t = raid.t;

  for (const p of raid.pending.filter((p) => p.at <= t)) apply(g, p.cmd);
  raid.pending = raid.pending.filter((p) => p.at > t);

  while (raid.spawns.length && raid.spawns[0].at <= t) launch(g, raid.spawns.shift()!);

  if (t - raid.flowAt > 1) updateFlow(g);
  moveSoldiers(g, dt);
  resupplyTick(g, dt);
  moveBoats(g, dt);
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
  raid.shots = raid.shots.filter((s) => t - s.t < (s.nade || s.cannon ? 0.3 : 0.12));

  if (g.hqHp <= 0) {
    g.hqHp = 0;
    finishRaid(g, true);
    return;
  }
  if (!raid.spawns.length && !raid.enemies.length) finishRaid(g, false);
  else if (t >= raidLength(g.day)) {
    const left = raid.enemies.length;
    if (left) report(g, 'info', null, `時間切れ。残った敵（${left}）は引き上げた`);
    raid.enemies = [];
    raid.spawns = [];
    raid.boats = [];
    finishRaid(g, false, left);
  }
}

/** 下がるときの持ち場：本部のすぐまわり */
function fallbackPost(g: Game, s: Soldier, idx: number) {
  const cells = ring(g, 1).filter((p) => canStand(g, p.x, p.y));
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

/**
 * 小隊の向き：見えている敵（味方が見つけた敵を含む）のうち近いものへ向く。
 * いなければ外向きを中心に扇を左右に振る（武器ごとの幅と速さ）。回るのに時間がかかる
 */
export const TURN_SPEED = 2.2;
/** 敵がいないときに向く向き（外向き＋振り） */
export const sweepFace = (s: Soldier) => {
  const w = WEAPONS[s.weapon];
  return outward(s.post) + ((w.swing * Math.PI) / 180) * Math.sin(s.sweep);
};
function turnSquads(g: Game, dt: number) {
  const raid = g.raid!;
  for (const s of ready(g)) {
    const r = rifleRange(s) + 1.5;
    const foe = raid.enemies
      .filter((e) => e.hp > 0 && dist(e, s) <= r && seenByUs(g, e.x, e.y))
      .sort((a, b) => dist(a, s) - dist(b, s))[0];
    let want: number;
    if (foe) want = Math.atan2(foe.y - s.y, foe.x - s.x);
    else {
      s.sweep += (dt * 2 * Math.PI) / WEAPONS[s.weapon].period;
      want = sweepFace(s);
    }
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

/** 部隊が今立っている高い所（塔・見張り台・大砲。着いていれば） */
export function onHigh(g: Game, s: Soldier) {
  const x = cellOf(s.x);
  const y = cellOf(s.y);
  const st = at(g, x, y);
  if (!st || (st.kind !== 'tower' && st.kind !== 'perch' && st.kind !== 'cannon') || st.hp <= 0) return null;
  if (Math.hypot(s.x - (x + 0.5), s.y - (y + 0.5)) > 0.2) return null;
  return st;
}
/** 部隊が今立っている塔（機関銃を撃てる） */
export function onTower(g: Game, s: Soldier) {
  const st = onHigh(g, s);
  return st && st.kind === 'tower' ? st : null;
}
export function onCannon(g: Game, s: Soldier) {
  const st = onHigh(g, s);
  return st && st.kind === 'cannon' ? st : null;
}
/** 乗り込み・上陸の直後か（切り合いになる） */
export const isFresh = (g: Game, e: Enemy) => e.landedAt !== undefined && !!g.raid && g.raid.t - e.landedAt < FRESH_TIME;

function moveEnemies(g: Game, dt: number) {
  const raid = g.raid!;
  const day = g.day;
  const { lo, hi } = baseRange(g);
  for (const e of raid.enemies) {
    const buff = raid.enemies.some((c) => c.captain && dist(c, e) < 3) ? 1.5 : 1;
    if (e.aboard) {
      // 船の上から撃つ（揺れるので当たりにくい）
      shootNearby(g, e, dt, buff * BOAT_AIM, 3);
      continue;
    }
    // はしごを登っている間は何もできない
    if (e.climb !== undefined && e.climb > 0) {
      e.climb -= dt;
      if (e.climb <= 0) {
        e.climb = 0;
        e.landedAt = raid.t;
        if (seenByUs(g, e.x, e.y) || raid.boats.some((b) => b.id === e.boat && b.spotted)) report(g, 'see', { x: e.x, y: e.y }, `${DIR_NAMES[e.dir]}に敵が乗り込んだ！`, `land${e.dir}${Math.floor(raid.t / 10)}`);
      }
      continue;
    }
    const inside = e.x >= lo && e.y >= lo && e.x < hi && e.y < hi;
    if (!inside) {
      // 沈んだ船から泳いできた隊長：まっすぐ縁へ
      const tx = Math.max(lo + 0.5, Math.min(hi - 0.5, e.x));
      const ty = Math.max(lo + 0.5, Math.min(hi - 0.5, e.y));
      const d = Math.hypot(tx - e.x, ty - e.y) || 1;
      const m = Math.min(0.8 * dt, d);
      e.x += ((tx - e.x) / d) * m;
      e.y += ((ty - e.y) / d) * m;
      if (d - m < 0.05) {
        e.landed = true;
        e.climb = CLIMB_TIME;
      }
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
    // 目の前に兵士がいれば足を止める（塔の上には手が届かない）。乗り込んだ直後なら切り合い、そうでなければ撃ち合い
    const near = ready(g).find((s) => !onHigh(g, s) && dist(s, e) < MELEE_REACH);
    if (near) {
      hurt(g, near, enemyShotDps(day) * (isFresh(g, e) ? 3 : 1.5) * buff * dt);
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
      if (!inBase(g, ax, ay)) continue;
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
    const dmg = Math.min(12 + g.day * 1.2, max * 0.4);
    if (t.hp - dmg <= 0 && t.hp > max * 0.4) t.hp = 1;
    else hurt(g, t, dmg, true);
  }
  return true;
}

function shootNearby(g: Game, e: Enemy, dt: number, buff: number, reach = 2.5) {
  const target = ready(g)
    .filter((s) => dist(s, e) <= reach && seenByEnemy(g, s, e))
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
/** すぐそば（扇の外でも見える距離） */
export const NEAR_SIGHT = 1.2;

/** 味方から見える点か（部隊・塔・見張り台・索敵塔の視界） */
export function seenByUs(g: Game, x: number, y: number) {
  for (const s of g.soldiers) {
    if (s.state === 'dead') continue;
    if (inCone(g, s, x, y)) return true;
  }
  let lit = false;
  forBase(g, (cx, cy) => {
    if (lit) return;
    const st = at(g, cx, cy);
    if (!st || st.hp <= 0 || st.kind !== 'light') return;
    if (Math.hypot(cx + 0.5 - x, cy + 0.5 - y) <= lightSight(st.lv)) lit = true;
  });
  return lit;
}
/** 船は大きいので、人より遠くから見つけられる（扇・光の長さ＋この分） */
export const BOAT_SIGHT = 3;
export function boatSeen(g: Game, x: number, y: number) {
  for (const s of g.soldiers) {
    if (s.state === 'dead') continue;
    const c = coneOf(g, s);
    const d = Math.hypot(x - s.x, y - s.y);
    if (d <= c.r + BOAT_SIGHT && Math.abs(angDiff(Math.atan2(y - s.y, x - s.x), c.face)) <= c.half) return true;
  }
  let lit = false;
  forBase(g, (cx, cy) => {
    const st = at(g, cx, cy);
    if (!lit && st && st.hp > 0 && st.kind === 'light' && Math.hypot(cx + 0.5 - x, cy + 0.5 - y) <= lightSight(st.lv) + BOAT_SIGHT) lit = true;
  });
  return lit;
}
/** 小隊の見える範囲：高い所はまわり全部、地上は武器の形の扇。すぐそば（1マス）は扇の外でも見える */
export function coneOf(g: Game, s: Soldier) {
  const high = onHigh(g, s);
  if (high) {
    const r = high.kind === 'tower' ? towerRange(high.lv) : high.kind === 'cannon' ? cannonRange(high.lv) : rifleRange(s) + HIGH_BONUS;
    return { r: r + 0.5, half: Math.PI, face: s.face };
  }
  return { r: rifleRange(s) + 0.5, half: (WEAPONS[s.weapon].half * Math.PI) / 180, face: s.face };
}
export function inCone(g: Game, s: Soldier, x: number, y: number) {
  const d = Math.hypot(x - s.x, y - s.y);
  if (d <= NEAR_SIGHT) return true;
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
  const raid = g.raid;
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
      if (raid) raid.lostMembers++;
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
    if (raid) raid.leadersDown++;
    report(g, 'dying', { x: s.x, y: s.y }, `${s.name}隊の隊長がやられた！ 動けません`);
  }
}

/** 盾兵は地上からの弾を盾で防ぐ。塔の上からなら盾は効かない */
export const shieldK = (e: Pick<Enemy, 'kind'>, fromTower: boolean) => (e.kind === 'shield' && !fromTower ? 0.6 : 1);

const boatOf = (g: Game, e: Enemy) => g.raid!.boats.find((b) => b.id === e.boat && e.aboard) ?? null;
/** 小銃で狙えるか（装甲艇に乗っている敵は狙えない） */
const rifleCanHit = (g: Game, e: Enemy) => {
  const b = boatOf(g, e);
  return !b || b.kind !== 'armored';
};

function soldiersShoot(g: Game, dt: number) {
  const raid = g.raid!;
  for (const s of ready(g)) {
    if (s.resupply) continue; // 補充中は戦えない
    // 地上の部隊は、乗り込んだ直後の敵とだけ切り合う（Bad North 式。人数が多いほど強い）
    if (!onHigh(g, s)) {
      const foe = raid.enemies.find((e) => e.landed && e.hp > 0 && isFresh(g, e) && dist(e, s) < MELEE_REACH);
      if (foe) {
        hit(g, s, foe, MELEE_DPS * squadSize(s) * dt * (0.8 + 0.1 * s.stats.shoot) * (1 + 0.03 * s.drill), false, 0, 0);
        s.revealUntil = raid.t + REVEAL_TIME;
        continue;
      }
    }
    s.cooldown -= dt;
    if (s.cooldown > 0) continue;
    const drillK = 1 + 0.015 * s.drill;
    // 大砲：海の上の船だけを撃つ
    const cannon = onCannon(g, s);
    if (cannon) {
      if (!raid.gunsOn || g.ammo < CANNON_AMMO) continue;
      const r = cannonRange(cannon.lv);
      const b = raid.boats.filter((b) => b.hp > 0 && dist(b, s) <= r && seenByUs(g, b.x, b.y)).sort((a, c) => dist(a, s) - dist(c, s))[0];
      if (!b) continue;
      g.ammo -= CANNON_AMMO;
      raid.ammoUsed += CANNON_AMMO;
      const n = squadSize(s);
      s.cooldown = (CANNON_CD * (n >= 3 ? 1 : n === 2 ? 1.4 : 2)) / drillK;
      raid.shots.push({ x1: s.x, y1: s.y, x2: b.x, y2: b.y, t: raid.t, enemy: false, tower: true, cannon: true });
      if (raid.rnd.next() < 0.75 + 0.015 * s.drill) hurtBoat(g, b, cannonDmg(cannon.lv));
      s.revealUntil = raid.t + REVEAL_TIME;
      continue;
    }
    const tower = onTower(g, s);
    const high = onHigh(g, s);
    const useGun = !!tower && raid.gunsOn && g.ammo > 0;
    const nade = !useGun && s.weapon === 'grenade' && s.nades > 0;
    const range = useGun ? towerRange(tower!.lv) : rifleRange(s) + (high ? HIGH_BONUS : 0);
    // 自分の扇の中で、見えている敵だけを撃つ
    const near = raid.enemies.filter((e) => e.hp > 0 && dist(e, s) <= range && inCone(g, s, e.x, e.y) && (useGun || rifleCanHit(g, e)));
    const sniper = s.stats.calm >= 3 ? near.find((e) => e.kind === 'sniper' && !e.aboard) : undefined;
    const target = sniper ?? near.sort((a, b) => dist(a, s) - dist(b, s))[0];
    if (!target) continue;
    raid.shots.push({ x1: s.x, y1: s.y, x2: target.x, y2: target.y, t: raid.t, enemy: false, tower: !!high, nade });
    // まだバレていなければ奇襲。撃ったら位置がバレる
    const amb = isRevealed(g, s) ? 1 : AMBUSH;
    if (amb > 1) {
      raid.ambushes++;
      report(g, 'info', { x: s.x, y: s.y }, `${s.name}隊の奇襲！`, `amb${s.id}`);
    }
    s.revealUntil = raid.t + REVEAL_TIME;
    const aimBonus = (target.breaking ? 0.15 : 0) + 0.015 * s.drill;
    if (useGun) {
      g.ammo--;
      raid.ammoUsed++;
      if (g.ammo === 20) report(g, 'ammo', { x: s.x, y: s.y }, '弾が残りわずか', 'ammo20');
      if (g.ammo === 0) report(g, 'ammo', { x: s.x, y: s.y }, '弾が切れた！', 'ammo0');
      // 撃つのは2人、残りは装填と見張り。人数が減ると遅くなる
      const n = squadSize(s);
      s.cooldown = (0.25 * (n >= 3 ? 1 : n === 2 ? 1.4 : 2)) / drillK;
      // 船の上の敵を撃つと、船体にも当たる（機関銃は要塞の兵器なので船を壊せる）
      const b = boatOf(g, target);
      if (b) hurtBoat(g, b, (4 + 3 * tower!.lv) * 1.5);
      if (raid.rnd.next() < 0.7 + aimBonus) hit(g, s, target, (4 + 3 * tower!.lv) * amb, true, b && b.kind === 'armored' ? 0 : 0.06, SUPP_GUN);
      else suppress(g, target, SUPP_GUN * 0.5);
    } else if (nade) {
      // グレネード：山なりに投げてまわりを巻き込む。船体は壊せない。部下3人はアサルトライフルで撃つ
      s.nades--;
      s.cooldown = WEAPONS.grenade.cd / drillK;
      if (s.nades === 0) report(g, 'ammo', { x: s.x, y: s.y }, `${s.name}隊のグレネードが尽きた`, `nade${s.id}`);
      const base = (7 + 2.5 * s.stats.shoot) * amb;
      for (const e of raid.enemies)
        if (e.hp > 0 && dist(e, target) <= NADE_RADIUS && rifleCanHit(g, e)) hit(g, s, e, base * NADE_K, !!high, 0.25, WEAPONS.grenade.supp);
      const volley = 0.56 * s.members;
      if (volley > 0 && raid.rnd.next() < 0.5 + 0.08 * s.stats.shoot + aimBonus) hit(g, s, target, base * volley, !!high, 0.3, WEAPONS.assault.supp);
    } else {
      // 部隊の人数ぶん、まとめて撃つ（人数が減ると弱くなる）。グレネードが尽きた隊長はアサルトライフル
      const w = WEAPONS[s.weapon === 'grenade' ? 'assault' : s.weapon];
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
  if (e.aboard && !e.captain && raid.rnd.next() < drown) {
    e.hp = 0;
    raid.drowned++;
    report(g, 'info', { x: e.x, y: e.y }, '船の上の敵を撃ち落とした（溺れた）', `drown${Math.floor(raid.t / 10)}`);
  } else {
    // はしごを登っている敵は無防備
    const k = e.climb !== undefined && e.climb > 0 ? CLIMB_HURT : 1;
    e.hp -= dmg * shieldK(e, fromTower) * k;
    suppress(g, e, supp);
  }
  if (before > 0 && e.hp <= 0) {
    s.kills++;
    s.xp++;
  }
}

/* ───────── 評価と報酬 ───────── */

/** 報酬の倍率（C を1として）と名声 */
export const GRADE_MULT: Record<Grade, number> = { S: 1.8, A: 1.5, B: 1.2, C: 1, D: 0 };
export const FAME_BIG: Record<Grade, number> = { S: 5, A: 3, B: 2, C: 1, D: 0 };
/** 襲撃の基本の報酬（C のとき）。小襲撃は大襲撃の3分の1 */
export const bigReward = (day: number) => 600 + 60 * day;
export const baseReward = (day: number) => (isBigRaid(day) ? bigReward(day) : Math.round(bigReward(day) / 3));
/** 毎日の決まった収入。残りは任務で稼ぐ（spec/dispatch.md） */
export const dailyIncome = (day: number) => 50 + 5 * day;

/** 100点からの減点で評価を出す */
export function gradeRaid(r: { hqLoss: number; hqMax: number; structCost: number; lostMembers: number; leadersDown: number; ammoUsed: number; left: number }) {
  const minus = {
    hq: Math.min(35, (r.hqLoss / r.hqMax) * 70),
    struct: Math.min(25, r.structCost / 8),
    men: Math.min(25, r.lostMembers * 2 + r.leadersDown * 8),
    ammo: Math.min(10, r.ammoUsed / 40),
    left: Math.min(15, r.left * 1.5),
  };
  for (const k of Object.keys(minus) as (keyof typeof minus)[]) minus[k] = Math.round(minus[k]);
  const score = Math.max(0, 100 - minus.hq - minus.struct - minus.men - minus.ammo - minus.left);
  const grade: Grade = score >= 90 ? 'S' : score >= 75 ? 'A' : score >= 55 ? 'B' : 'C';
  return { score, grade, minus };
}

function finishRaid(g: Game, lost: boolean, left = 0) {
  const raid = g.raid!;
  if (raid.ended) return;
  raid.ended = true;
  const dead: string[] = [];
  const saved: string[] = [];
  for (const s of g.soldiers) {
    if (s.state === 'dying') {
      // 試作：襲撃が終わるまで持ちこたえたら助かる
      s.state = 'ok';
      s.hp = Math.round(soldierMaxHp(s) * 0.3);
      saved.push(s.name);
    }
  }
  for (const s of g.soldiers) if (s.state === 'dead') dead.push(s.name);
  const ev = gradeRaid({
    hqLoss: g.hqMax - g.hqHp,
    hqMax: g.hqMax,
    structCost: Math.max(0, repairAllCost(g) - raid.repairAtStart),
    lostMembers: raid.lostMembers,
    leadersDown: raid.leadersDown + dead.length,
    ammoUsed: raid.ammoUsed,
    left,
  });
  const grade: Grade = lost ? 'D' : ev.grade;
  const big = raid.big;
  const reward = Math.round(baseReward(g.day) * GRADE_MULT[grade]);
  const fame = big ? FAME_BIG[grade] : grade === 'S' || grade === 'A' ? 1 : 0;
  const base = {
    day: g.day,
    big,
    grade,
    score: lost ? 0 : ev.score,
    minus: ev.minus,
    reward,
    fame,
    kills: raid.kills,
    drowned: raid.drowned,
    sunk: raid.sunk,
    ambushes: raid.ambushes,
    pins: raid.pins,
    ammoUsed: raid.ammoUsed,
    left,
    dead,
    saved,
    time: Math.round(raid.t),
  };
  if (lost) {
    g.lastResult = { ...base, recruits: 0, recruitCost: 0, repaid: 0 };
    g.soldiers.push(...g.benched);
    g.benched = [];
    g.phase = 'lost';
    return;
  }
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
  // 報酬は評価で決まる。名声も
  g.money += reward;
  g.fame += fame;
  if (big) g.bigWins++;
  // 借金は大襲撃の報酬から自動で返す
  let repaid = 0;
  if (big && g.debt > 0) {
    repaid = Math.min(g.debt, reward, g.money);
    g.debt -= repaid;
    g.money -= repaid;
  }
  let recruits = 0;
  let recruitCostSum = 0;
  for (const s of alive(g))
    while (s.members < memberCap(s)) {
      const c = recruit(g, s);
      if (!c) break;
      recruits++;
      recruitCostSum += c;
    }
  g.lastResult = { ...base, recruits, recruitCost: recruitCostSum, repaid };
  g.soldiers.push(...g.benched);
  g.benched = [];
  g.phase = g.day >= g.lastDay ? 'won' : 'result';
}

/** 次の日へ。襲撃のあとの結果からでも、襲撃のない日の建築からでも進める。本部の体力は満タンに戻る */
export function nextDay(g: Game) {
  if (g.phase !== 'result' && !(g.phase === 'build' && !isRaidDay(g))) return false;
  departAll(g);
  g.day++;
  g.phase = 'build';
  g.raid = null;
  g.reports = [];
  g.hqHp = g.hqMax;
  g.morning = [];
  healAll(g);
  settleMissions(g);
  g.money += dailyIncome(g.day);
  // 利子：毎朝、借りている額の1%
  if (g.debt > 0) {
    const i = Math.ceil(g.debt * DEBT_RATE);
    g.debt += i;
    g.morning.push(`借金の利子 ${'$' + i}（借金 ${'$' + g.debt}）`);
  }
  if (g.debt > debtLimit(g)) {
    g.overDays++;
    g.morning.push(`借金が限度を超えている（${g.overDays}日目。3日続くと負け）`);
    if (g.overDays >= DEBT_OVER_DAYS) {
      g.phase = 'lost';
      g.lostWhy = 'debt';
      return true;
    }
  } else g.overDays = 0;
  g.offers = makeOffers(g);
  return true;
}

/* ───────── 派遣（spec/dispatch.md） ───────── */

export type MissionKind = 'escort' | 'pirates' | 'scout' | 'contract';
export const MISSIONS: Record<MissionKind, { name: string; stars: [number, number]; mult: number; days: number; fame: number; weight: number; note: string }> = {
  escort: { name: '護衛', stars: [1, 3], mult: 1.0, days: 1, fame: 0, weight: 35, note: '次の朝に帰る' },
  pirates: { name: '海賊討伐', stars: [3, 5], mult: 1.3, days: 1, fame: 1, weight: 25, note: '名声＋1' },
  scout: { name: '偵察', stars: [1, 2], mult: 0.5, days: 1, fame: 0, weight: 15, note: '次の襲撃の予報が正確になる' },
  contract: { name: '長期契約', stars: [2, 4], mult: 3.6, days: 3, fame: 0, weight: 25, note: '3日後の朝に帰る' },
};
/** ★ごとに必要な強さと報酬の倍数 */
export const STAR_NEED = [0, 5, 7, 9, 11, 13];
export const STAR_MULT = [0, 0.6, 1.0, 1.5, 2.2, 3.0];
/** 任務の基準額 */
export const missionBase = (day: number) => 70 + 7 * day;
/** 出るランクの上限：10日ごとに1つ上がる（1〜10日目 ★3） */
export const maxStar = (day: number) => Math.min(5, 3 + Math.floor((day - 1) / 10));
export const OFFERS_PER_DAY = 3;
/** けがで休む日数 */
export const HURT_DAYS = 2;
/** 大成功の確率（運0）と倍率 */
export const GREAT_P = 0.05;
export const GREAT_MULT = 1.5;

export interface Offer {
  kind: MissionKind;
  star: number;
  reward: number;
  need: number;
  /** 受けた部隊（null なら受けていない） */
  squadId: number | null;
}
export interface Mission {
  kind: MissionKind;
  star: number;
  reward: number;
  need: number;
  squadId: number;
  name: string;
  back: number;
  strength: number;
  great: boolean;
}

/** 小隊の強さ：隊長の等級（D1〜S5）＋練度（1〜5）＋人数（けがをしていない人数・隊長を含む） */
export const strengthOf = (s: Soldier) => RANKS.indexOf(gradeOf(s.stats)) + 1 + (s.drill + 1) + (s.state === 'ok' ? s.members + 1 : 0);

export type Outcome = 'safe' | 'minor' | 'bad';
/** 出す前に分かる結果 */
export function predict(strength: number, need: number) {
  const gap = strength - need;
  const outcome: Outcome = gap >= 0 ? 'safe' : gap >= -2 ? 'minor' : 'bad';
  return {
    gap,
    outcome,
    hurtMembers: outcome === 'safe' ? 0 : outcome === 'minor' ? 1 : 2,
    captainHurt: outcome === 'bad',
    rewardMult: outcome === 'bad' ? 0.5 : 1,
  };
}

/** 今日の依頼：その日の乱数で決まる。大襲撃の日は来ない */
export function makeOffers(g: Game): Offer[] {
  if (isBigRaid(g.day) || g.day > g.lastDay) return [];
  const r = rng(g.seed * 1000 + g.day + 901);
  const top = maxStar(g.day);
  const kinds = (Object.keys(MISSIONS) as MissionKind[]).filter((k) => MISSIONS[k].stars[0] <= top);
  const total = kinds.reduce((a, k) => a + MISSIONS[k].weight, 0);
  const out: Offer[] = [];
  for (let i = 0; i < OFFERS_PER_DAY; i++) {
    let roll = r.next() * total;
    let kind = kinds[0];
    for (const k of kinds) {
      roll -= MISSIONS[k].weight;
      if (roll < 0) {
        kind = k;
        break;
      }
    }
    const m = MISSIONS[kind];
    const star = r.int(m.stars[0], Math.min(m.stars[1], top));
    out.push({ kind, star, need: STAR_NEED[star], reward: Math.round(missionBase(g.day) * STAR_MULT[star] * m.mult), squadId: null });
  }
  return out;
}

/** 任務に出せる部隊：要塞にいて、倒れていない */
export const canSend = (g: Game, s: Soldier) => g.phase === 'build' && s.state === 'ok' && s.away === 0 && !g.offers.some((o) => o.squadId === s.id);

/** 依頼を受けて部隊を出す。その日の建築のあいだは取り消せる */
export function dispatch(g: Game, offerIdx: number, squadId: number) {
  const o = g.offers[offerIdx];
  const s = g.soldiers.find((x) => x.id === squadId);
  if (!o || !s || o.squadId !== null || !canSend(g, s)) return false;
  o.squadId = s.id;
  return true;
}
export function recall(g: Game, offerIdx: number) {
  const o = g.offers[offerIdx];
  if (!o || o.squadId === null || g.phase !== 'build') return false;
  o.squadId = null;
  return true;
}
/** 受けた依頼で出ている部隊か（建築のあいだ、まだ出発していない分も含む） */
export const isOut = (g: Game, s: Soldier) => s.away > 0 || g.offers.some((o) => o.squadId === s.id);

/** 依頼を受けた部隊を送り出す（建築が終わるとき＝襲撃の前か、次の日へ進むとき） */
export function departAll(g: Game) {
  if (g.phase !== 'build') return;
  g.offers.forEach((o, i) => {
    if (o.squadId === null) return;
    const s = g.soldiers.find((x) => x.id === o.squadId);
    if (!s) return;
    const m = MISSIONS[o.kind];
    const great = rng(g.seed * 1000 + g.day * 7 + i + 1203).next() < GREAT_P;
    g.missions.push({ kind: o.kind, star: o.star, reward: o.reward, need: o.need, squadId: s.id, name: s.name, back: g.day + m.days, strength: strengthOf(s), great });
    s.away = g.day + m.days;
    s.awayWhy = 'mission';
  });
  g.offers = g.offers.map((o) => ({ ...o, squadId: o.squadId === null ? null : -1 }));
}

/** 帰ってきた任務の結果を出す */
function settleMissions(g: Game) {
  const done = g.missions.filter((m) => m.back <= g.day);
  g.missions = g.missions.filter((m) => m.back > g.day);
  for (const m of done) {
    const s = g.soldiers.find((x) => x.id === m.squadId);
    const p = predict(m.strength, m.need ?? STAR_NEED[m.star]);
    const money = Math.round(m.reward * p.rewardMult * (m.great ? GREAT_MULT : 1));
    g.money += money;
    g.fame += MISSIONS[m.kind].fame;
    const parts = [`${m.name}隊が${MISSIONS[m.kind].name}★${m.star}から帰った：${m.great ? '大成功！' : ''}${'$' + money}`];
    if (MISSIONS[m.kind].fame) parts.push(`名声＋${MISSIONS[m.kind].fame}`);
    if (m.kind === 'scout') {
      g.scoutedFor = g.raidDays.find((d) => d >= g.day) ?? 0;
      if (g.scoutedFor) parts.push(`${g.scoutedFor}日目の襲撃の予報が正確になった`);
    }
    if (s) {
      s.away = 0;
      s.awayWhy = null;
      const n = Math.min(p.hurtMembers, s.members);
      if (n) {
        s.members -= n;
        s.hurtMembers += n;
        s.hurtBack = g.day + HURT_DAYS;
        parts.push(`部下${n}人けが（${s.hurtBack}日目に戻る）`);
      }
      if (p.captainHurt) {
        s.away = g.day + HURT_DAYS;
        s.awayWhy = 'hurt';
        parts.push(`隊長もけが。小隊ごと${s.away}日目まで休み`);
      }
    }
    g.morning.push(parts.join(' ／ '));
  }
}

/** けがが治った部下・隊長を戻す */
function healAll(g: Game) {
  for (const s of g.soldiers) {
    if (s.hurtMembers > 0 && s.hurtBack <= g.day) {
      s.members = Math.min(s.maxMembers, s.members + s.hurtMembers);
      g.morning.push(`${s.name}隊の部下${s.hurtMembers}人のけがが治った`);
      s.hurtMembers = 0;
    }
    if (s.awayWhy === 'hurt' && s.away <= g.day) {
      s.away = 0;
      s.awayWhy = null;
      g.morning.push(`${s.name}隊の隊長のけがが治った`);
    }
  }
}

/* ───────── 借金 ───────── */

export const DEBT_STEP = 100;
export const DEBT_RATE = 0.01;
export const DEBT_OVER_DAYS = 3;
export const debtLimit = (g: Game) => 500 + 300 * (g.hqLv - 1);
export const canBorrow = (g: Game) => g.phase === 'build' && g.debt + DEBT_STEP <= debtLimit(g);
export function borrow(g: Game) {
  if (!canBorrow(g)) return false;
  g.debt += DEBT_STEP;
  g.money += DEBT_STEP;
  return true;
}
export const canRepay = (g: Game) => g.phase === 'build' && g.debt > 0 && g.money >= Math.min(DEBT_STEP, g.debt);
export function repay(g: Game) {
  if (!canRepay(g)) return false;
  const v = Math.min(DEBT_STEP, g.debt);
  g.debt -= v;
  g.money -= v;
  return true;
}

/** 前の版（version 6）のセーブを今の形にする */
export function migrate(g: Game): Game {
  const o = g as unknown as { version: number } & Partial<Game>;
  if ((o.version as number) === 6) {
    for (const s of g.soldiers) Object.assign(s, { away: 0, awayWhy: null, hurtMembers: 0, hurtBack: 0 });
    Object.assign(g, { version: 7, missions: [], benched: [], debt: 0, overDays: 0, scoutedFor: 0, morning: [], lostWhy: null });
    g.offers = makeOffers(g);
  }
  return g;
}

/* ───────── テストやバランス確認用 ───────── */

/** 本部を囲む四角（本部の端から r マス外側）のマス。要塞の中だけ */
export function ring(g: Game, r: number) {
  const out: { x: number; y: number }[] = [];
  const lo = HQ.x - r;
  const hi = HQ.x + HQ.size - 1 + r;
  for (let y = lo; y <= hi; y++)
    for (let x = lo; x <= hi; x++) if (inBase(g, x, y) && (x === lo || x === hi || y === lo || y === hi)) out.push({ x, y });
  return out;
}

const gradeScoreOf = (s: Soldier) => s.stats.shoot + s.stats.hp + s.stats.move + s.stats.calm;

/** ふつうのプレイヤーのつもりで建てる：塔、本部から3マス外を土のうで囲む、外にトゲ。上げられれば本部を上げる */
export function autoBuild(g: Game) {
  if (g.money > hqUpCost(g.hqLv) + 300) raiseHq(g);
  repairAll(g);
  const R = g.hqLv >= 3 ? 4 : 3;
  const towers = [
    { x: HQ.x - 2, y: HQ.y - 2 },
    { x: HQ.x + 3, y: HQ.y + 3 },
    { x: HQ.x + 3, y: HQ.y - 2 },
    { x: HQ.x - 2, y: HQ.y + 3 },
  ];
  // 持ち場：塔に弱い兵士、残りは本部の四隅
  const ss = g.soldiers.filter((s) => s.state !== 'dead').sort((a, b) => gradeScoreOf(a) - gradeScoreOf(b));
  // 2部隊は本部のそばで待ち、敵の来た方へ走る（Bad North 式）
  const corners = [{ x: HQ.x - 1, y: HQ.y - 1 }, { x: HQ.x + 2, y: HQ.y + 2 }, { x: HQ.x + 2, y: HQ.y - 1 }, { x: HQ.x - 1, y: HQ.y + 2 }];
  const cannonAt = [{ x: HQ.x - 2, y: HQ.y + 1 }, { x: HQ.x + 3, y: HQ.y }];
  const posts = [towers[0], towers[1], corners[0], corners[1], towers[2], towers[3], cannonAt[0], cannonAt[1], corners[2], corners[3]];
  ss.forEach((s, i) => setPost(g, s.id, posts[i % posts.length].x, posts[i % posts.length].y));
  place(g, towers[0].x, towers[0].y, 'tower');
  place(g, towers[1].x, towers[1].y, 'tower');
  for (const p of ring(g, R)) place(g, p.x, p.y, 'wall');
  // 大襲撃の前は弾を多めに買う
  while (g.ammo < (120 + g.day * 8) * (isBigRaid(g.day) ? 1.5 : 1) && buyAmmo(g));
  for (const t of towers.slice(2)) place(g, t.x, t.y, 'tower');
  if (g.hqLv >= CANNON_LV) for (const c of cannonAt) place(g, c.x, c.y, 'cannon');
  for (const p of ring(g, R + 1).filter((_, i) => i % 3 === 0)) place(g, p.x, p.y, 'spike');
  while (canHire(g) && g.money > HIRE_COST + 100) hire(g, 0);
  // 塔に乗れない部隊は見張り台へ（高い所から撃つ）
  for (const p of corners.slice(2)) if (g.money > 400 && g.soldiers.some((x) => x.state !== 'dead' && x.post.x === p.x && x.post.y === p.y)) place(g, p.x, p.y, 'perch');
  for (const p of ring(g, R)) upgrade(g, p.x, p.y);
  // 囲いを広げたときに古い囲いが残っていれば、しまって置き直す
  if (R === 4) for (const p of ring(g, 3)) if (at(g, p.x, p.y)?.kind === 'wall') stow(g, p.x, p.y);
  for (const p of ring(g, R)) place(g, p.x, p.y, 'wall');
}
