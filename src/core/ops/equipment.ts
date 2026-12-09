import type { GameState, Resources } from '../types';
import type { Merc } from '../people';
import { levelOf } from '../game';
import { GUNS, type GunId } from './gear';

/**
 * 個人装備：武器・防具・バックパック。数に限りがあり、倉庫（armory）に在庫を持つ。
 * 図鑑（codex）には、一度でも手に入れた装備の歴史が載る。
 */

export type Slot = 'weapon' | 'attach' | 'armor' | 'pack';
export const SLOT_NAME: Record<Slot, string> = { weapon: '武器', attach: 'アタッチメント', armor: '防具', pack: 'バックパック' };

interface Base {
  id: string;
  slot: Slot;
  name: string;
  tier: number; // 1〜4（大きいほど新しく強い）
  year: string;
  origin: string;
  rare?: boolean; // 製造できない（任務の報酬でだけ手に入る）
  history: string;
}

export interface WeaponDef extends Base {
  slot: 'weapon';
  type: GunId;
  dmg: number; // 威力の倍率
  acc: number; // 命中の倍率
  rof: number; // 連射の倍率
}

export interface ArmorDef extends Base {
  slot: 'armor';
  /** 受けるダメージの倍率（小さいほど硬い） */
  taken: number;
  /** 足の速さの倍率 */
  speed: number;
}

export interface PackDef extends Base {
  slot: 'pack';
  capacity: number;
  speed: number;
}

/** 武器に付ける部品。付けられる武器の種類が決まっている */
export interface AttachDef extends Base {
  slot: 'attach';
  fits: GunId[];
  /** 効果のひとこと */
  effect: string;
  /** 距離ごとの命中の倍率 [近, 中, 遠] */
  acc?: [number, number, number];
  dmg?: number;
  rof?: number;
  reload?: number;
  /** 弾倉1本の弾数と重さの倍率 */
  magMul?: number;
  magWeightMul?: number;
  /** 敵からの当たりやすさの倍率（小さいほど狙われにくい） */
  stealth?: number;
  speed?: number;
  /** 遮蔽物の陰の敵にも当たりやすい */
  seeCover?: boolean;
}

export type ItemDef = WeaponDef | AttachDef | ArmorDef | PackDef;

const TIER: Record<number, { dmg: number; acc: number; rof: number }> = {
  1: { dmg: 1, acc: 1, rof: 1 },
  2: { dmg: 1.12, acc: 1.08, rof: 1.05 },
  3: { dmg: 1.25, acc: 1.15, rof: 1.1 },
  4: { dmg: 1.38, acc: 1.22, rof: 1.15 },
};
/** mod：同じ段階の中での性格（威力・命中・連射の倍率） */
type Mod = Partial<{ dmg: number; acc: number; rof: number }>;
const W = (id: string, type: GunId, tier: number, name: string, year: string, origin: string, history: string, mod: Mod = {}): WeaponDef => ({
  id, slot: 'weapon', type, tier, name, year, origin, history,
  dmg: TIER[tier].dmg * (mod.dmg ?? 1), acc: TIER[tier].acc * (mod.acc ?? 1), rof: TIER[tier].rof * (mod.rof ?? 1),
});

