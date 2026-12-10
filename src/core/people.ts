import { CHAR, UNIT, rarityOf } from './characters';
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
  /** どのキャラか（characters.ts）。スカウトで来た隊員はみな持つ */
  charId?: string;
  /** 強化の回数（被りを素材にした回数。0〜5） */
  enhance?: number;
  /** 改造した武器（その武器を持っている間だけ効く。外せない） */
  mod?: import('./mod').WeaponMod;
}

/** スカウトで来たキャラを隊員にする */
export function hireMerc(id: number, charId: string): Merc {
  const ch = CHAR[charId];
  return {
    id,
    name: ch.name,
    apt: { combat: rarityOf(charId) + 1, ...ch.apt },
    trust: 40,
    dept: 'combat',
    injuredUntil: 0,
    recruitUntil: 0,
    fromPrisoner: false,
    desertRisk: 0,
    charId,
    enhance: 0,
  };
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

/** 傭兵の名前（苗字）と出身。いろんな国から集まっている */
const NAME_GROUPS: Record<string, string> = {
  アメリカ: 'ミラー ジョンソン ブラウン デイヴィス ウィルソン ムーア テイラー アンダーソン ジャクソン ハリス クラーク ルイス ウォーカー ヤング スコット ベイカー カーター ミッチェル',
  イギリス: 'スミス ジョーンズ エヴァンス ライト グリーン ホール ウッド ハリソン マクレガー',
  アイルランド: 'オブライエン マーフィー ケリー',
  オーストラリア: 'ハーディ ネルソン',
  カナダ: 'ブシャール トランブレ',
  フランス: 'ルソー デュボア モロー ルフェーブル ベルナール ジラール',
  ドイツ: 'シュミット ミュラー ヴェーバー ヴァーグナー ベッカー ホフマン クラウス',
  オランダ: 'デ・ヨング ファン・ダイク',
  イタリア: 'ロッシ ルッソ ビアンキ ロマーノ コロンボ リッチ',
  スペイン: 'ガルシア ロペス マルティネス サンチェス ペレス',
  ポルトガル: 'シルヴァ',
  ブラジル: 'サントス オリヴェイラ ソウザ ペレイラ コスタ',
  メキシコ: 'エルナンデス ラミレス フローレス',
  アルゼンチン: 'ゴメス ディアス',
  コロンビア: 'バルガス カストロ',
  ロシア: 'イワノフ ペトロフ ヴォルコフ スミルノフ ソコロフ モロゾフ',
  ウクライナ: 'シェフチェンコ ボンダレンコ コヴァレンコ',
  ポーランド: 'コワルスキ ノヴァク ヴィシニェフスキ',
  チェコ: 'ドヴォルザーク スヴォボダ',
  セルビア: 'ヨヴァノヴィッチ ペトロヴィッチ',
  クロアチア: 'ホルヴァト',
  ハンガリー: 'ナジ サボー',
  ルーマニア: 'ポペスク',
  ギリシャ: 'パパドプロス',
  トルコ: 'ユルマズ カヤ デミル',
  スウェーデン: 'ニルソン ヨハンソン リンドクヴィスト',
  ノルウェー: 'ハンセン ラーセン',
  デンマーク: 'ニールセン イェンセン',
  フィンランド: 'ヴィルタネン コルホネン',
  イスラエル: 'コーエン レヴィ',
  ヨルダン: 'ハッサン',
  エジプト: 'マンスール',
  レバノン: 'ハリーリ',
  イラン: 'ホセイニ レザイ',
  インド: 'シン パテル クマール シャルマ',
  パキスタン: 'カーン',
  ネパール: 'グルン ライ',
  中国: 'チェン ワン リー ジャオ',
  台湾: 'リン',
  韓国: 'キム パク チェ カン',
  ベトナム: 'グエン チャン',
  フィリピン: 'レイエス クルス バウティスタ',
  タイ: 'ブンナーク',
  インドネシア: 'プラタマ',
  ナイジェリア: 'オコンクォ アデバヨ',
  ケニア: 'オティエノ カマウ',
  南アフリカ: 'ファン・デル・メルヴェ ンコシ',
  ガーナ: 'メンサー',
  エチオピア: 'ベケレ',
  セネガル: 'ンディアイ',
  日本: 'クロダ マカベ イチノセ カトウ トウドウ キリュウ タカノ サカキ カンザキ ヒムロ カシワギ タカミネ',
};
export const NAME_ORIGIN: Record<string, string> = Object.fromEntries(
  Object.entries(NAME_GROUPS).flatMap(([country, names]) => names.split(' ').map((n) => [n, country])),
);
const CALLSIGNS = Object.keys(NAME_ORIGIN);
const INITIALS = 'ABCDEFGHJKLMNPRSTVW';
const KANJI_TO_KANA: Record<string, string> = Object.fromEntries(
  '黒田 真壁 一ノ瀬 加藤 藤堂 桐生 鷹野 榊 神崎 氷室 柏木 高峰'.split(' ').map((k, i) => [k, 'クロダ マカベ イチノセ カトウ トウドウ キリュウ タカノ サカキ カンザキ ヒムロ カシワギ タカミネ'.split(' ')[i]]),
);
/** 名前から頭文字（J・ミラー の J・）を外す */
const baseName = (n: string) => n.replace(/^[A-Z]・/, '');
/** 出身の国（分からなければ空） */
export const originOf = (m: Merc) => {
  if (m.charId && CHAR[m.charId]) {
    const c = UNIT[CHAR[m.charId].unit].country;
    return c === '各国' ? '' : c;
  }
  return NAME_ORIGIN[baseName(m.name)] ?? '';
};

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

/** かぶらない名前：まだ使っていない苗字、使い切ったら「J・ミラー」のように頭文字を付ける */
export function uniqueName(base: string, taken: string[], seed = 0): string {
  if (!taken.includes(base)) return base;
  const free = CALLSIGNS.filter((n) => !taken.includes(n));
  if (free.length) return free[Math.abs(seed) % free.length];
  for (let i = 0; i < INITIALS.length * CALLSIGNS.length; i++) {
    const n = `${INITIALS[(i + seed) % INITIALS.length]}・${CALLSIGNS[(i * 7 + seed) % CALLSIGNS.length]}`;
    if (!taken.includes(n)) return n;
  }
  return base;
}

/** かぶっている名前や、昔の呼び名（オルカ・〇〇Ⅱなど）を、かぶらない苗字に変える（古いセーブ用） */
export function dedupeNames(mercs: Merc[]) {
  const seen: string[] = [];
  for (const m of mercs) {
    // 漢字だった日本の苗字はカタカナに直す
    const kana = KANJI_TO_KANA[baseName(m.name)];
    if (kana) m.name = m.name.replace(baseName(m.name), kana);
    const known = baseName(m.name) in NAME_ORIGIN;
    if (!known || seen.includes(m.name)) m.name = uniqueName('', [...seen, ...mercs.map((x) => x.name), ''], m.id * 7 + 3);
    seen.push(m.name);
  }
}

export const isRecruited = (m: Merc, now: number) => m.recruitUntil <= now;
export const isInjured = (m: Merc, now: number) => m.injuredUntil > now;
export const canFight = (m: Merc, now: number) =>
  isRecruited(m, now) && !isInjured(m, now) && m.dept === 'combat' && trustTier(m.trust) !== 'distrust';
