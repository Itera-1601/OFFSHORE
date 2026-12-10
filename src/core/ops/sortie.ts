import { rng, type Rng } from '../rng';
import { modMul } from '../mod';
import { WEEK_MS } from '../clock';
import { CHAR, FAME_PER_STAR, SORTIE_FEE, rarityOf, type SkillId } from '../characters';
import { trustTier, type Merc } from '../people';
import type { Mission } from '../missions';
import type { GameState, Resources } from '../types';
import { APT_BONUS, GUNS, aptOf, bandOf, battleStats, soldierOf, type GunId, type TraitId } from './gear';
import { FATIGUE_MUL, addFatigue, fatigueGain, fatigueOf, tierOf, type FatigueTier } from './fatigue';
import { ITEM, SIDEARM, addItem, armorOf, attachOf, magSpecOf, packOf, rewardItem, weaponOf, type MagSpec, type WeaponDef } from './equipment';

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
/** 隊員1人が運べる量。弾薬1＝1、救急キット1＝5 */
export const CARRY_PER_MEMBER = 25;
/** 重さ：弾倉は武器ごと（小銃5・機関銃のベルト15など）、拳銃の弾倉1、救急キット10 */
export const MEDKIT_WEIGHT = 10;
export const PISTOL_WEIGHT = 1;
export const carryCap = (members: number) => members * CARRY_PER_MEMBER;
/** 持ち物の重さ（ammo＝主武器の弾倉の本数、pistol＝拳銃の弾倉の本数） */
const specOf = (g: GunId | MagSpec): MagSpec => (typeof g === 'string' ? { type: g, mag: GUNS[g].mag, magWeight: GUNS[g].magWeight } : g);
export const loadWeight = (gun: GunId | MagSpec, ammo: number, medkits: number, pistol = 0) =>
  ammo * specOf(gun).magWeight + medkits * MEDKIT_WEIGHT + pistol * PISTOL_WEIGHT;
/** 持ち物に使う本部の弾薬（発） */
export const loadRounds = (gun: GunId | MagSpec, l: Load) => l.ammo * specOf(gun).mag + l.pistol * GUNS.hg.mag;
/** 遮蔽物の陰にいるときに受けるダメージ */
const COVER_TAKEN = 0.65;
export const AREA_NAME = ['上陸地点', '前線', '目標地点'];

const ALLY_SIGHT = 640;
const ENEMY_SIGHT = 640;
const ALLY_DMG = 1.4;
const ENEMY_DMG = 0.5;
/** 瀕死のときに撃たれると死ぬ確率 */
const FATAL_CHANCE = 0.4;
const HIDE_TAKEN = 0.55;
const HIDE_ROF = 0.35;
const MEDKIT_HEAL = 55;
/** 固有の技「突入」 */
export const BREACH_SEC = 15;
export const BREACH_ACC = 1.25;
export const OVERWATCH_ACC = 1.2;
export const MEDIC_MUL = 1.5;
export const RAMPAGE_STEP = 1.05;
export const RAMPAGE_MAX = 1.5;

/** 部隊の射撃方針：弾薬の減り方を戦闘中に調整する */
export type FireMode = 'save' | 'normal' | 'full';
export const FIRE_MODE: Record<FireMode, { name: string; rof: number; acc: number; desc: string }> = {
  save: { name: '節約', rof: 0.5, acc: 1.15, desc: '狙って撃つ。弾の減りが半分、敵が減るのは遅い' },
  normal: { name: '通常', rof: 1, acc: 1, desc: 'ふつうに撃つ' },
  full: { name: '全力', rof: 1.6, acc: 0.85, desc: '撃ちまくる。早く倒せるが弾の減りが1.6倍' },
};
export const FIRE_MODES = Object.keys(FIRE_MODE) as FireMode[];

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
  inCover: boolean;
  suppressedUntil: number;
  moving: boolean;
  /** 拳銃に持ち替えている */
  sidearm: boolean;
  /** 装備：武器の名前と性能の倍率、防具 */
  weaponId: string;
  weaponName: string;
  dmgMul: number;
  rofMul: number;
  armorTaken: number;
  /** 個人の持ち物 */
  capacity: number;
  ammo: number;
  pistol: number;
  medkits: number;
  ammoTaken: number;
  pistolTaken: number;
  /** 差し込んである弾倉に残っている発数（主武器・拳銃） */
  roundsMain: number;
  roundsPistol: number;
  medkitsTaken: number;
  dry: boolean;
  /** 出撃したときの疲れ */
  fatigue: FatigueTier;
  /** 主武器の弾倉1本の弾数（拡張マガジンで増える） */
  magSize: number;
  /** 得意な武器を持っている */
  apt: boolean;
  /** アタッチメントの効果 */
  attAcc: [number, number, number];
  stealth: number;
  reloadMul: number;
  seeCover: boolean;
  attachName: string;
  outWarned: boolean;
  shots: number;
  hits: number;
  dmgDealt: number;
  dmgTaken: number;
  carriedBy: number | null;
  lowWarned: boolean;
  kills: number;
  /** ★4・★5の固有の技 */
  skill?: SkillId;
  /** 猛攻で上がる前の連射 */
  baseRof?: number;
  /** 通常の任務で重傷になった（長く出られない） */
  severe?: boolean;
  // 敵
  kind: EnemyKind;
  area: number;
  awake: boolean;
  rusher: boolean;
  /** 増援で来た敵 */
  reinf?: boolean;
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
  | { kind: 'boom' }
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
  /** 次に増援が来る時刻 */
  nextReinf: number;
  reinfWaves: number;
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
  emptyWarned: boolean;
  kills: number;
  streak: { n: number; at: number };
  slowUntil: number;
  outcome: null | 'win' | 'lose' | 'retreat';
  areaAnnounced: number;
  fireMode: FireMode;
  /** 襲撃のときだけ付く */
  raid?: RaidState;
}