const RAW_WEAPONS: WeaponDef[] = [
  W('m1911', 'hg', 1, 'M1911', '1911年', 'アメリカ',
    'ジョン・ブローニングが設計した.45口径の自動拳銃。1911年にアメリカ軍に採用され、二度の世界大戦、朝鮮戦争、ベトナム戦争を通じて約70年以上も制式拳銃を務めた。頑丈さと一発の重さで今も愛好者が多い。', { dmg: 1.15, rof: 0.85 }),
  W('glock17', 'hg', 2, 'グロック17', '1982年', 'オーストリア',
    'それまで銃を作ったことのなかったガストン・グロックの会社が開発し、オーストリア軍に採用された。樹脂製のフレームで軽く、部品が少なく壊れにくい。世界中の警察や軍に広まり、現代の拳銃の基準を作った。'),
  W('p320', 'hg', 3, 'SIG P320', '2014年', 'アメリカ／スイス',
    '中の機関部を差し替えると大きさや口径を変えられる「モジュール式」の拳銃。2017年にアメリカ陸軍の新しい制式拳銃M17・M18として採用され、M9の後を継いだ。'),
  W('deagle', 'hg', 2, 'デザートイーグル', '1983年', 'アメリカ／イスラエル',
    'アメリカのマグナム・リサーチ社が設計し、イスラエルのIMI社が作った大型の自動拳銃。.50AEのような強力な弾を撃てる。重く反動も大きいため軍ではほとんど使われないが、映画やゲームで有名になった。', { dmg: 1.4, rof: 0.6, acc: 0.95 }),
  W('fiveseven', 'hg', 3, 'ファイブセブン', '1998年', 'ベルギー',
    'FN社がP90と同じ5.7mm弾を使うように作った拳銃。小さく速い弾で防弾ベストを貫くことを狙った。反動が軽く、弾倉に20発入る。', { dmg: 0.85, rof: 1.2, acc: 1.05 }),
  W('uzi', 'smg', 1, 'ウージー', '1950年代', 'イスラエル',
    'ウジエル・ガルが設計した短機関銃。弾倉をグリップの中に入れる作りで小さくまとまり、建国まもないイスラエル軍を支えた。その後、多くの国の軍や要人警護で使われた。'),
  W('mp5', 'smg', 2, 'MP5', '1966年', '西ドイツ',
    'H&K社の短機関銃。ローラーで反動を遅らせる仕組みで、連射しても狙いがぶれにくい。1980年のロンドン・イラン大使館占拠事件で、イギリスの特殊部隊SASが使って一躍有名になった。', { acc: 1.1, dmg: 0.95 }),
  W('mp7', 'smg', 3, 'MP7', '2001年', 'ドイツ',
    '小さく軽い専用弾（4.6mm）を使う個人防衛火器。拳銃並みの大きさで、防弾ベストを貫ける威力を持つ。各国の特殊部隊が採用している。'),
  W('vector', 'smg', 4, 'ベクター', '2009年', 'アメリカ',
    '反動のエネルギーを下向きに逃がす独特の機関部で、銃口が跳ね上がりにくい短機関銃。未来的な見た目もあって、映画やゲームでよく登場する。', { rof: 1.25, dmg: 0.9 }),
  W('thompson', 'smg', 1, 'トンプソン', '1921年', 'アメリカ',
    'ジョン・T・トンプソンが開発した短機関銃。「トミーガン」と呼ばれ、禁酒法時代のギャングの銃として知られた。第二次世界大戦ではアメリカ兵がM1A1として使った。重いが一発が重い。', { dmg: 1.2, rof: 0.85, acc: 0.9 }),
  W('p90', 'smg', 3, 'P90', '1990年', 'ベルギー',
    'FN社が戦車兵や後方の兵士の自衛用に作った銃。50発入る弾倉を銃の上に横向きに載せる珍しい形で、小さいのに弾が多い。5.7mm弾は防弾ベストを貫きやすい。', { rof: 1.15, acc: 1.05, dmg: 0.9 }),
  W('m870', 'sg', 1, 'M870', '1950年', 'アメリカ',
    'レミントン社のポンプアクション式散弾銃。手でスライドを前後させて次の弾を込める。丈夫で安く、世界で最も多く売れた散弾銃の一つで、警察や軍でも長く使われている。'),
  W('benelli_m4', 'sg', 2, 'ベネリM4', '1998年', 'イタリア',
    'ガス圧で自動的に次の弾を込める半自動式の散弾銃。アメリカ海兵隊にM1014として採用された。ポンプ式より速く撃てる。', { rof: 1.1 }),
  W('aa12', 'sg', 3, 'AA-12', '1972年（設計）', 'アメリカ',
    'マックスウェル・アチソンが設計した、全自動で撃てる珍しい散弾銃。反動を吸収する仕組みで連射しても扱いやすい。数は少ないが、その火力で知られる。', { rof: 1.4, acc: 0.88 }),
  W('spas12', 'sg', 2, 'SPAS-12', '1979年', 'イタリア',
    'フランキ社のショットガン。ポンプで1発ずつ送る撃ち方と、自動で連発する撃ち方を切り替えられる。いかつい見た目で映画にもよく登場した。', { dmg: 1.1, rof: 0.9 }),
  W('ksg', 'sg', 3, 'KSG', '2011年', 'アメリカ',
    'ケルテック社のポンプ式ショットガン。引き金より後ろに機関部を置く「ブルパップ」で短く、2本の弾倉に合わせて14発ほど入る。', { dmg: 1.1, acc: 1.05, rof: 0.9 }),
  W('ak47', 'ar', 1, 'AK-47', '1949年', 'ソ連',
    'ミハイル・カラシニコフが設計した突撃銃。泥や砂の中でも動く頑丈さと作りやすさで、世界で最も多く作られた銃と言われる。モザンビークの国旗にも描かれている。', { dmg: 1.1, acc: 0.9 }),
  W('m16a2', 'ar', 2, 'M16A2', '1982年', 'アメリカ',
    'ユージン・ストーナーのAR-15を元にした小銃M16の改良型。ベトナム戦争で採用されたM16は故障が問題になったが、A2では銃身を太くし、3発ずつ撃つ機能を加えて信頼性を高めた。', { acc: 1.1, rof: 0.9 }),
  W('m4a1', 'ar', 3, 'M4A1', '1994年', 'アメリカ',
    'M16を短くしたカービン銃。狭い場所でも取り回しやすく、レールにスコープやライトを付けられる。アメリカ軍の主力小銃として、イラクやアフガニスタンで広く使われた。'),
  W('hk416', 'ar', 4, 'HK416', '2004年', 'ドイツ',
    'AR系の小銃の作動方式を、汚れに強いガスピストン式に改めたH&K社の小銃。信頼性が高く、各国の特殊部隊が採用している。2011年のウサーマ・ビン・ラーディン殺害作戦でも使われたと報じられた。'),
  W('aug', 'ar', 2, 'ステアーAUG', '1977年', 'オーストリア',
    'オーストリア軍がStG77として採用した小銃。ブルパップで短く、光学照準器が最初から付いている。樹脂を多く使った未来的な形が話題になった。', { acc: 1.08 }),
  W('g36', 'ar', 3, 'G36', '1997年', 'ドイツ',
    'H&K社がドイツ連邦軍のために作った小銃。樹脂製で軽く、扱いやすい。2015年には撃ち続けて熱くなると狙いがずれるという問題が議論になった。', { acc: 1.05, dmg: 0.95 }),
  W('scarl', 'ar', 3, 'SCAR-L', '2009年', 'ベルギー',
    'FN社がアメリカ特殊作戦軍の選定のために開発した小銃。部品を替えて銃身の長さなどを変えられる。Mk16として特殊部隊が使った。', { dmg: 1.08, rof: 0.92 }),
  W('m14', 'dmr', 1, 'M14', '1959年', 'アメリカ',
    'M1ガーランドの後を継いだアメリカ軍の小銃。全自動で撃つと反動が強すぎ、すぐM16に主力の座を譲った。だが一発の威力と精度を買われ、M21狙撃銃やM14 EBRとして選抜射手の銃に生まれ変わった。'),
  W('svd', 'dmr', 2, 'SVD ドラグノフ', '1963年', 'ソ連',
    'エフゲニー・ドラグノフが設計した半自動の狙撃銃。遠くの狙撃兵ではなく、分隊の中で一緒に動く「選抜射手」に持たせるために作られた。頑丈で、多くの国で今も使われている。', { dmg: 1.1, rof: 0.9 }),
  W('m110', 'dmr', 3, 'M110', '2008年', 'アメリカ',
    'ユージン・ストーナーのSR-25を元にした、ナイツアーマメント社の半自動狙撃銃。ボルトアクションのM24より速く次の弾を撃てるため、アフガニスタンで重宝された。'),
  W('g28', 'dmr', 4, 'G28', '2011年', 'ドイツ',
    'H&K社のHK417を元にした、ドイツ連邦軍の選抜射手用の銃。精度が高く、アフガニスタンに派遣された部隊が使った。', { acc: 1.05 }),
  W('m79', 'gl', 1, 'M79', '1961年', 'アメリカ',
    '40mmのてき弾を1発ずつ撃つ、中折れ式のグレネードランチャー。撃ったときの音から「サンパー」「ブルーパー」とあだ名され、ベトナム戦争で歩兵の頼れる火力になった。'),
  W('hk69', 'gl', 2, 'HK69', '1960年代', '西ドイツ',
    'H&K社のグレネードランチャー。もともとは小銃の下に付けるために開発され、のちに単体で撃てる形になった。伸び縮みする銃床で持ち運びやすい。'),
  W('m32', 'gl', 3, 'M32 MGL', '1983年', '南アフリカ',
    'ミルコー社が作った、回転式の弾倉に6発入るグレネードランチャー。数秒で6発を撃ち込める。2005年にアメリカ海兵隊がM32として採用した。'),
  W('m60', 'mg', 1, 'M60', '1957年', 'アメリカ',
    'アメリカ軍の汎用機関銃。ベトナム戦争で歩兵の火力の柱となり、重さから「ピッグ（豚）」とあだ名された。'),
  W('pkm', 'mg', 2, 'PKM', '1969年', 'ソ連',
    'カラシニコフが設計した汎用機関銃PKの軽量型。同じクラスの機関銃の中では軽く、頑丈で、今も世界の多くの軍が使っている。', { dmg: 1.08, acc: 0.95 }),
  W('m249', 'mg', 3, 'M249', '1984年', 'アメリカ（ベルギーのミニミが元）',
    'ベルギーFN社のミニミを元にした分隊支援火器。ベルト給弾でも小銃の弾倉でも撃てる。分隊に1丁あるだけで火力が大きく変わる。', { rof: 1.1, dmg: 0.95 }),
  W('mg42', 'mg', 1, 'MG42', '1942年', 'ドイツ',
    '第二次世界大戦のドイツ軍の機関銃。1分間に約1200発という非常に速い連射で、布を裂くような独特の音がした。戦後はMG3として今も使われている。', { rof: 1.5, acc: 0.85, dmg: 0.95 }),
  W('negev', 'mg', 3, 'ネゲヴ', '1997年', 'イスラエル',
    'IWI社の軽機関銃。弾帯だけでなく、小銃の弾倉もそのまま差して撃てる。イスラエル国防軍の標準の機関銃になった。', { rof: 1.15 }),
  W('mosin', 'sr', 1, 'モシン・ナガン', '1891年', 'ロシア帝国',
    'ロシア帝国で採用されたボルトアクション小銃。第二次世界大戦ではスコープを付けた狙撃型が多く使われ、スターリングラードの狙撃兵ヴァシリ・ザイツェフもこの銃で戦った。'),
  W('m24', 'sr', 2, 'M24', '1988年', 'アメリカ',
    '民間の狩猟用ライフル「レミントンM700」を元にしたアメリカ陸軍の狙撃銃。精度の高さで長く狙撃兵の標準装備だった。'),
  W('m82', 'sr', 3, 'バレットM82', '1982年', 'アメリカ',
    'ロニー・バレットが開発した.50口径の対物ライフル。もともとは車両や機材を壊すための銃で、1991年の湾岸戦争では遠くから敵の装備を破壊した。2km先にも届く。', { dmg: 1.3, rof: 0.8 }),
  W('kar98k', 'sr', 1, 'Kar98k', '1935年', 'ドイツ',
    'マウザー社のボルトアクション小銃。第二次世界大戦のドイツ軍の標準の小銃で、照準器を付けた狙撃銃としても使われた。', { acc: 1.05, dmg: 0.95 }),
  W('l96', 'sr', 2, 'L96A1', '1985年', 'イギリス',
    'アキュラシー・インターナショナル社の狙撃銃。イギリス陸軍が採用し、のちのAW（北極戦）シリーズの元になった。', { acc: 1.05, dmg: 0.95 }),
  W('awm', 'sr', 3, 'AWM', '1996年', 'イギリス',
    'アキュラシー・インターナショナル社の大口径の狙撃銃。.338ラプア・マグナム弾で遠くまで真っすぐ飛ぶ。2009年にはアフガニスタンで、この系統の銃が2475mの狙撃に成功した。', { acc: 1.12 }),
];
const TYPE_SEQ: GunId[] = ['hg', 'smg', 'sg', 'ar', 'dmr', 'mg', 'gl', 'sr'];
/** 種類ごと・段階順に並べる */
export const WEAPON_ITEMS: WeaponDef[] = [...RAW_WEAPONS].sort((x, y) => TYPE_SEQ.indexOf(x.type) - TYPE_SEQ.indexOf(y.type) || x.tier - y.tier);

