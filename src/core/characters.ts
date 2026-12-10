import type { GunId, TraitId } from './ops/gear';

/** 立ち位置 */
export type Position = 'front' | 'mid' | 'back';
export const POSITION_NAME: Record<Position, string> = { front: '前衛', mid: '中衛', back: '後衛' };

export type UnitId = 'free' | 'legion' | 'marine' | 'sas' | 'jgsdf' | 'delta';

export interface UnitDef {
  id: UnitId;
  name: string;
  /** レア度 ★1〜4 */
  rarity: 1 | 2 | 3 | 4;
  country: string;
  /** スカウトの画面に出す一言 */
  style: string;
  /** 仮の立ち絵の色（明るい側・暗い側） */
  color: [string, string];
}

export interface CharDef {
  id: string;
  name: string;
  unit: UnitId;
  position: Position;
  gun: GunId;
  traits: TraitId[];
  /** 研究・整備・諜報の適性（1〜5）。配属に使う */
  apt: { research: number; engineering: number; intel: number };
}

export const UNITS: UnitDef[] = [
  { id: 'free', name: 'フリーランス', rarity: 1, country: '各国', style: 'なんでも屋', color: ['#5a6470', '#2b323a'] },
  { id: 'legion', name: '外人部隊', rarity: 2, country: 'フランス', style: '頑丈', color: ['#3f6b43', '#1c3320'] },
  { id: 'marine', name: '海兵隊', rarity: 2, country: 'アメリカ', style: '機関銃', color: ['#2b3f6b', '#141f38'] },
  { id: 'sas', name: 'SAS', rarity: 3, country: 'イギリス', style: '精密射撃', color: ['#9b8457', '#4a3d24'] },
  { id: 'jgsdf', name: '特殊作戦群', rarity: 3, country: '日本', style: '狙撃と隠密', color: ['#3a3a46', '#16161c'] },
  { id: 'delta', name: 'デルタ', rarity: 4, country: 'アメリカ', style: '小銃と狙撃', color: ['#a8322a', '#4a1512'] },
];
export const UNIT = Object.fromEntries(UNITS.map((u) => [u.id, u])) as Record<UnitId, UnitDef>;

const c = (id: string, name: string, unit: UnitId, position: Position, gun: GunId, traits: TraitId[], apt: [number, number, number]): CharDef => ({
  id, name, unit, position, gun, traits, apt: { research: apt[0], engineering: apt[1], intel: apt[2] },
});

export const CHARS: CharDef[] = [
  c('lopez', 'ロペス', 'free', 'front', 'smg', ['swift'], [1, 3, 2]),
  c('kowalski', 'コワルスキ', 'free', 'mid', 'ar', ['tough'], [2, 4, 1]),
  c('okonkwo', 'オコンクォ', 'free', 'back', 'mg', ['stealthy'], [3, 1, 3]),
  c('dubois', 'デュボワ', 'legion', 'front', 'sg', ['tough'], [1, 3, 2]),
  c('lefebvre', 'ルフェーブル', 'legion', 'mid', 'gl', ['leader'], [3, 2, 2]),
  c('garnier', 'ガルニエ', 'legion', 'back', 'dmr', ['precise'], [2, 2, 3]),
  c('miller', 'ミラー', 'marine', 'front', 'sg', ['swift'], [1, 2, 3]),
  c('johnson', 'ジョンソン', 'marine', 'mid', 'ar', ['quick'], [2, 3, 2]),
  c('harris', 'ハリス', 'marine', 'back', 'mg', ['tough'], [1, 4, 1]),
  c('whitfield', 'ウィットフィールド', 'sas', 'front', 'smg', ['stealthy', 'swift'], [2, 2, 4]),
  c('bradley', 'ブラッドリー', 'sas', 'mid', 'ar', ['quick', 'tough'], [3, 3, 2]),
  c('ashford', 'アシュフォード', 'sas', 'back', 'dmr', ['precise', 'eagle'], [4, 2, 3]),
  c('kanzaki', 'カンザキ', 'jgsdf', 'front', 'smg', ['swift', 'stealthy'], [2, 3, 3]),
  c('takano', 'タカノ', 'jgsdf', 'mid', 'ar', ['leader', 'precise'], [3, 3, 3]),
  c('himuro', 'ヒムロ', 'jgsdf', 'back', 'sr', ['eagle', 'stealthy'], [3, 2, 4]),
  c('callahan', 'キャラハン', 'delta', 'front', 'sg', ['tough', 'swift'], [2, 4, 3]),
  c('reynolds', 'レイノルズ', 'delta', 'mid', 'ar', ['quick', 'leader'], [3, 3, 4]),
  c('hathaway', 'ハサウェイ', 'delta', 'back', 'sr', ['eagle', 'precise'], [4, 3, 4]),
];
export const CHAR = Object.fromEntries(CHARS.map((x) => [x.id, x])) as Record<string, CharDef>;

/** 最初の戦闘力（レア度で決まる）。★1は C、★2・★3は B、★4は A から始まる */
export const BASE_POWER: Record<1 | 2 | 3 | 4, number> = { 1: 40, 2: 48, 3: 58, 4: 70 };
/** 給料（1人・1週） */
export const SALARY: Record<1 | 2 | 3 | 4, number> = { 1: 10, 2: 15, 3: 25, 4: 40 };
/** 強化1回で上がる戦闘力と、強化の上限 */
export const ENHANCE_POWER = 3;
export const ENHANCE_MAX = 5;

/** スカウト */
export const SCOUT_COST = { funds: 500, fame: 20 };
/** レア度ごとの確率（合計 1）。同じレア度の部隊で等しく分ける */
export const SCOUT_RATE: Record<1 | 2 | 3 | 4, number> = { 4: 0.02, 3: 0.1, 2: 0.28, 1: 0.6 };
/** 依頼の★1つあたりの名声 */
export const FAME_PER_STAR = 5;
export const START_FAME = 60;
/** 始めの隊員：フリーランスの3人と、海兵隊のジョンソン（3人だと★1の勝率が80%まで落ちたため） */
export const START_CHARS = ['lopez', 'kowalski', 'okonkwo', 'johnson'];

export const rarityOf = (charId: string) => UNIT[CHAR[charId].unit].rarity;

/** 部隊ごとの確率（スカウトの画面に出す） */
export function unitRate(u: UnitDef): number {
  const same = UNITS.filter((x) => x.rarity === u.rarity).length;
  return SCOUT_RATE[u.rarity] / same;
}

/** 乱数 0〜1 から、来るキャラを決める */
export function rollChar(x: number, y: number): CharDef {
  // レア度の高い部隊から順に区切る（x が小さいほどレア）
  const order = [...UNITS].sort((a, b) => b.rarity - a.rarity);
  let acc = 0;
  let unit = order[order.length - 1];
  for (const u of order) {
    acc += unitRate(u);
    if (x < acc) {
      unit = u;
      break;
    }
  }
  const members = CHARS.filter((ch) => ch.unit === unit.id);
  return members[Math.min(members.length - 1, Math.floor(y * members.length))];
}