/** 襲撃の戦い（基地を守る）。持ち場から動かず、ウェーブごとに敵が海から上がってくる */
export interface RaidState {
  night: number;
  big: boolean;
  waves: number;
  /** 今のウェーブ（1から） */
  wave: number;
  /** battle＝戦っている、break＝ウェーブの合間 */
  phase: 'battle' | 'break';
  wavesCleared: number;
  /** 狙われた施設の名前とHP */
  targetName: string;
  baseHp: number;
  baseMax: number;
  /** 隊員ごとの持ち場の位置（ally の id → 位置） */
  spots: Record<number, { x: number; y: number; post: string }>;
  /** 瀕死（次に倒れたら戦死）の隊員（ally の id） */
  critical: number[];
  /** 合間に下げた隊員（ally の id）。重傷になる */
  pulled: number[];
  /** 倉庫に残っている弾（発）とキット。合間の補給・救護所で使う */
  stockAmmo: number;
  stockKits: number;
  /** 救護所で使ったキット */
  stationKits: number;
  /** 控え（隊員の id） */
  reserve: number[];
  trait: string;
  /** 鉄条網：上陸した敵の足の倍率 */
  slow: number;
  /** 地雷：敵がこの x より手前に来ると爆発する */
  mines: { uid: number; x: number; y: number; dmg: number; used: boolean }[];
  /** 兵器に付いている隊員（ally の id → 兵器の名前） */
  crew: Record<number, string>;
  /** これから上がってくる敵（時刻になったら出る） */
  queue: { at: number; e: Fighter }[];
}

/** 基地の線（ここまで来た敵は施設を壊す） */
export const RAID_BASE_X = 70;
/** 海との境 */
export const RAID_SHORE_X = 600;

export interface SquadChoice {
  mercId: number;
  load: Load;
}

// ───────── 作る ─────────

function blank(id: number, side: 'ally' | 'enemy', name: string, gun: GunId, x: number, y: number, hp: number, power: number, acc: number, speed: number): Fighter {
  return {
    id, side, name, gun, x, y, hp, maxHp: hp, power, acc, speed, cool: 0.5 + (id % 5) * 0.2, mag: GUNS[gun].mag, reloadUntil: 0,
    traits: [], trust: 50, state: 'fight', downUntil: 0, rescueOf: null, inCover: false, suppressedUntil: 0, moving: false, sidearm: false, weaponId: '', weaponName: '', dmgMul: 1, rofMul: 1, armorTaken: 1, capacity: 0, ammo: 0, pistol: 0, medkits: 0, ammoTaken: 0, pistolTaken: 0, roundsMain: 0, roundsPistol: 0, medkitsTaken: 0, dry: false, outWarned: false, fatigue: 'fresh', magSize: GUNS[gun].mag, apt: false, attAcc: [1, 1, 1], stealth: 1, reloadMul: 1, seeCover: false, attachName: '', shots: 0, hits: 0, dmgDealt: 0, dmgTaken: 0, carriedBy: null, lowWarned: false, kills: 0,
    kind: 'grunt', area: 0, awake: side === 'ally', rusher: false, alive: true,
  };
}

const LANES = [70, 125, 180, 235];
const GRUNT_NAMES = ['敵兵', '敵兵', '歩哨', '傭兵', '敵兵'];

export interface Load {
  ammo: number;
  pistol: number;
  medkits: number;
}

/** 持ち物の上限（本部の在庫と、それぞれのバックパックの容量） */
/** 出撃費（1人ぶん）。★の低い隊員ほど安い */
export const feeOf = (m: Merc) => (m.charId && CHAR[m.charId] ? SORTIE_FEE[rarityOf(m.charId)] : 0);
/** 部隊の出撃費 */
export const sortieFee = (s: GameState, picks: { mercId: number }[]) =>
  picks.reduce((a, p) => {
    const m = s.mercs.find((x) => x.id === p.mercId);
    return a + (m ? feeOf(m) : 0);
  }, 0);

export function loadBlocker(s: GameState, picks: SquadChoice[]): string | null {
  if (sortieFee(s, picks) > s.resources.funds) return '資金が足りない（出撃費）';
  let rounds = 0;
  for (const p of picks) {
    const m = s.mercs.find((x) => x.id === p.mercId);
    if (m) rounds += loadRounds(magSpecOf(m), p.load);
  }
  const kits = picks.reduce((a, p) => a + p.load.medkits, 0);
  if (rounds > Math.floor(s.resources.ammo)) return '本部の弾薬が足りない';
  if (kits > Math.floor(s.resources.medkit ?? 0)) return '本部の救急キットが足りない';
  for (const p of picks) {
    const m = s.mercs.find((x) => x.id === p.mercId);
    if (m && loadWeight(magSpecOf(m), p.load.ammo, p.load.medkits, p.load.pistol) > packOf(m).capacity) return `${m.name}の荷物が多すぎる`;
  }
  if (picks.length && rounds <= 0) return '弾倉を持っていこう';
  return null;
}

/** はじめに入れておく持ち物（キット1・拳銃の弾倉3・残りを主武器の弾倉に） */
export function defaultLoad(capacity: number, g: GunId | MagSpec, roundStock: number, kitStock: number): Load {
  const sp = specOf(g);
  const medkits = Math.min(1, kitStock);
  const pistol = sp.type === 'hg' ? 0 : Math.min(3, Math.floor(Math.max(0, roundStock) / GUNS.hg.mag));
  const left = roundStock - pistol * GUNS.hg.mag;
  const ammo = Math.max(0, Math.min(Math.floor(left / sp.mag), Math.floor((capacity - medkits * MEDKIT_WEIGHT - pistol * PISTOL_WEIGHT) / sp.magWeight)));
  return { ammo, pistol, medkits };
}

/** 部隊全体の持ち物 */
/** 主武器の残り（発）：予備の弾倉＋差し込んである分 */
export const roundsLeft = (f: Fighter) => (f.gun === 'hg' ? 0 : f.ammo * f.magSize + f.roundsMain);
export const pistolRoundsLeft = (f: Fighter) => f.pistol * GUNS.hg.mag + f.roundsPistol + (f.gun === 'hg' ? f.ammo * f.magSize + f.roundsMain : 0);
export const squadAmmo = (so: Sortie) => so.allies.reduce((a, f) => a + (f.state === 'dead' ? 0 : roundsLeft(f)), 0);
export const squadPistol = (so: Sortie) => so.allies.reduce((a, f) => a + (f.state === 'dead' ? 0 : pistolRoundsLeft(f)), 0);
export const squadKits = (so: Sortie) => so.allies.reduce((a, f) => a + (f.state === 'dead' ? 0 : f.medkits), 0);
/** 持ち出した量（発・個） */
export const squadTaken = (so: Sortie) => so.allies.reduce((a, f) => ({
  ammo: a.ammo + (f.gun === 'hg' ? 0 : f.ammoTaken * f.magSize),
  pistol: a.pistol + f.pistolTaken * GUNS.hg.mag + (f.gun === 'hg' ? f.ammoTaken * f.magSize : 0),
  medkits: a.medkits + f.medkitsTaken,
}), { ammo: 0, pistol: 0, medkits: 0 });