const ALL_LONG: GunId[] = ['ar', 'dmr', 'sr', 'mg'];
export const ATTACH_ITEMS: AttachDef[] = [
  { id: 'reddot', slot: 'attach', tier: 1, name: 'ドットサイト', year: '1975年', origin: 'スウェーデン', fits: ['hg', 'smg', 'sg', 'ar'],
    effect: '近・中の命中が上がる', acc: [1.15, 1.08, 1],
    history: 'のぞくと赤い点が見え、点を敵に重ねるだけで狙える照準器。1975年にスウェーデンのエイムポイント社が実用化した。アメリカ軍もM68として採用し、小銃の標準装備になった。' },
  { id: 'foregrip', slot: 'attach', tier: 1, name: 'フォアグリップ', year: '2000年代', origin: '—', fits: ['smg', 'sg', 'ar', 'mg'],
    effect: '反動が抑えられ、連射と命中が少し上がる', acc: [1.05, 1.05, 1.05], rof: 1.08,
    history: '銃の前の方に付ける握り。銃にレールを付けて部品を足す仕組みが広まった2000年代に一般的になった。しっかり押さえられるので、連射しても銃口がぶれにくい。' },
  { id: 'bipod', slot: 'attach', tier: 1, name: '二脚（バイポッド）', year: '第一次世界大戦ごろ', origin: '—', fits: ['dmr', 'sr', 'mg'],
    effect: '中・遠の命中が上がる。少し足が遅くなる', acc: [1, 1.1, 1.15], speed: 0.93,
    history: '銃を地面に立てて支える2本の脚。第一次世界大戦のころから軽機関銃に付けられた。体で支えるより揺れず、遠くの的を狙いやすい。' },
  { id: 'acog', slot: 'attach', tier: 2, name: 'ACOG', year: '1987年', origin: 'アメリカ', fits: ['ar', 'dmr', 'mg'],
    effect: '中・遠の命中が大きく上がる。近いと少し狙いにくい', acc: [0.92, 1.15, 1.25],
    history: 'トリジコン社の4倍の倍率スコープ。照準の光に放射性のトリチウムと光ファイバーを使い、電池がいらない。アメリカ海兵隊がRCOとして採用し、イラクやアフガニスタンで広く使われた。' },
  { id: 'suppressor', slot: 'attach', tier: 2, name: 'サプレッサー', year: '1909年', origin: 'アメリカ', fits: ['hg', 'smg', 'ar', 'dmr', 'sr'],
    effect: '敵に位置がばれにくく、狙われにくい。威力が少し下がる', stealth: 0.8, dmg: 0.95,
    history: 'ハイラム・パーシー・マキシムが1909年に特許を取った「マキシム・サイレンサー」が始まり。銃声を完全には消せないが、音と発射炎を抑えて撃った位置を分かりにくくする。' },
  { id: 'extmag', slot: 'attach', tier: 2, name: '拡張マガジン', year: '—', origin: '—', fits: ['hg', 'smg', 'ar', 'dmr'],
    effect: '弾倉1本の弾が1.5倍。重さは1.4倍、リロードが少し遅い', magMul: 1.5, magWeightMul: 1.4, reload: 1.15,
    history: '標準より多く弾が入る長い弾倉。リロードの回数が減る一方で、重く、長さのぶん交換に手間取る。' },
  { id: 'thermal', slot: 'attach', tier: 3, name: 'サーマルスコープ', year: '1990年代', origin: '各国', fits: ALL_LONG, rare: true,
    effect: '熱で敵を見つける。どの距離でも命中が上がり、陰の敵にも当たる', acc: [1.1, 1.2, 1.25], seeCover: true,
    history: '物が出す熱（赤外線）を映像にする照準器。暗闇や煙の中、草むらに隠れた人も熱で浮かび上がる。高価で、軍でも一部の部隊にしか配られない。' },
];

