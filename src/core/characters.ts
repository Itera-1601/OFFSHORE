import type { GunId, TraitId } from './ops/gear';

/**
 * 隊員（キャラ）と部隊。1部隊＝1人。部隊はレア度と所属を表し、名前は実在の部隊を思わせる架空のもの。
 * 部隊ごとに向いた立ち位置が1つある。
 */

/** 立ち位置 */
export type Position = 'front' | 'mid' | 'back';
export const POSITION_NAME: Record<Position, string> = { front: '前衛', mid: '中衛', back: '後衛' };

export type Rarity = 1 | 2 | 3 | 4 | 5;

/** ★4・★5だけが持つ、その子だけの技 */
export type SkillId = 'breach' | 'bulwark' | 'oneshot' | 'medic' | 'rampage' | 'overwatch';
export const SKILL_NAME: Record<SkillId, string> = { breach: '突入', bulwark: '鉄壁', oneshot: '一撃', medic: '衛生', rampage: '猛攻', overwatch: '狙撃支援' };
export const SKILL_DESC: Record<SkillId, string> = {
  breach: '戦いが始まってから15秒、部隊全員の命中が上がる',
  bulwark: '受けるダメージがいつも3割減る',
  oneshot: '精鋭と指揮官に与えるダメージが2倍',
  medic: '部隊全員の、救急キットで回復する量が1.5倍',
  rampage: '敵を倒すたびに連射が上がる（最大1.5倍）',
  overwatch: '部隊全員の、遠くの敵への命中が上がる',
};

export interface UnitDef {
  id: string;
  name: string;
  rarity: Rarity;
  country: string;
  /** スカウトの画面に出す一言（何を思わせる部隊か） */
  style: string;
  /** 仮の立ち絵の色（明るい側・暗い側） */
  color: [string, string];
}

export interface CharDef {
  id: string;
  name: string;
  unit: string;
  position: Position;
  gun: GunId;
  traits: TraitId[];
  skill?: SkillId;
  /** 研究・整備・諜報の適性（1〜5）。配属に使う */
  apt: { research: number; engineering: number; intel: number };
}

const u = (id: string, name: string, rarity: Rarity, country: string, style: string, color: [string, string]): UnitDef => ({ id, name, rarity, country, style, color });

export const UNITS: UnitDef[] = [
  u('byeokho', '白虎大隊', 5, '韓国', '最前線の突撃隊', ['#d0d4dc', '#5a6270']),
  u('hound', 'ブラックハウンド', 5, 'アメリカ', '突入の精鋭', ['#a8322a', '#4a1512']),
  u('frost', 'ホワイトフォックス', 5, 'フィンランド', '雪原の狙撃手', ['#8ab0c8', '#2c4250']),
  u('volk', 'ヴォルク隊', 4, 'ロシア', '盾を持つ突撃班', ['#6b5a8a', '#2a2238']),
  u('southern', 'サザンクロス', 4, 'オーストラリア', '衛生兵のいる偵察班', ['#b07a3a', '#4a3018']),
  u('yata', '八咫烏', 4, '日本', '狙撃と隠密', ['#3a3a46', '#16161c']),
  u('griffon', 'グリフォン', 3, 'ドイツ', '人質救出の突入班', ['#7a6a3a', '#3a3018']),
  u('greystone', 'グレイストーン', 3, 'イギリス', '精密射撃', ['#9b8457', '#4a3d24']),
  u('aurora', '白夜隊', 3, 'ノルウェー', '雪原の機関銃手', ['#5a7a8a', '#22343c']),
  u('fennec', '砂狐連隊', 2, 'フランス', '頑丈な外人部隊', ['#3f6b43', '#1c3320']),
  u('serpent', 'シーサーペント', 2, 'アメリカ', '上陸戦の海兵', ['#2b3f6b', '#141f38']),
  u('alpini', 'アルピーニ', 2, 'イタリア', '山岳の擲弾兵', ['#6b4a3a', '#2e1e16']),
  u('harbor', 'ハーバーガード', 1, 'メキシコ', '港の警備会社', ['#5a6470', '#2b323a']),
  u('steel', 'スチールリバー', 1, 'ポーランド', '元兵士の傭兵団', ['#4a5a5a', '#222c2c']),
  u('savanna', 'サバンナ・ライフルズ', 1, 'ナイジェリア', '民兵あがり', ['#6a6a3a', '#30301a']),
];
export const UNIT = Object.fromEntries(UNITS.map((x) => [x.id, x])) as Record<string, UnitDef>;

const c = (id: string, name: string, unit: string, position: Position, gun: GunId, traits: TraitId[], apt: [number, number, number], skill?: SkillId): CharDef => ({
  id, name, unit, position, gun, traits, skill, apt: { research: apt[0], engineering: apt[1], intel: apt[2] },
});

