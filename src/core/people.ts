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
  'アルバトロス', 'バラクーダ', 'ドルフィン', 'シャーク', 'セイレーン', 'ブラスト', 'ハイドラ', 'リヴァイアサン', 'トライデント', 'ネプチューン',
  'ゼファー', 'ノヴァ', 'ノマド', 'ヴォルト', 'カワセミ', 'ミサゴ', 'カツオドリ', 'ウミネコ', 'ジャベリン', 'メイス',
  'マンタ', 'ワイバーン', 'グリフォン', 'ケルベロス', 'カジキ', 'シャチ', 'クジラ', 'タロン', 'ピラニア', 'アロワナ',
  'タイフーン', 'サイクロン', 'ブリザード', 'スコール', 'ミスト', 'ガスト', 'サンダー', 'ライトニング', 'オーロラ', 'エコー',
  'レーダー', 'ペリスコープ', 'トーピード', 'ミサイル', 'ロケット', 'キャノン', 'モルタル', 'グレネード', 'フレア', 'スモーク',
  'ハンマー', 'アックス', 'ナイフ', 'ブレード', 'サーベル', 'ランス', 'スピア', 'アロー', 'クロスボウ', 'シールド',
  'ウルフ', 'ベア', 'タイガー', 'パンサー', 'コブラ', 'イーグル', 'ホーク', 'ファルコン', 'レイヴン', 'クロウ',
  'ライノ', 'バイソン', 'ハイエナ', 'ゴリラ', 'マンバ', 'スコーピオン', 'ホーネット', 'ワスプ', 'スパイダー', 'マンティス',
  'ジャガー', 'リンクス', 'オセロット', 'コヨーテ', 'ディンゴ', 'バジャー', 'ウルヴァリン', 'ミンク', 'フェレット', 'ストーク',
  'キール', 'マスト', 'レンジャー', 'ラダー', 'デッキ', 'ブリッジ', 'ハッチ', 'キャプスタン', 'ウインチ', 'ブーム',
  'ジブ', 'スパー', 'ロープ', 'カッター', 'スループ', 'フリゲート', 'コルベット', 'ガレオン', 'ラフト', 'カヌー',
  'サルベージ', 'ダイバー', 'スキッパー', 'ボースン', 'パーサー', 'ミラージュ', 'チャート', 'バンシー', 'ヴァルキリー', 'サイレン',
  'ゴースト', 'シャドウ', 'ファントム', 'レイス', 'ジョーカー', 'エース', 'キング', 'ジャック', 'ダイス', 'ラッキー',
];
/** 名前を使い切ったら付ける呼び名 */
const PREFIXES = ['ブラック', 'レッド', 'ホワイト', 'ブルー', 'アイアン', 'サイレント', 'ワイルド', 'ビッグ', 'リトル', 'オールド', 'ゴールド', 'ストーン', 'ナイト', 'ダスト', 'ソルト'];

export function makeMerc(id: number, seed: number, prisoner: boolean, now: number, taken: string[] = []): Merc {
  const r = rng(seed);
  const apt: Aptitude = { combat: 1, research: 1, engineering: 1, intel: 1 };
  // 得意分野を1つ決めて高めに、他はばらつかせる
  const keys = Object.keys(apt) as (keyof Aptitude)[];
  const best = r.pick(keys);
  for (const k of keys) apt[k] = k === best ? r.int(3, 5) : r.int(1, 3);
  return {
    id,
    name: uniqueName(r.pick(CALLSIGNS), taken, r.int(0, 9999)),
    apt,
    trust: prisoner ? PRISONER_START_TRUST : r.int(30, 50),
    dept: prisoner ? 'none' : best === 'combat' || r.next() < 0.5 ? 'combat' : 'none',
    injuredUntil: 0,
    recruitUntil: prisoner ? now + RECRUIT_MS : 0,
    fromPrisoner: prisoner,
    desertRisk: 0,
  };
}

/** かぶらない名前：まだ使っていない呼び名、使い切ったら「ブラック・オルカ」のように組み合わせる */
export function uniqueName(base: string, taken: string[], seed = 0): string {
  if (!taken.includes(base)) return base;
  const free = CALLSIGNS.filter((n) => !taken.includes(n));
  if (free.length) return free[Math.abs(seed) % free.length];
  for (let i = 0; i < PREFIXES.length * CALLSIGNS.length; i++) {
    const n = `${PREFIXES[(i + seed) % PREFIXES.length]}・${CALLSIGNS[(i * 7 + seed) % CALLSIGNS.length]}`;
    if (!taken.includes(n)) return n;
  }
  return base;
}

/** 同じ名前や「〇〇Ⅱ」の名前を、かぶらない別の呼び名にする（古いセーブ用） */
export function dedupeNames(mercs: Merc[]) {
  const seen: string[] = [];
  for (const m of mercs) {
    const stripped = m.name.replace(/[ⅡⅢⅣⅤⅥⅦⅧⅨⅩ]$/, '');
    if (stripped !== m.name || seen.includes(m.name)) m.name = uniqueName(stripped, [...seen, ...mercs.map((x) => x.name), stripped], m.id);
    seen.push(m.name);
  }
}

export const isRecruited = (m: Merc, now: number) => m.recruitUntil <= now;
export const isInjured = (m: Merc, now: number) => m.injuredUntil > now;
export const canFight = (m: Merc, now: number) =>
  isRecruited(m, now) && !isInjured(m, now) && m.dept === 'combat' && trustTier(m.trust) !== 'distrust';