export const ARMOR_ITEMS: ArmorDef[] = [
  { id: 'soft_vest', slot: 'armor', tier: 1, name: '軽量ベスト', year: '1970年代', origin: 'アメリカ', taken: 0.85, speed: 1,
    history: '1965年にデュポン社のステファニー・クオレクが発明した繊維「ケブラー」を重ねたベスト。1970年代にアメリカの警察で広まり、拳銃弾を止める。軽くて動きやすい。' },
  { id: 'plate_vest', slot: 'armor', tier: 2, name: '防弾ベスト', year: '1990年代', origin: 'アメリカ', taken: 0.72, speed: 0.92,
    history: '柔らかい防弾繊維に、胸と背中の硬い板（防弾プレート）を足したベスト。小銃の弾にも耐えられるが、そのぶん重い。' },
  { id: 'plate_carrier', slot: 'armor', tier: 3, name: 'プレートキャリア', year: '2000年代', origin: 'アメリカ', taken: 0.62, speed: 0.85,
    history: 'セラミック製の防弾プレートを入れて運ぶための装備。イラクやアフガニスタンでの戦いで広まった。表面のベルトに弾倉や無線機を付けられる。' },
  { id: 'heavy_armor', slot: 'armor', tier: 3, name: '重装アーマー', year: '2000年代', origin: 'アメリカ', taken: 0.5, speed: 0.72,
    history: '首・肩・脇・腰まで覆う全身型の防弾装備。アメリカ軍のIOTVのように守れる範囲が広い反面、重さは15kgを超え、長く走るのはつらい。' },
  { id: 'uhmwpe', slot: 'armor', tier: 3, name: '超高分子ポリエチレン板', year: '2010年代', origin: 'オランダほか', taken: 0.62, speed: 0.98, rare: true,
    history: '超高分子量ポリエチレンの繊維を固めた防弾板。鋼鉄の何倍も強い繊維で、セラミック板より軽く水に浮くほど。値段が高く、なかなか手に入らない。' },
  { id: 'graphene', slot: 'armor', tier: 4, name: 'グラフェン複合アーマー（試作）', year: '研究中', origin: '各国の研究所', taken: 0.5, speed: 0.95, rare: true,
    history: '炭素原子が一枚の網のように並んだ素材「グラフェン」を使う、研究段階の防弾素材。薄く軽いのに非常に硬いと期待されている。どこかの研究所から流れてきた試作品。' },
];