export const CHARS: CharDef[] = [
  c('kang', 'カン', 'byeokho', 'front', 'sg', ['tough', 'swift', 'quick'], [2, 4, 3], 'rampage'),
  c('reynolds', 'レイノルズ', 'hound', 'mid', 'ar', ['quick', 'leader', 'precise'], [3, 3, 4], 'breach'),
  c('virtanen', 'ヴィルタネン', 'frost', 'back', 'sr', ['eagle', 'stealthy', 'precise'], [4, 2, 4], 'overwatch'),
  c('volkova', 'ヴォルコワ', 'volk', 'front', 'smg', ['tough', 'swift'], [2, 4, 2], 'bulwark'),
  c('walker', 'ウォーカー', 'southern', 'mid', 'dmr', ['precise', 'tough'], [3, 3, 3], 'medic'),
  c('himuro', 'ヒムロ', 'yata', 'back', 'sr', ['eagle', 'stealthy'], [3, 2, 4], 'oneshot'),
  c('weber', 'ヴェーバー', 'griffon', 'front', 'sg', ['swift', 'tough'], [2, 3, 3]),
  c('ashford', 'アシュフォード', 'greystone', 'mid', 'dmr', ['precise', 'eagle'], [4, 2, 3]),
  c('hansen', 'ハンセン', 'aurora', 'back', 'mg', ['tough', 'quick'], [2, 4, 2]),
  c('dubois', 'デュボワ', 'fennec', 'front', 'sg', ['tough'], [1, 3, 2]),
  c('johnson', 'ジョンソン', 'serpent', 'mid', 'ar', ['quick'], [2, 3, 2]),
  c('rossi', 'ロッシ', 'alpini', 'back', 'gl', ['leader'], [3, 2, 2]),
  c('lopez', 'ロペス', 'harbor', 'front', 'smg', ['swift'], [1, 3, 2]),
  c('kowalski', 'コワルスキ', 'steel', 'mid', 'ar', ['tough'], [2, 4, 1]),
  c('okonkwo', 'オコンクォ', 'savanna', 'back', 'mg', ['stealthy'], [3, 1, 3]),
];
export const CHAR = Object.fromEntries(CHARS.map((x) => [x.id, x])) as Record<string, CharDef>;

/** 最初の戦闘力（レア度で決まる） */
export const BASE_POWER: Record<Rarity, number> = { 1: 40, 2: 48, 3: 56, 4: 64, 5: 72 };
/** 経験で伸びる上限（艦これの「最大値」にあたる。低いレア度は早く頭打ちになる） */
export const GROWTH_CAP: Record<Rarity, number> = { 1: 10, 2: 15, 3: 20, 4: 28, 5: 35 };
/** 給料（1人・1週） */
export const SALARY: Record<Rarity, number> = { 1: 10, 2: 15, 3: 25, 4: 40, 5: 60 };
/** 出撃費（1人・1回の任務）。低いレア度は気軽に出せる */
export const SORTIE_FEE: Record<Rarity, number> = { 1: 0, 2: 10, 3: 25, 4: 45, 5: 70 };
/** 強化1回で上がる戦闘力と、強化の上限 */
export const ENHANCE_POWER = 3;
export const ENHANCE_MAX = 5;

/** スカウト：ふつうと大型（艦これの大型艦建造。高いが★の高い子が出やすい。天井はない） */
export type ScoutKind = 'normal' | 'large';
export const SCOUT: Record<ScoutKind, { name: string; cost: { funds: number; fame: number }; rate: Record<Rarity, number>; hq: number }> = {
  normal: { name: 'スカウト', cost: { funds: 500, fame: 20 }, rate: { 5: 0.01, 4: 0.04, 3: 0.12, 2: 0.3, 1: 0.53 }, hq: 1 },
  large: { name: '大型スカウト', cost: { funds: 2000, fame: 80 }, rate: { 5: 0.07, 4: 0.18, 3: 0.4, 2: 0.35, 1: 0 }, hq: 2 },
};
/** ふつうのスカウトの値段 */
export const SCOUT_COST = SCOUT.normal.cost;
/** 依頼の★1つあたりの名声 */
export const FAME_PER_STAR = 5;
export const START_FAME = 60;
/** 始めの隊員：★1の3人（前・中・後）と、★2のジョンソン（3人だと★1の任務の勝率が80%まで落ちたため） */
export const START_CHARS = ['lopez', 'kowalski', 'okonkwo', 'johnson'];

export const unitOf = (charId: string) => UNIT[CHAR[charId].unit];
export const rarityOf = (charId: string): Rarity => unitOf(charId).rarity;

/** 部隊（＝キャラ）ごとの確率 */
export function unitRate(x: UnitDef, kind: ScoutKind = 'normal'): number {
  const same = UNITS.filter((y) => y.rarity === x.rarity).length;
  return SCOUT[kind].rate[x.rarity] / same;
}

/** 乱数 0〜1 から、来るキャラを決める（1部隊1人なので部隊が決まればキャラも決まる） */
export function rollChar(x: number, kind: ScoutKind = 'normal'): CharDef {
  // レア度の高い部隊から順に区切る（x が小さいほどレア）
  const order = [...UNITS].sort((a, b) => b.rarity - a.rarity).filter((y) => unitRate(y, kind) > 0);
  let acc = 0;
  let unit = order[order.length - 1];
  for (const y of order) {
    acc += unitRate(y, kind);
    if (x < acc) {
      unit = y;
      break;
    }
  }
  return CHARS.find((ch) => ch.unit === unit.id)!;
}