/** 今持っている武器（拳銃に持ち替えていれば拳銃） */
export const gunOf = (f: Fighter): GunId => (f.sidearm ? 'hg' : f.gun);
/** その武器が使う弾（拳銃は拳銃弾、ほかは主武器の弾） */

export function createSortie(s: GameState, m: Mission, picks: SquadChoice[], now = Date.now(), maxSquad = MAX_SQUAD): Sortie {
  const r = rng(m.seed ^ 0x51de);
  let ammoLeft = Math.floor(s.resources.ammo);
  let kitsLeft = Math.floor(s.resources.medkit ?? 0);
  const allies: Fighter[] = picks.slice(0, maxSquad).map((p, i) => {
    const merc = s.mercs.find((x) => x.id === p.mercId)!;
    const st = soldierOf(merc);
    const w = weaponOf(merc);
    const ar = armorOf(merc);
    const pk = packOf(merc);
    const bs = battleStats(st.power, st.traits, w.type);
    const at = attachOf(merc);
    const sp = magSpecOf(merc);
    const apt = aptOf(merc) === w.type;
    const fatigue = tierOf(fatigueOf(s, merc, now));
    const fm = FATIGUE_MUL[fatigue];
    const f = blank(i + 1, 'ally', merc.name, w.type, 140 - (i % 2) * 30, LANES[i % LANES.length], bs.hp, st.power, bs.acc * w.acc * (apt ? APT_BONUS.acc : 1) * fm.acc, bs.speed * ar.speed * pk.speed * (at?.speed ?? 1) * fm.speed);
    const ammo = Math.min(p.load.ammo, Math.floor(ammoLeft / sp.mag));
    ammoLeft -= ammo * sp.mag;
    const pistol = Math.min(p.load.pistol, Math.floor(ammoLeft / GUNS.hg.mag));
    ammoLeft -= pistol * GUNS.hg.mag;
    const medkits = Math.min(p.load.medkits, kitsLeft);
    kitsLeft -= medkits;
    Object.assign(f, {
      mercId: merc.id, traits: st.traits, trust: merc.trust, weaponId: w.id, weaponName: w.name,
      skill: merc.charId ? CHAR[merc.charId]?.skill : undefined,
      fatigue,
      dmgMul: w.dmg * (apt ? APT_BONUS.dmg : 1) * (at?.dmg ?? 1) * fm.dmg, rofMul: w.rof * (at?.rof ?? 1),
      magSize: sp.mag, apt, attAcc: at?.acc ?? [1, 1, 1], stealth: at?.stealth ?? 1, reloadMul: (apt ? APT_BONUS.reload : 1) * (at?.reload ?? 1),
      seeCover: !!at?.seeCover, attachName: at?.name ?? '',
      armorTaken: ar.taken, capacity: pk.capacity, ammo, pistol, medkits, ammoTaken: ammo, pistolTaken: pistol, medkitsTaken: medkits,
    });
    // 改造した武器の追加の能力
    const mm = modMul(merc);
    f.dmgMul *= mm.dmg;
    f.acc *= mm.acc;
    f.rofMul *= mm.rof;
    f.reloadMul *= mm.reload;
    f.speed *= mm.speed;
    f.attAcc = [f.attAcc[0], f.attAcc[1], f.attAcc[2] * mm.far];
    f.armorTaken *= mm.taken;
    // 1本ずつ差し込んでおく
    if (f.ammo > 0) {
      f.ammo -= 1;
      f.roundsMain = sp.mag;
    }
    if (f.pistol > 0 && w.type !== 'hg') {
      f.pistol -= 1;
      f.roundsPistol = GUNS.hg.mag;
    }
    f.mag = f.roundsMain;
    return f;
  });
  for (const a of allies) a.baseRof = a.rofMul;
  // 「指揮」の特性を持つ隊員がいれば、全員の命中が上がる
  if (allies.some((a) => a.traits.includes('leader'))) allies.forEach((a) => { a.acc *= 1.1; });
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
    // 雑兵の多くは距離を詰めてくる（近距離の武器が活きる）。手強い敵は奥から撃つ
    const rusher = kind === 'grunt' && r.next() < 0.7;
    Object.assign(e, { kind, area, rusher, speed: rusher ? 65 : 40 });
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
      for (let k = 0; k < n; k++) {
        // 半分ほどは遮蔽物の陰に立つ
        const near = props.filter((p) => Math.abs(p.x - gx) < 160);
        if (near.length && r.next() < 0.5) {
          const p = r.pick(near);
          addEnemy('grunt', a, p.x + p.w / 2 + 12 + r.range(0, 10), p.y + r.range(-6, 6));
          enemies[enemies.length - 1].inCover = true;
        } else addEnemy('grunt', a, gx + r.range(0, 90), r.pick(LANES) + r.range(-18, 18));
      }
    }
    const elites = a === 0 ? (stars >= 3 ? 1 : 0) : Math.min(3, 1 + Math.floor(stars / 2));
    for (let k = 0; k < elites; k++) addEnemy('elite', a, x0 + r.range(820, 1040), r.pick(LANES));
    if (a === AREAS - 1) addEnemy('boss', a, x0 + 1020, 150);
  }
  const so: Sortie = {
    missionId: m.id, title: m.title, place: placeOf(m), objective: objectiveOf(m), stars, seed: m.seed, r, t: 0, nextReinf: REINF_START, reinfWaves: 0,
    squadX: 140, area: 0, allies, enemies, props, fx: [], fxSeq: 0, pops: [], popSeq: 0, lines: [], lineSeq: 0, events: [],
    emptyWarned: false, kills: 0, streak: { n: 0, at: -9 }, slowUntil: 0, outcome: null, areaAnnounced: -1, fireMode: 'normal',
  };
  for (const a of allies) {
    if (a.fatigue === 'exhausted') say(so, a.id, '（体が重い……限界が近い）', true);
    else if (a.fatigue === 'tired') say(so, a.id, '（疲れが抜けていない）');
  }
  return so;
}

