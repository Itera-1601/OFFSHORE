import { BASE_POWER, CHAR, ENHANCE_POWER, GROWTH_CAP, rarityOf } from '../characters';
import { trustTier, type Merc } from '../people';

/** 歩兵の武器の種類 */
export type GunId = 'hg' | 'smg' | 'sg' | 'ar' | 'dmr' | 'mg' | 'gl' | 'sr';

export interface Gun {
  id: GunId;
  name: string;
  short: string;
  /** 距離ごとの命中の基本値 [近, 中, 遠] */
  range: [number, number, number];
  dmg: number;
  /** 1秒あたりの射撃回数 */
  rof: number;
  /** 遮蔽物を壊す力（倍率） */
  coverDmg: number;
  /** 足の速さの倍率（重いほど遅い） */
  speed: number;
  /** 1発あたりの弾薬の消費 */
  ammo: number;
  /** 弾倉1本の弾数・重さと、リロード秒数 */
  mag: number;
  magWeight: number;
  reload: number;
  /** 戦うときに取りたい敵との距離 */
  pref: number;
  desc: string;
}

export const GUNS: Record<GunId, Gun> = {
  hg: { id: 'hg', name: 'ハンドガン', short: '拳銃', range: [0.75, 0.35, 0.15], dmg: 10, rof: 1.4, coverDmg: 1, speed: 1.15, ammo: 0.04, mag: 12, magWeight: 1, reload: 1.2, pref: 200,
    desc: '威力は低いが、軽い拳銃弾を使い減りも少ない。全員が予備として持つ' },
  smg: { id: 'smg', name: 'サブマシンガン', short: 'SMG', range: [0.8, 0.5, 0.12], dmg: 7, rof: 3.5, coverDmg: 1, speed: 1.1, ammo: 0.05, mag: 30, magWeight: 8, reload: 2, pref: 190,
    desc: '前に出て近くの敵を連射で倒す。防弾ベストで被弾が少ない。遠くには当たらない' },
  sg: { id: 'sg', name: 'ショットガン', short: '散弾', range: [0.9, 0.3, 0.08], dmg: 26, rof: 0.8, coverDmg: 3, speed: 1, ammo: 0.08, mag: 6, magWeight: 8, reload: 3, pref: 140,
    desc: '最前線に出て近くの敵をまとめて撃ち倒す（周りにも当たる）。防弾ベストで被弾が少ない' },
  ar: { id: 'ar', name: 'アサルトライフル', short: '小銃', range: [0.5, 0.7, 0.35], dmg: 10, rof: 2, coverDmg: 1.5, speed: 0.95, ammo: 0.05, mag: 30, magWeight: 10, reload: 2.4, pref: 340,
    desc: '中くらいの距離で戦う。どの距離でもそこそこ使える' },
  dmr: { id: 'dmr', name: '精密射撃銃', short: '精密', range: [0.25, 0.7, 0.6], dmg: 17, rof: 0.85, coverDmg: 1.5, speed: 0.92, ammo: 0.08, mag: 20, magWeight: 9, reload: 2.8, pref: 430,
    desc: '中〜遠くの敵を一発ずつ確実に撃つ。ときどき急所に当たり大きなダメージ。小銃と狙撃銃の間' },
  gl: { id: 'gl', name: 'グレネードランチャー', short: '擲弾', range: [0.15, 0.6, 0.5], dmg: 30, rof: 0.4, coverDmg: 5, speed: 0.9, ammo: 0.3, mag: 6, magWeight: 14, reload: 4.5, pref: 450,
    desc: '山なりに撃ち、着弾点の周りの敵をまとめて倒す。遮蔽物の陰にも効く。弾が重く数を持てない。近いと使えない' },
  mg: { id: 'mg', name: '機関銃', short: '機関銃', range: [0.45, 0.4, 0.35], dmg: 8, rof: 4.5, coverDmg: 4, speed: 0.7, ammo: 0.11, mag: 80, magWeight: 25, reload: 5.5, pref: 420,
    desc: '後ろから弾をばらまき、撃った敵の連射を下げる（制圧）。命中は低め。弾を大量に使い、足が遅い' },
  sr: { id: 'sr', name: '狙撃銃', short: '狙撃', range: [0.1, 0.45, 0.9], dmg: 50, rof: 0.35, coverDmg: 2, speed: 0.9, ammo: 0.15, mag: 5, magWeight: 6, reload: 3.6, pref: 540,
    desc: '一番後ろから一撃で倒す。遮蔽物の陰の敵にも効く。近いと当たらない' },
};
export const GUN_IDS = Object.keys(GUNS) as GunId[];
/** 武器で決まる立ち位置 */
export const ROLE_OF: Record<GunId, string> = { sg: '前衛', smg: '前衛', hg: '中衛', ar: '中衛', dmr: '中衛', mg: '後衛', gl: '後衛', sr: '後衛' };

/** 得意な武器を持ったときの伸び */
export const APT_BONUS = { acc: 1.15, dmg: 1.1, reload: 0.8 };
const APT_ORDER: GunId[] = ['ar', 'sr', 'smg', 'mg', 'sg', 'dmr', 'gl'];

/** 距離の帯（近・中・遠）の境目 */
export const BAND_NEAR = 220;
export const BAND_MID = 480;
export const bandOf = (dist: number) => (dist < BAND_NEAR ? 0 : dist < BAND_MID ? 1 : 2);
export const BAND_NAME = ['近', '中', '遠'];
export const mark = (v: number) => (v >= 0.9 ? '◎◎' : v >= 0.75 ? '◎' : v >= 0.55 ? '○' : v >= 0.35 ? '△' : '×');