export const PACK_ITEMS: PackDef[] = [
  { id: 'pack_s', slot: 'pack', tier: 1, name: '小型パック', year: '—', origin: '—', capacity: 60, speed: 1,
    history: '日帰りの行動向けの小さなかばん。最低限の弾と水しか入らないが、体の動きを邪魔しない。' },
  { id: 'pack_m', slot: 'pack', tier: 1, name: 'アサルトパック', year: '—', origin: '—', capacity: 100, speed: 0.97,
    history: '1〜2日の作戦に使う中くらいのかばん。多くの兵士がふだん背負っている大きさ。' },
  { id: 'alice', slot: 'pack', tier: 2, name: 'ALICEパック', year: '1973年', origin: 'アメリカ', capacity: 140, speed: 0.92,
    history: 'アメリカ軍が1973年に採用した、金属の枠に布の袋を付けた大型かばん。部品を付け替えられる仕組みで、約30年使われた。' },
  { id: 'molle_ruck', slot: 'pack', tier: 3, name: 'MOLLE大型ラック', year: '1997年', origin: 'アメリカ', capacity: 180, speed: 0.86,
    history: 'ALICEの後を継いだアメリカ軍の装備の仕組み「MOLLE」の大型ラック。帯状のテープに袋をいくつも付けられ、長い遠征の荷物を運べる。' },
];

