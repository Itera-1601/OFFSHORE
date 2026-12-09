import { rng } from './rng';

export type Dept = 'combat' | 'research' | 'engineering' | 'intel' | 'none';
export type Aptitude = Record<Exclude<Dept, 'none'>, number>; // 1..5

export interface Merc {
  id: number;
  name: string;
  apt: Aptitude;
  trust: number; // 0..100
  dept: Dept;
  injuredUntil: number;
  recruitUntil: number; // 捕虜の勧誘が終わる時刻（0なら傭兵）
  fromPrisoner: boolean;
  desertRisk: number; // 1 に達すると脱走
  exp?: number; // 任務の経験（10ごとに戦闘力 +1）
  fatigue?: number; // 疲労（0〜100）。fatigueAt の時点の値
  fatigueAt?: number;
  gear?: import('./ops/equipment').Gear; // 個人装備
}

export const DEPT_NAME: Record<Dept, string> = {
  combat: '戦闘班',
  research: '研究開発班',
  engineering: '整備班',
  intel: '諜報班',
  none: '待機',
};

export const APT_SHORT: Record<keyof Aptitude, string> = {
  combat: '戦',
  research: '研',
  engineering: '整',
  intel: '諜',
};

export type TrustTier = 'distrust' | 'normal' | 'loyal' | 'devoted';
export const TRUST_NAME: Record<TrustTier, string> = {
  distrust: '不信',
  normal: '普通',
  loyal: '忠誠',
  devoted: '心酔',
};

export function trustTier(t: number): TrustTier {
  if (t >= 90) return 'devoted';
  if (t >= 60) return 'loyal';
  if (t >= 25) return 'normal';
  return 'distrust';
}

/** 信頼度による戦闘ボーナス（攻撃に掛かる） */
export const TRUST_ATK: Record<TrustTier, number> = { distrust: 0.9, normal: 1, loyal: 1.1, devoted: 1.2 };

export const PRISONER_START_TRUST = 15;
export const RECRUIT_MS = 3_600_000;
export const TRUST_GAIN_PER_HOUR = 1;
export const TRUST_LOSS_HUNGRY_PER_HOUR = 3;
export const DESERT_RISK_PER_HOUR = 0.04;

const CALLSIGNS = [
  'ヴァイパー', 'マッコウ', 'カモメ', 'アンカー', 'サーペント', 'ドリフト', 'ハープーン', 'リーフ', 'ブイ', 'タイド',
  'スナイプ', 'ガンネル', 'ケルプ', 'マーリン', 'オルカ', 'スティングレイ', 'コーラル', 'ストーム', 'ソナー', 'ブレイカー',
  'グラウス', 'ペリカン', 'ハリケーン', 'ドック', 'ランタン', 'フック', 'スクリュー', 'ワイヤー', 'ビーコン', 'クラーケン',
  'ナーワル', 'ヘロン', 'スカル', 'トロール', 'ボルト', 'ファング', 'ジャッカル', 'ラム', 'コンパス', 'ノット',
];

export function makeMerc(id: number, seed: number, prisoner: boolean, now: number, taken: string[] = []): Merc {
  const r = rng(seed);
  const apt: Aptitude = { combat: 1, research: 1, engineering: 1, intel: 1 };
  // 得意分野を1つ決めて高めに、他はばらつかせる
  const keys = Object.keys(apt) as (keyof Aptitude)[];
  const best = r.pick(keys);
  for (const k of keys) apt[k] = k === best ? r.int(3, 5) : r.int(1, 3);
  return {
    id,
    name: uniqueName(r.pick(CALLSIGNS.filter((n) => !taken.includes(n))) ?? r.pick(CALLSIGNS), taken),
    apt,
    trust: prisoner ? PRISONER_START_TRUST : r.int(30, 50),
    dept: prisoner ? 'none' : best === 'combat' || r.next() < 0.5 ? 'combat' : 'none',
    injuredUntil: 0,
    recruitUntil: prisoner ? now + RECRUIT_MS : 0,
    fromPrisoner: prisoner,
    desertRisk: 0,
  };
}

const NUMERALS = ['', 'Ⅱ', 'Ⅲ', 'Ⅳ', 'Ⅴ', 'Ⅵ', 'Ⅶ', 'Ⅷ', 'Ⅸ', 'Ⅹ'];
/** 名前がかぶったら Ⅱ・Ⅲ… を付ける */
export function uniqueName(base: string, taken: string[]): string {
  for (let i = 0; i < 50; i++) {
    const n = base + (NUMERALS[i] ?? String(i + 1));
    if (!taken.includes(n)) return n;
  }
  return base;
}

/** 同じ名前の傭兵がいたら、あとの方に Ⅱ・Ⅲ… を付ける（古いセーブ用） */
export function dedupeNames(mercs: Merc[]) {
  const seen: string[] = [];
  for (const m of mercs) {
    if (seen.includes(m.name)) m.name = uniqueName(m.name, seen);
    seen.push(m.name);
  }
}

export const isRecruited = (m: Merc, now: number) => m.recruitUntil <= now;
export const isInjured = (m: Merc, now: number) => m.injuredUntil > now;
export const canFight = (m: Merc, now: number) =>
  isRecruited(m, now) && !isInjured(m, now) && m.dept === 'combat' && trustTier(m.trust) !== 'distrust';