/** 敵を1人作る（襲撃のウェーブで使う） */
export function makeEnemy(id: number, kind: EnemyKind, stars: number, x: number, y: number, r: Rng, gunPick?: GunId): Fighter {
  const gruntGuns: GunId[] = stars >= 3 ? ['ar', 'ar', 'smg', 'sg', 'smg'] : ['ar', 'smg', 'hg', 'hg', 'sg'];
  const gun: GunId = gunPick ?? (kind === 'boss' ? 'mg' : kind === 'elite' ? r.pick(['mg', 'sr'] as GunId[]) : r.pick(gruntGuns));
  const power = kind === 'boss' ? 45 + stars * 8 : kind === 'elite' ? 38 + stars * 7 : 24 + stars * 5;
  const hp = kind === 'boss' ? 260 + stars * 70 : kind === 'elite' ? 80 + stars * 18 : 22 + stars * 5;
  const name = kind === 'boss' ? '敵の指揮官' : kind === 'elite' ? (gun === 'mg' ? '機関銃手' : '狙撃手') : r.pick(GRUNT_NAMES);
  const e = blank(id, 'enemy', name, gun, x, y, hp, power, 0.45 + power / 100, 40);
  const rusher = kind === 'grunt' && r.next() < 0.7;
  Object.assign(e, { kind, rusher, speed: rusher ? 65 : 40, awake: true });
  return e;
}

// ───────── 敵の増援（長引くほど増える） ─────────

export const REINF_START = 130;
export const REINF_EVERY = 30;

function spawnReinforcements(so: Sortie) {
  const r = so.r;
  const guns: GunId[] = so.stars >= 3 ? ['ar', 'ar', 'smg', 'sg', 'smg'] : ['ar', 'smg', 'hg', 'sg'];
  const n = Math.min(7, 2 + Math.floor(so.reinfWaves / 2) + Math.floor(so.stars / 3));
  const power = 24 + so.stars * 5;
  let id = Math.max(...so.enemies.map((e) => e.id));
  const x = Math.min(WORLD_W - 20, so.squadX + 660);
  for (let k = 0; k < n; k++) {
    const gun = r.pick(guns);
    const e = blank(++id, 'enemy', r.pick(GRUNT_NAMES), gun, x + r.range(0, 120), r.pick(LANES) + r.range(-18, 18), 22 + so.stars * 5, power, 0.45 + power / 100, 65);
    Object.assign(e, { kind: 'grunt', area: so.area, rusher: true, awake: true, reinf: true });
    so.enemies.push(e);
  }
  so.reinfWaves += 1;
  const lead = so.allies.find(canShoot);
  if (lead) say(so, lead.id, so.reinfWaves === 1 ? '敵の増援だ！長引くとまずいぞ' : `増援がまた来た（${n}人）`, true);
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
  const band = bandOf(dist(a, b));
  const ag = gunOf(a);
  const main = a.side === 'ally' && !a.sidearm;
  let p = GUNS[ag].range[band] * a.acc * (a.side === 'ally' ? FIRE_MODE[so.fireMode].acc : 1) * (main ? a.attAcc[band] : 1);
  if (a.sidearm && a.apt) p /= APT_BONUS.acc;
  if (band === 2 && a.traits.includes('eagle')) p *= 1.25;
  if (b.traits.includes('stealthy')) p *= 0.8;
  p *= b.stealth;
  if (b.side === 'ally' && b.state === 'hide') p *= 0.6;
  if (b.inCover && !ignoresCover(a)) p *= 0.8;
  if (b.moving) p *= ag === 'sr' ? 0.35 : 0.6;
  if (b.side === 'ally' && (b.state === 'rescuing' || b.state === 'carrying')) p *= 1.2;
  if (b.state === 'down') p *= 0.8;
  // 突入：戦いが始まってから15秒、部隊全員の命中が上がる
  if (a.side === 'ally' && so.t < BREACH_SEC && so.allies.some((x) => x.skill === 'breach' && x.state !== 'dead')) p *= BREACH_ACC;
  // 狙撃支援：部隊全員の、遠くの敵への命中が上がる
  if (a.side === 'ally' && band === 2 && so.allies.some((x) => x.skill === 'overwatch' && x.state !== 'dead')) p *= OVERWATCH_ACC;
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
  if (a.medkits <= 0) return 'キットがない';
  if (a.state === 'down') return '瀕死の隊員は救出が必要';
  if (a.state !== 'fight' && a.state !== 'hide' && a.state !== 'rescuing' && a.state !== 'carrying') return STATE_NAME[a.state];
  if (a.hp >= a.maxHp) return 'けがをしていない';
  return null;
}

export function heal(so: Sortie, id: number): boolean {
  if (healBlocker(so, id)) return false;
  const a = so.allies.find((x) => x.id === id)!;
  a.medkits -= 1;
  // 衛生：部隊に衛生兵がいれば回復量が1.5倍
  const amount = Math.round(MEDKIT_HEAL * (so.allies.some((x) => x.skill === 'medic' && x.state !== 'dead') ? MEDIC_MUL : 1));
  a.hp = Math.min(a.maxHp, a.hp + amount);
  a.lowWarned = a.hp < a.maxHp * 0.35;
  pop(so, a.x, a.y - 20, `+${amount}`);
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
  if (so.raid) return '合間に下げる';
  if (d.state !== 'down') return '瀕死ではない';
  if (so.allies.some((x) => x.rescueOf === downedId)) return 'もう向かっている';
  if (!rescuerFor(so, downedId)) return '助けに行ける仲間がいない';
  return null;
}

export function rescue(so: Sortie, downedId: number): boolean {
  if (so.raid) return false;
  if (rescueBlocker(so, downedId)) return false;
  const h = rescuerFor(so, downedId)!;
  h.state = 'rescuing';
  h.rescueOf = downedId;
  say(so, h.id, `${so.allies.find((x) => x.id === downedId)!.name}、今行く！`);
  return true;
}

export function switchBlocker(so: Sortie, id: number): string | null {
  const a = so.allies.find((x) => x.id === id);
  if (!a || so.outcome) return '選べない';
  if (a.state !== 'fight' && a.state !== 'hide') return STATE_NAME[a.state];
  if (a.gun === 'hg') return '拳銃しか持っていない';
  if (!a.sidearm && a.pistol <= 0 && a.roundsPistol <= 0) return '拳銃の弾倉がない';
  if (a.sidearm && a.ammo <= 0 && a.roundsMain <= 0) return '主武器の弾倉がない';
  return null;
}

/** 主武器と拳銃を持ち替える（拳銃は弱いが、弾が軽く減りも少ない） */
export function switchWeapon(so: Sortie, id: number): boolean {
  if (switchBlocker(so, id)) return false;
  const a = so.allies.find((x) => x.id === id)!;
  a.sidearm = !a.sidearm;
  a.reloadUntil = so.t + 0.8;
  a.outWarned = false;
  return true;
}