/** 隊員の特性 */
export type TraitId = 'swift' | 'precise' | 'quick' | 'tough' | 'stealthy' | 'eagle' | 'leader';
export const TRAIT_NAME: Record<TraitId, string> = {
  swift: '俊足',
  precise: '精密',
  quick: '即応',
  tough: '頑丈',
  stealthy: '隠密上手',
  eagle: '目がいい',
  leader: '指揮',
};
export const TRAIT_DESC: Record<TraitId, string> = {
  swift: '足が速く、救出に早く駆けつける',
  precise: 'よく当たる',
  quick: 'リロードが速い',
  tough: 'HPが多く、倒れても死ににくい',
  stealthy: '敵に狙われにくい',
  eagle: '遠くの敵によく当たる',
  leader: '部隊全員の命中が少し上がる',
};
const TRAIT_IDS = Object.keys(TRAIT_NAME) as TraitId[];

/** 戦闘での能力（戦闘力・特性・武器から決まる）。画面にもこの数字を出す */
export interface BattleStats {
  hp: number;
  /** 命中の倍率（1.0 が標準） */
  acc: number;
  /** 足の速さ（px/秒） */
  speed: number;
  /** 視界（px） */
  sight: number;
}

export function battleStats(power: number, traits: TraitId[], gun: GunId): BattleStats {
  return {
    hp: Math.round((50 + power) * (traits.includes('tough') ? 1.5 : 1)),
    acc: (0.45 + power / 100) * (traits.includes('precise') ? 1.3 : 1),
    speed: Math.round((30 + power * 0.35) * GUNS[gun].speed * (traits.includes('swift') ? 1.5 : 1)),
    sight: Math.round(480 * (traits.includes('eagle') ? 1.35 : 1)),
  };
}

/** 名前と番号から決まる、ずっと同じ値 */
function hash(n: number) {
  let x = (n * 2654435761) >>> 0;
  x ^= x >>> 15;
  x = Math.imul(x, 2246822519) >>> 0;
  x ^= x >>> 13;
  return x >>> 0;
}

/** 戦闘力のランク（D〜S） */
export type Rank = 'D' | 'C' | 'B' | 'A' | 'S';
export const RANKS: { rank: Rank; min: number; color: string }[] = [
  { rank: 'S', min: 75, color: '#ffd84a' },
  { rank: 'A', min: 60, color: '#ff9a3c' },
  { rank: 'B', min: 45, color: '#4fd1c5' },
  { rank: 'C', min: 30, color: '#8fc1dc' },
  { rank: 'D', min: 0, color: '#8aa0b5' },
];
export const rankOf = (power: number) => RANKS.find((r) => power >= r.min)!;

/** 任務で積んだ経験による伸び（最大 +30） */
/** 経験で伸びた分の上限（キャラはレア度で決まる） */
export const growthCapOf = (m: Merc) => (m.charId && CHAR[m.charId] ? GROWTH_CAP[rarityOf(m.charId)] : 30);
export const growthOf = (m: Merc) => Math.min(growthCapOf(m), Math.floor((m.exp ?? 0) / 10));

export interface SoldierStats {
  power: number; // 戦闘力
  traits: TraitId[];
}

/** 傭兵の戦闘力と特性（戦闘の適性と番号から決まる） */
export function soldierOf(m: Merc): SoldierStats {
  if (m.charId && CHAR[m.charId]) {
    const ch = CHAR[m.charId];
    const power = Math.round(BASE_POWER[rarityOf(m.charId)] + Math.min(8, m.trust / 12) + growthOf(m) + (m.enhance ?? 0) * ENHANCE_POWER);
    return { power, traits: [...ch.traits] };
  }
  const h = hash(m.id + 7);
  // 戦闘の適性で大きく差がつく（新人 25 前後〜ベテラン 80 前後）
  const power = Math.round(12 + m.apt.combat * 13 + (h % 13) - 6 + Math.min(8, m.trust / 12) + growthOf(m));
  const traits: TraitId[] = [TRAIT_IDS[h % TRAIT_IDS.length]];
  if (m.apt.combat >= 4) {
    const t2 = TRAIT_IDS[(h >>> 8) % TRAIT_IDS.length];
    if (t2 !== traits[0]) traits.push(t2);
  }
  return { power, traits };
}

/** 得意な武器の種類（傭兵ごとにずっと同じ） */
export function aptOf(m: Merc): GunId {
  if (m.charId && CHAR[m.charId]) return CHAR[m.charId].gun;
  return APT_ORDER[hash(m.id + 11) % APT_ORDER.length];
}

/** 命令が届いて動き出すまでの秒数 */
export function lagOf(power: number, traits: TraitId[], trust: number, isCaptain: boolean): number {
  const tier = trustTier(trust);
  const trustAdd = { distrust: 1.5, normal: 0.6, loyal: 0.2, devoted: 0 }[tier];
  let lag = (isCaptain ? 0.3 : 0.7) + Math.max(0, 2 - power / 40) + trustAdd;
  if (traits.includes('quick')) lag *= 0.5;
  return Math.max(0.2, Math.round(lag * 10) / 10);
}

/** 指揮ポイントが1貯まる秒数 */
export function cpPeriodOf(captainPower: number, captainTraits: TraitId[]): number {
  let p = 6.5 - captainPower / 25;
  if (captainTraits.includes('leader')) p *= 0.7;
  return Math.max(2, Math.round(p * 10) / 10);
}

/** その隊員に合いそうな武器 */
export function suggestGun(m: Merc, index: number): GunId {
  const h = hash(m.id + 3);
  const order: GunId[] = ['ar', 'mg', 'sr', 'smg', 'sg'];
  return order[(h + index) % order.length];
}