export const ITEMS: ItemDef[] = [...WEAPON_ITEMS, ...ATTACH_ITEMS, ...ARMOR_ITEMS, ...PACK_ITEMS];
export const ITEM: Record<string, ItemDef> = Object.fromEntries(ITEMS.map((i) => [i.id, i]));
export const NO_ARMOR: ArmorDef = { id: 'none', slot: 'armor', tier: 0, name: 'なし', year: '', origin: '', taken: 1, speed: 1, history: '' };
export const NO_PACK: PackDef = { id: 'none', slot: 'pack', tier: 0, name: 'なし', year: '', origin: '', capacity: 30, speed: 1, history: '' };
/** 予備の拳銃（主武器が拳銃でない隊員は全員これを持つ） */
export const SIDEARM = 'm1911';

export interface Gear {
  weapon?: string;
  attach?: string;
  armor?: string;
  pack?: string;
}

export const weaponOf = (m: Merc): WeaponDef => (m.gear?.weapon ? (ITEM[m.gear.weapon] as WeaponDef) : (ITEM.ak47 as WeaponDef));
export const hasWeapon = (m: Merc) => !!m.gear?.weapon;
export const armorOf = (m: Merc): ArmorDef => (m.gear?.armor ? (ITEM[m.gear.armor] as ArmorDef) : NO_ARMOR);
export const packOf = (m: Merc): PackDef => (m.gear?.pack ? (ITEM[m.gear.pack] as PackDef) : NO_PACK);
export const attachOf = (m: Merc): AttachDef | null => (m.gear?.attach ? (ITEM[m.gear.attach] as AttachDef) : null);
export const fitsWeapon = (a: AttachDef, type: GunId) => a.fits.includes(type);