export function setFireMode(so: Sortie, mode: FireMode) {
  if (so.outcome) return;
  so.fireMode = mode;
}

/** 任務をあきらめて全員で撤退する（瀕死の隊員も連れて帰る） */
export function retreat(so: Sortie) {
  if (so.outcome) return;
  so.outcome = 'retreat';
}

// ───────── 1コマ進める ─────────

/** 遮蔽物の陰の敵にも効く（狙撃銃・擲弾・サーマルスコープ） */
const ignoresCover = (u: Fighter) => {
  const g = gunOf(u);
  return g === 'sr' || g === 'gl' || (u.seeCover && !u.sidearm);
};

function hurtEnemy(so: Sortie, u: Fighter, target: Fighter, dmg: number) {
  const r = so.r;
  so.events.push({ kind: 'hit' });
  // 一撃：精鋭と指揮官に与えるダメージが2倍
  const skillMul = u.skill === 'oneshot' && target.kind !== 'grunt' ? 2 : 1;
  const d = Math.min(target.hp, dmg * skillMul * r.range(0.85, 1.15) * (target.inCover && !ignoresCover(u) ? COVER_TAKEN : 1));
  target.hp -= d;
  u.hits += 1;
  u.dmgDealt += d;
  if (target.hp > 0.01) return;
  target.hp = 0;
  target.alive = false;
  u.kills += 1;
  so.kills += 1;
  // 猛攻：倒すたびに連射が上がる（最大1.5倍まで）
  if (u.skill === 'rampage') u.rofMul = Math.min(u.rofMul * RAMPAGE_STEP, (u.baseRof ?? u.rofMul) * RAMPAGE_MAX);
  so.streak = so.t - so.streak.at < 2.5 ? { n: so.streak.n + 1, at: so.t } : { n: 1, at: so.t };
  const tag = target.kind === 'boss' ? '指揮官 撃破！' : target.kind === 'elite' ? `${target.name} 撃破` : so.streak.n >= 3 ? `${so.streak.n}連続撃破！` : '撃破';
  pop(so, target.x, target.y - 18, `${tag}（${u.name}）`);
  so.events.push({ kind: 'down' });
  if (target.kind === 'boss') say(so, u.id, '指揮官を仕留めた！');
  else if (so.streak.n === 4) say(so, u.id, 'まとめて片付けた！');
}

/** 今の武器の弾倉に弾が残っているか */
const loaded = (u: Fighter) => (u.sidearm ? u.roundsPistol : u.roundsMain) > 0;
/** 今の武器の予備の弾倉の本数 */
const spareMags = (u: Fighter) => (u.sidearm ? u.pistol : u.ammo);
function useSpare(u: Fighter) {
  if (u.sidearm) {
    u.pistol -= 1;
    u.roundsPistol = GUNS.hg.mag;
  } else {
    u.ammo -= 1;
    u.roundsMain = u.magSize;
  }
}

