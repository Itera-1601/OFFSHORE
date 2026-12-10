import weaponData from '../../data/weapons.json';
import type { GameState, Resources } from '../types';
import type { Merc } from '../people';
import { levelOf } from '../game';
import { CHAR } from '../characters';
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

/** 武器のデータは src/data/weapons.json（増やすときはそこに足す） */
interface WeaponData {
  id: string;
  type: GunId;
  tier: number;
  name: string;
  year: string;
  origin: string;
  history: string;
  mod?: Mod;
  rare?: boolean;
}
const RAW_WEAPONS: WeaponDef[] = (weaponData as WeaponData[]).map((d) => ({ ...W(d.id, d.type, d.tier, d.name, d.year, d.origin, d.history, d.mod), rare: d.rare }));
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
  if (slot === 'weapon' && m.mod && m.gear?.weapon === m.mod.weapon) return { ok: false, reason: '改造した武器は外せない' };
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
/** キャラが最初に持ってくる銃（得意な種類の★1） */
export const START_GUN: Record<GunId, string> = { hg: 'm1911', smg: 'uzi', sg: 'm870', ar: 'ak47', dmr: 'm14', mg: 'm60', gl: 'm79', sr: 'mosin' };

export function equipDefaults(s: GameState) {
  s.armory = s.armory ?? {};
  s.codex = s.codex ?? [];
  s.mercs.forEach((m, i) => {
    if (m.gear?.weapon) return;
    const gun = m.charId && CHAR[m.charId] ? START_GUN[CHAR[m.charId].gun] : START_WEAPONS[i % START_WEAPONS.length];
    m.gear = { weapon: gun, armor: i < 4 ? 'soft_vest' : undefined, pack: 'pack_m' };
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