/** 主武器の弾倉（アタッチメントで弾数・重さが変わる） */
export interface MagSpec {
  type: GunId;
  mag: number;
  magWeight: number;
}
export function magSpecOf(m: Merc): MagSpec {
  const type = weaponOf(m).type;
  const a = attachOf(m);
  const g = GUNS[type];
  return { type, mag: Math.round(g.mag * (a?.magMul ?? 1)), magWeight: Math.round(g.magWeight * (a?.magWeightMul ?? 1)) };
}

// ───────── 製造 ─────────

export function craftCost(i: ItemDef): Partial<Resources> {
  const t = i.tier;
  if (i.slot === 'pack') return { funds: 80 * t, steel: 20 * t };
  if (i.slot === 'attach') return { funds: 100 * t, steel: 20 * t, electronics: t >= 2 ? 15 * t : 0 };
  if (i.slot === 'armor') return { funds: 150 * t, steel: 60 * t, electronics: t >= 3 ? 10 * t : 0 };
  return { funds: [0, 150, 300, 600, 1000][t], steel: [0, 60, 120, 200, 300][t], electronics: [0, 0, 10, 30, 60][t] };
}

/** 製造に必要な兵器工廠のレベル */
export const craftLevel = (i: ItemDef) => (i.slot === 'pack' ? Math.max(1, i.tier - 1) : i.tier);

export function craftBlocker(s: GameState, id: string): string | null {
  const i = ITEM[id];
  if (!i) return 'ない装備';
  if (i.rare) return '製造できない（任務の報酬で手に入る）';
  const lv = levelOf(s, 'arsenal');
  if (lv < craftLevel(i)) return `兵器工廠 Lv${craftLevel(i)} が必要`;
  for (const [k, v] of Object.entries(craftCost(i))) if ((s.resources[k as keyof Resources] ?? 0) < (v as number)) return '資源が足りない';
  return null;
}

export function craft(prev: GameState, id: string): { ok: true; state: GameState } | { ok: false; reason: string } {
  const why = craftBlocker(prev, id);
  if (why) return { ok: false, reason: why };
  const s = structuredClone(prev);
  for (const [k, v] of Object.entries(craftCost(ITEM[id]))) s.resources[k as keyof Resources] -= v as number;
  addItem(s, id, 1);
  return { ok: true, state: s };
}

/** 解体で戻る資源（製造の材料の半分。資金は戻らない） */
export function scrapValue(i: ItemDef): Partial<Resources> {
  const c = craftCost(i);
  return { steel: Math.floor((c.steel ?? 0) / 2), electronics: Math.floor((c.electronics ?? 0) / 2) };
}