function fire(so: Sortie, u: Fighter) {
  const r = so.r;
  const gid = gunOf(u);
  const gun = GUNS[gid];
  if (u.reloadUntil > so.t) return;
  if (u.side === 'enemy' && u.mag <= 0) {
    u.mag = gun.mag;
    u.reloadUntil = so.t + gun.reload;
    return;
  }
  // 味方：差し込んだ弾倉が空なら、予備の弾倉でリロード。予備もなければ拳銃へ持ち替え
  if (u.side === 'ally' && !loaded(u)) {
    if (spareMags(u) > 0) {
      useSpare(u);
      u.reloadUntil = so.t + gun.reload * (u.traits.includes('quick') ? 0.6 : 1) * (u.sidearm ? 1 : u.reloadMul);
      so.events.push({ kind: 'reload' });
      return;
    }
    if (!u.sidearm && u.gun !== 'hg' && (u.pistol > 0 || u.roundsPistol > 0)) {
      u.sidearm = true;
      u.reloadUntil = so.t + 0.8;
      if (!u.outWarned) say(so, u.id, '弾倉が尽きた！ 拳銃に持ち替える');
      u.outWarned = true;
      return;
    }
    if (u.sidearm && u.gun !== 'hg' && (u.ammo > 0 || u.roundsMain > 0)) {
      u.sidearm = false;
      u.reloadUntil = so.t + 0.8;
      return;
    }
    u.cool = 1;
    if (!u.dry) {
      u.dry = true;
      say(so, u.id, 'もう撃つ弾がない！', true);
    }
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
  let rof = gun.rof * (u.suppressedUntil > so.t ? 0.6 : 1);
  // 戦闘力が高いほど一発が重い
  let dmg = gun.dmg * (u.side === 'ally' ? ALLY_DMG : ENEMY_DMG) * (0.6 + u.power / 100);
  if (u.side === 'ally') {
    rof *= FIRE_MODE[so.fireMode].rof;
    if (u.state === 'hide') rof *= HIDE_ROF;
    if (!u.sidearm) {
      rof *= u.rofMul;
      dmg *= u.dmgMul;
    }
  }
  u.cool = (1 / rof) * r.range(0.85, 1.15);
  if (u.side === 'ally') {
    if (u.sidearm || u.gun === 'hg') u.sidearm ? (u.roundsPistol -= 1) : (u.roundsMain -= 1);
    else u.roundsMain -= 1;
  } else u.mag -= 1;
  u.shots += 1;
  // 機関銃は当たらなくても相手を押さえ込む（制圧）
  if (gid === 'mg') target.suppressedUntil = so.t + 1.2;
  const hit = r.next() < hitChance(so, u, target);
  so.fxSeq += 1;
  so.fx.push({
    id: so.fxSeq, t: so.t, gun: gid, x1: u.x, y1: u.y,
    x2: target.x + (hit ? 0 : r.range(-20, 20)), y2: target.y + (hit ? 0 : r.range(-20, 20)), hit, side: u.side,
  });
  so.events.push({ kind: 'shot', gun: gid, side: u.side });
  if (target.side === 'enemy') {
    // 精密射撃銃はときどき急所に当たる
    if (hit && gid === 'dmr' && r.next() < 0.2) {
      dmg *= 2;
      pop(so, target.x, target.y - 30, '急所！');
    }
    if (hit) hurtEnemy(so, u, target, dmg);
    // 擲弾は着弾点の周りをまとめて吹き飛ばす（外れても近くに落ちる）
    if (gid === 'gl') {
      so.events.push({ kind: 'boom' });
      for (const e of so.enemies) {
        if (e === target || !e.alive || dist(e, target) > 85) continue;
        if (r.next() < 0.7) hurtEnemy(so, u, e, dmg * 0.6);
      }
      if (!hit && target.alive && r.next() < 0.5) hurtEnemy(so, u, target, dmg * 0.5);
    }
    // 散弾は周りの敵にも当たる
    if (gid === 'sg') {
      for (const e of so.enemies) {
        if (e === target || !e.alive || dist(e, target) > 60) continue;
        if (r.next() < hitChance(so, u, e) * 0.8) hurtEnemy(so, u, e, dmg * 0.5);
      }
    }
    return;
  }
  if (!hit) return;
  so.events.push({ kind: 'hit' });
  // 味方が撃たれた
  if (target.state === 'down') {
    // 襲撃では、倒れた隊員は持ち場の陰で伏せている（とどめは刺されない）
    if (so.raid) return;
    // 通常の任務：倒れたところをさらに撃たれると重傷（死にはしない）
    if (r.next() < FATAL_CHANCE) {
      target.state = 'out';
      target.severe = true;
      target.hp = 0;
      so.events.push({ kind: 'down' });
      say(so, target.id, `（${target.name}が撃たれた……重傷だ）`, true);
      so.slowUntil = so.t + 2;
    }
    return;
  }
  // 散弾・SMGの前衛は防弾ベストで被弾を減らす
  // 鉄壁：受けるダメージが3割減る
  const vest = target.armorTaken * (target.skill === 'bulwark' ? 0.7 : 1);
  const taken = dmg * r.range(0.85, 1.15) * vest * (target.state === 'hide' ? HIDE_TAKEN : 1) * (target.inCover && gid !== 'sr' ? COVER_TAKEN : 1);
  target.hp -= taken;
  target.dmgTaken += taken;
  if (target.hp <= 0) {
    // 運んでいた仲間も地面に落ちる
    if (target.rescueOf) {
      const carried = so.allies.find((x) => x.id === target!.rescueOf);
      if (carried) carried.carriedBy = null;
    }
    target.hp = 0;
    target.rescueOf = null;
    so.events.push({ kind: 'down' });
    so.slowUntil = so.t + 2.5;
    if (so.raid) {
      // 襲撃：瀕死のまま出た隊員がまた倒れると戦死。そうでなければウェーブの終わりまで伏せている
      if (so.raid.critical.includes(target.id)) {
        target.state = 'dead';
        say(so, target.id, `（${target.name}の応答が途絶えた……）`, true);
      } else {
        target.state = 'down';
        target.downUntil = Infinity;
        say(so, target.id, 'やられた……！ 合間に下げてくれ', true);
      }
      return;
    }
    target.state = 'down';
    target.downUntil = so.t + DOWN_SEC;
    say(so, target.id, `やられた……！ 救出を！（${DOWN_SEC}秒）`, true);
  } else if (!target.lowWarned && target.hp < target.maxHp * 0.35) {
    target.lowWarned = true;
    say(so, target.id, 'もう持たない！', true);
    so.slowUntil = so.t + 1.5;
  }
}

const blocks = (p: Prop, x: number, y: number, pad = 12) => Math.abs(p.x - x) < p.w / 2 + pad && Math.abs(p.y - y) < p.h / 2 + pad;

/** その場所が遮蔽物と重なるなら、上下にずらした場所 */
function avoidProps(so: Sortie, x: number, y: number) {
  for (const p of so.props) {
    if (!blocks(p, x, y, 14)) continue;
    const up = p.y - p.h / 2 - 16, down = p.y + p.h / 2 + 16;
    const pick = Math.abs(up - y) < Math.abs(down - y) ? up : down;
    return Math.max(50, Math.min(WORLD_H - 25, up < 50 ? down : down > WORLD_H - 25 ? up : pick));
  }
  return y;
}

/** 隊員が隠れられる、近くの遮蔽物（前寄り・自分のレーンに近いもの） */
function coverFor(so: Sortie, a: Fighter, hx: number, laneY: number, taken: Set<Prop>): Prop | null {
  let best: Prop | null = null;
  let bd = 1e9;
  for (const p of so.props) {
    if (taken.has(p)) continue;
    const dx = p.x - hx;
    if (dx < -140 || dx > 110) continue;
    const d = Math.abs(p.y - laneY) * 1.5 + Math.abs(dx);
    if (Math.abs(p.y - laneY) < 70 && d < bd) {
      bd = d;
      best = p;
    }
  }
  void a;
  return best;
}

/** 目的地へ進む。途中の遮蔽物は上下に回り込む */
function moveToward(f: Fighter, x: number, y: number, speed: number, dt: number, so?: Sortie) {
  const dx = x - f.x, dy = y - f.y;
  const d = Math.hypot(dx, dy);
  if (d <= speed * dt) {
    f.x = x;
    f.y = y;
    return true;
  }
  let nx = f.x + (dx / d) * speed * dt;
  let ny = f.y + (dy / d) * speed * dt;
  if (so) {
    const p = so.props.find((q) => blocks(q, nx, ny, 10));
    if (p) {
      // ぶつかる遮蔽物の上か下、近い方へよける
      const dir = f.y <= p.y ? -1 : 1;
      nx = f.x + Math.sign(dx) * speed * dt * 0.3;
      ny = f.y + dir * speed * dt;
    }
  }
  f.x = nx;
  f.y = Math.max(40, Math.min(WORLD_H - 20, ny));
  return false;
}

export function step(so: Sortie, dt = DT) {
  if (so.outcome) return;
  if (so.raid) {
    raidStep(so, so.raid, dt);
    return;
  }
  so.t += dt;
  so.fx = so.fx.filter((f) => so.t - f.t < 0.7);
  so.pops = so.pops.filter((p) => so.t - p.t < 1.2);

  // 長引くと敵の増援が来る（ボスが倒れたら来ない）
  if (so.t >= so.nextReinf) {
    so.nextReinf += Math.max(12, REINF_EVERY - so.reinfWaves * 1.5);
    if (so.enemies.some((e) => e.kind === 'boss' && e.alive)) spawnReinforcements(so);
  }

  // 敵が目を覚ます（部隊が近づいたら）
  for (const e of so.enemies) if (!e.awake && e.x - so.squadX < 700) e.awake = true;
  const engaged = so.enemies.some((e) => e.alive && e.awake && e.x - so.squadX < ALLY_SIGHT - 40);

  // 部隊の前進：敵がいなければ進む
  const movers = so.allies.filter((a) => a.state === 'fight' || a.state === 'hide');
  if (!engaged && movers.length) {
    const speed = Math.min(...movers.map((a) => a.speed)) * 1.2;
    so.squadX = Math.min(WORLD_W - 80, so.squadX + speed * dt);
  }
  const taken = new Set<Prop>();
  so.allies.forEach((a, i) => {
    if (a.state !== 'fight' && a.state !== 'hide') {
      a.inCover = false;
      return;
    }
    let hx = so.squadX - (i % 2) * 30;
    if (engaged) {
      // 武器ごとに取りたい距離まで出る／下がる（散弾・SMGは前へ、狙撃・機関銃は後ろ）
      const front = Math.min(...so.enemies.filter((e) => e.alive && e.awake).map((e) => e.x));
      hx = Math.max(so.squadX - 140, Math.min(so.squadX + 260, front - GUNS[gunOf(a)].pref));
    }
    let tx = hx;
    let ty = avoidProps(so, hx, LANES[i]);
    // 撃ち合いになったら、近くの遮蔽物の陰に入る
    const c = engaged ? coverFor(so, a, hx, LANES[i], taken) : null;
    if (c) {
      taken.add(c);
      tx = c.x - c.w / 2 - 12;
      ty = c.y;
    }
    const arrived = moveToward(a, tx, ty, a.speed * 1.5, dt, so);
    a.inCover = !!c && arrived;
    a.moving = !arrived && engaged;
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
      if (moveToward(h, d.x - 12, d.y, h.speed * 1.6, dt, so)) {
        h.state = 'carrying';
        d.carriedBy = h.id;
      }
    } else if (h.state === 'carrying' && h.rescueOf) {
      const d = so.allies.find((x) => x.id === h.rescueOf)!;
      const backX = Math.max(20, so.squadX - 260);
      const arrived = moveToward(h, backX, h.y, h.speed * 0.8, dt, so);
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
      // 通常の任務では死なない。間に合わなかった隊員は重傷で動けなくなる（死ぬのは襲撃のときだけ）
      a.state = 'out';
      a.severe = true;
      so.events.push({ kind: 'down' });
      say(so, a.id, `（${a.name}が動けない……重傷だ）`, true);
    }
  }

  // 突撃してくる雑兵
  for (const e of so.enemies) {
    if (!e.alive || !e.awake || !e.rusher) continue;
    const nearest = Math.max(...so.allies.filter(isFighting).map((a) => a.x), so.squadX);
    const stop = 90 + (e.id % 5) * 20;
    if (e.x - nearest > stop) {
      e.inCover = false;
      e.moving = true;
      moveToward(e, e.x - 40, e.y, e.speed, dt, so);
    } else e.moving = false;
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

// ───────── 襲撃の戦い ─────────

function raidStep(so: Sortie, rd: RaidState, dt: number) {
  if (rd.phase !== 'battle') return;
  so.t += dt;
  // 敵は群れごとに、少しずつ海から上がってくる
  while (rd.queue.length && rd.queue[0].at <= so.t) so.enemies.push(rd.queue.shift()!.e);
  so.fx = so.fx.filter((f) => so.t - f.t < 0.7);
  so.pops = so.pops.filter((p) => so.t - p.t < 1.2);
  // 味方は持ち場へ（土嚢の陰）
  for (const a of so.allies) {
    if (a.state !== 'fight' && a.state !== 'hide') {
      a.inCover = false;
      continue;
    }
    const spot = rd.spots[a.id];
    if (!spot) continue;
    const arrived = moveToward(a, spot.x, spot.y, a.speed * 1.5, dt);
    a.inCover = arrived;
    a.moving = !arrived;
  }
  // 敵：突撃する雑兵は味方の手前まで、突破役は基地まで進む
  const fighting = so.allies.filter(isFighting);
  const nearest = fighting.length ? Math.max(...fighting.map((a) => a.x)) : RAID_BASE_X;
  for (const e of so.enemies) {
    if (!e.alive) continue;
    if (e.reinf) {
      // 突破役（reinf を流用）：基地へまっすぐ
      if (e.x > RAID_BASE_X + 20) {
        e.moving = true;
        moveToward(e, RAID_BASE_X + 10, e.y, e.speed, dt);
      } else {
        e.moving = false;
        rd.baseHp = Math.max(0, rd.baseHp - (e.kind === 'grunt' ? 5 : 10) * dt);
      }
      continue;
    }
    if (!e.rusher) {
      // 撃ち合う敵は岸まで上がって撃つ
      if (e.x > RAID_SHORE_X + 40) moveToward(e, RAID_SHORE_X + 30, e.y, e.speed, dt);
      continue;
    }
    const stop = 90 + (e.id % 5) * 20;
    if (e.x - nearest > stop) {
      e.moving = true;
      moveToward(e, e.x - 40, e.y, e.speed * (e.x < RAID_SHORE_X ? rd.slow : 1), dt);
    } else e.moving = false;
  }
  // 地雷：持ち場の手前まで来た敵の足元で爆発し、周りの敵も巻き込む
  for (const mn of rd.mines) {
    if (mn.used) continue;
    const hit = so.enemies.find((e) => e.alive && e.x <= mn.x && Math.abs(e.y - mn.y) < 70);
    if (!hit) continue;
    mn.used = true;
    so.events.push({ kind: 'boom' });
    pop(so, hit.x, hit.y - 24, '地雷！');
    for (const e of so.enemies) {
      if (!e.alive || Math.hypot(e.x - hit.x, e.y - hit.y) > 70) continue;
      e.hp -= mn.dmg;
      if (e.hp <= 0) {
        e.hp = 0;
        e.alive = false;
        so.kills += 1;
      }
    }
  }
  for (const u of [...so.allies, ...so.enemies]) {
    if (!canShoot(u)) continue;
    u.cool -= dt;
    if (u.cool <= 0) fire(so, u);
  }
  if (rd.baseHp <= 0) {
    so.outcome = 'lose';
    return;
  }
  if (!so.allies.some(isFighting)) {
    so.outcome = 'lose';
    return;
  }
  if (rd.queue.length === 0 && so.enemies.every((e) => !e.alive)) {
    rd.wavesCleared = rd.wave;
    // 倒れていた隊員は瀕死になる（下げずに次へ出して、また倒れると戦死）
    for (const a of so.allies) {
      if (a.state === 'down') {
        a.state = 'fight';
        a.hp = Math.max(1, Math.round(a.maxHp * 0.1));
        a.downUntil = 0;
        if (!rd.critical.includes(a.id)) rd.critical.push(a.id);
      }
    }
    if (rd.wave >= rd.waves) so.outcome = 'win';
    else rd.phase = 'break';
  }
}

export function runSortie(so: Sortie, maxSec = 900, onTick?: (so: Sortie) => void) {
  while (!so.outcome && so.t < maxSec && so.raid?.phase !== 'break') {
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
  medkitsUsed: number;
  item: string | null;
  kills: number;
  members: MemberResult[];
  /** 払った出撃費 */
  fee: number;
}

export interface MemberResult {
  name: string;
  gun: GunId;
  weaponName: string;
  kills: number;
  hitRate: number;
  dmgDealt: number;
  dmgTaken: number;
  /** 使った弾（発） */
  roundsUsed: number;
  kitsUsed: number;
  state: AllyState;
  powerBefore: number;
  powerAfter: number;
  mvp: boolean;
}

/** 瀕死のまま任務が終わったときに死ぬ確率 */
export const LEFT_DOWN_DEATH = 0.5;
/** けが（助けて連れ帰った）と重傷（間に合わなかった・置いてきた）で出られない週 */
export const INJURY_WEEKS = 2;
export const SEVERE_WEEKS = 4;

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
  // 持ち出した分を引き、生きて帰った隊員の残りを戻す（戦死した隊員の持ち物は失う）
  const tk = squadTaken(so);
  const back = so.allies.filter((a) => a.state !== 'dead');
  s.resources.ammo = Math.max(0, s.resources.ammo - tk.ammo - tk.pistol) + back.reduce((x, a) => x + roundsLeft(a) + pistolRoundsLeft(a), 0);
  s.resources.medkit = Math.max(0, (s.resources.medkit ?? 0) - tk.medkits) + back.reduce((x, a) => x + a.medkits, 0);
  // 出撃費（隊員ごと。★の低い隊員ほど安い）
  const fee = so.allies.reduce((a, x) => {
    const mm = s.mercs.find((y) => y.id === x.mercId);
    return a + (mm ? feeOf(mm) : 0);
  }, 0);
  s.resources.funds = Math.max(0, s.resources.funds - fee);
  add('funds', so.kills * (4 + so.stars * 2));
  // 倒した敵の装備から鋼材を回収（失敗・撤退でも）
  add('steel', so.kills * 2);
  if (result === 'success' && m) {
    for (const [k, v] of Object.entries(m.rewards)) add(k as keyof Resources, v as number);
    add('fame', so.stars * FAME_PER_STAR);
    // 依頼主からの差し入れ（救急キット）
    if (r.next() < 0.5) add('medkit', 1 + (r.next() < 0.3 + so.stars * 0.1 ? 1 : 0));
    s.missions = s.missions.filter((x) => x.id !== m.id);
  }
  const dead: string[] = [];
  const injured: string[] = [];
  for (const a of so.allies) {
    const merc = s.mercs.find((x) => x.id === a.mercId);
    if (!merc) continue;
    // 通常の任務では死なない（死ぬのは襲撃のときだけ）。置いてきた隊員は重傷で戻る
    const died = a.state === 'dead';
    const severe = !!a.severe || a.state === 'down';
    if (died) {
      dead.push(merc.name);
      s.mercs = s.mercs.filter((x) => x.id !== merc.id);
      continue;
    }
    // 疲労がたまる（限界のまま出された隊員は不満も持つ）
    addFatigue(s, merc, now, fatigueGain(so.t, a.dmgTaken / Math.max(1, a.maxHp)));
    if (a.fatigue === 'exhausted') merc.trust = Math.max(0, merc.trust - 4);
    if (a.state === 'out' || a.state === 'down') {
      merc.injuredUntil = now + (severe ? SEVERE_WEEKS : INJURY_WEEKS) * WEEK_MS;
      injured.push(severe ? `${merc.name}（重傷）` : merc.name);
    } else if (a.hp < a.maxHp * 0.5) {
      // 軽い傷は休めば出られる（けがにはせず、疲労を多めにためる）
      addFatigue(s, merc, now, 15);
    }
    if (result === 'success') merc.trust = Math.min(100, merc.trust + 3);
    merc.exp = (merc.exp ?? 0) + a.kills + (result === 'success' ? 6 : 2);
  }
  let item: string | null = null;
  if (result === 'success') {
    item = rewardItem(so.stars, r.next(), (a) => r.pick(a));
    if (item) addItem(s, item, 1);
  }
  // 捕虜を勧誘して仲間にする仕組みはやめた（人はスカウトで増える）
  const recruits = 0;
  void capacity;
  const best = Math.max(...so.allies.map((a) => a.dmgDealt));
  const members: MemberResult[] = so.allies.map((a) => {
    const before = prev.mercs.find((x) => x.id === a.mercId);
    const after = s.mercs.find((x) => x.id === a.mercId);
    const pb = before ? soldierOf(before).power : a.power;
    return {
      name: a.name, gun: a.gun, weaponName: a.weaponName, kills: a.kills, hitRate: a.shots ? a.hits / a.shots : 0, dmgDealt: Math.round(a.dmgDealt),
      dmgTaken: Math.round(a.dmgTaken),
      roundsUsed: Math.max(0, a.ammoTaken * a.magSize + a.pistolTaken * GUNS.hg.mag - roundsLeft(a) - pistolRoundsLeft(a)),
      kitsUsed: Math.max(0, a.medkitsTaken - a.medkits), state: dead.includes(a.name) ? 'dead' : a.state, powerBefore: pb,
      powerAfter: after ? soldierOf(after).power : pb, mvp: a.dmgDealt === best && best > 0,
    };
  });
  const head = result === 'success' ? '任務成功' : result === 'fail' ? '任務失敗' : '撤退';
  s.noticeSeq += 1;
  s.notices = [...s.notices, { id: s.noticeSeq, at: now, text: `${head}：${so.title}（撃破 ${so.kills}${dead.length ? `・戦死 ${dead.join('・')}` : ''}）` }].slice(-20);
  return { state: s, summary: { fee, result, title: so.title, gained, dead, injured, recruits, ammoUsed: tk.ammo + tk.pistol - squadAmmo(so) - squadPistol(so), medkitsUsed: tk.medkits - squadKits(so), item, kills: so.kills, members } };
}

/** 任務に出せる傭兵 */
export function candidates(s: GameState, now: number, busy: Set<number>): Merc[] {
  return s.mercs.filter((m) => m.recruitUntil <= now && m.injuredUntil <= now && !busy.has(m.id) && trustTier(m.trust) !== 'distrust');
}