export function scrap(prev: GameState, id: string): { ok: true; state: GameState } | { ok: false; reason: string } {
  if ((prev.armory[id] ?? 0) <= 0) return { ok: false, reason: '倉庫に在庫がない' };
  const s = structuredClone(prev);
  s.armory[id] -= 1;
  for (const [k, v] of Object.entries(scrapValue(ITEM[id]))) s.resources[k as keyof Resources] = (s.resources[k as keyof Resources] ?? 0) + (v as number);
  return { ok: true, state: s };
}

export function addItem(s: GameState, id: string, n: number) {
  s.armory[id] = (s.armory[id] ?? 0) + n;
  if (!s.codex.includes(id)) s.codex.push(id);
}

// ───────── 装備の付け外し ─────────

export function equip(prev: GameState, mercId: number, slot: Slot, id: string | null): { ok: true; state: GameState } | { ok: false; reason: string } {
  const s = structuredClone(prev);
  const m = s.mercs.find((x) => x.id === mercId);
  if (!m) return { ok: false, reason: '傭兵がいない' };
  if (id && (s.armory[id] ?? 0) <= 0) return { ok: false, reason: '倉庫に在庫がない' };
  if (id && ITEM[id]?.slot !== slot) return { ok: false, reason: '付けられない' };
  if (id && slot === 'attach' && !fitsWeapon(ITEM[id] as AttachDef, weaponOf(m).type)) return { ok: false, reason: 'この武器には付けられない' };
  const cur = m.gear?.[slot];
  if (cur) s.armory[cur] = (s.armory[cur] ?? 0) + 1;
  if (id) s.armory[id] -= 1;
  m.gear = { ...(m.gear ?? {}), [slot]: id ?? undefined };
  // 武器を替えて合わなくなったアタッチメントは倉庫に戻す
  const att = attachOf(m);
  if (att && !fitsWeapon(att, weaponOf(m).type)) {
    s.armory[att.id] = (s.armory[att.id] ?? 0) + 1;
    m.gear.attach = undefined;
  }
  return { ok: true, state: s };
}

/** 傭兵が抜けたり死んだりしたとき、付けていた装備をどうするか（死亡なら失う） */
export function returnGear(s: GameState, m: Merc) {
  for (const id of Object.values(m.gear ?? {})) if (id) s.armory[id] = (s.armory[id] ?? 0) + 1;
  m.gear = {};
}

// ───────── 最初の装備と、古いセーブの引き継ぎ ─────────

const START_WEAPONS = ['ak47', 'm60', 'mosin', 'm870', 'uzi', 'ak47'];

export function equipDefaults(s: GameState) {
  s.armory = s.armory ?? {};
  s.codex = s.codex ?? [];
  s.mercs.forEach((m, i) => {
    if (m.gear?.weapon) return;
    m.gear = { weapon: START_WEAPONS[i % START_WEAPONS.length], armor: i < 4 ? 'soft_vest' : undefined, pack: 'pack_m' };
    for (const id of Object.values(m.gear)) if (id && !s.codex.includes(id)) s.codex.push(id);
  });
  addItem(s, 'pack_s', 2);
  addItem(s, 'ak47', 1);
  addItem(s, 'm14', 1);
  addItem(s, 'm79', 1);
  addItem(s, 'reddot', 1);
  addItem(s, 'bipod', 1);
  if (!s.codex.includes(SIDEARM)) s.codex.push(SIDEARM);
}

/** 任務の報酬で手に入る装備（★が高いほど良いもの。たまにレア防具） */
export function rewardItem(stars: number, roll: number, pick: <T>(a: T[]) => T): string | null {
  if (roll > 0.35 + stars * 0.08) return null;
  if (stars >= 3 && roll < 0.06) return pick(ITEMS.filter((a) => a.rare && a.tier <= stars)).id;
  const maxTier = Math.min(4, 1 + Math.floor(stars / 2));
  return pick(ITEMS.filter((i) => !i.rare && i.tier <= maxTier && i.tier >= Math.max(1, maxTier - 1))).id;
}
