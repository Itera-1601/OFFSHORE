import { levelOf } from './game';
import type { GunId } from './ops/gear';
import type { GameState, Resources } from './types';

/**
 * 防衛兵器と設備（襲撃のときだけ使う）。
 * - 兵器：持ち場の隊員が1人付いて撃つ。付いた人は自分の銃を撃たない。威力は付く人のランクにあまり左右されない。倉庫の弾をたくさん使う
 * - 設備：置くだけ。土嚢（守り）・鉄条網（足止め）・地雷（使い捨て）・サーチライト（夜の視界）
 * - 研究で手に入れ、同じものを素材に改修（★0〜5）。★5になった一部は上位のものに更新でき、★は0に戻る
 */

export type PostId = 'pier' | 'nest' | 'roof';
export const POST_IDS: PostId[] = ['pier', 'nest', 'roof'];

export type FortKind = 'weapon' | 'device';
export type FortEffect = 'suppress' | 'area' | 'guard' | 'slow' | 'mine' | 'light';
export const EFFECT_NAME: Record<FortEffect, string> = { suppress: '制圧', area: '範囲', guard: '守り', slow: '足止め', mine: '足止め', light: '視界' };

export interface FortDef {
  id: string;
  name: string;
  kind: FortKind;
  effect: FortEffect;
  /** レア度（研究での出やすさ） */
  rarity: 1 | 2 | 3 | 4;
  /** ★5になったら更新できる先 */
  upgradeTo?: string;
  desc: string;
  // 兵器
  gun?: GunId;
  dmg?: number;
  acc?: number;
  rof?: number;
  /** 弾帯1本の発数と、持ち出す本数 */
  belt?: number;
  belts?: number;
  // 設備
  guard?: number;
  slow?: number;
  mineDmg?: number;
  light?: number;
}

export const FORTS: FortDef[] = [
  { id: 'm60_mount', name: '据え置き機銃', kind: 'weapon', effect: 'suppress', rarity: 1, upgradeTo: 'm2_hmg', gun: 'mg', dmg: 0.8, acc: 0.62, rof: 3, belt: 100, belts: 6,
    desc: 'M60を台座に据えた機銃。弾帯でばらまく' },
  { id: 'm2_hmg', name: 'M2重機関銃', kind: 'weapon', effect: 'suppress', rarity: 3, gun: 'mg', dmg: 1.4, acc: 0.66, rof: 3, belt: 100, belts: 6,
    desc: '1933年から使われる12.7mmの重機関銃。遠くの敵もなぎ倒す' },
  { id: 'mortar60', name: '60mm迫撃砲', kind: 'weapon', effect: 'area', rarity: 2, upgradeTo: 'mortar81', gun: 'gl', dmg: 1.6, acc: 0.6, rof: 1.2, belt: 12, belts: 6,
    desc: '山なりに撃ち、上陸してきた群れをまとめて吹き飛ばす' },
  { id: 'mortar81', name: '81mm迫撃砲', kind: 'weapon', effect: 'area', rarity: 4, gun: 'gl', dmg: 2.6, acc: 0.62, rof: 1.2, belt: 12, belts: 6,
    desc: '大きな迫撃砲。一発で広い範囲を叩く' },
  { id: 'sandbag', name: '土嚢', kind: 'device', effect: 'guard', rarity: 1, upgradeTo: 'hesco', guard: 0.82, desc: 'その持ち場の隊員が受けるダメージを減らす' },
  { id: 'hesco', name: '防壁', kind: 'device', effect: 'guard', rarity: 3, guard: 0.65, desc: '砂を詰めた籠を積んだ壁。土嚢よりずっと硬い' },
  { id: 'wire', name: '鉄条網', kind: 'device', effect: 'slow', rarity: 1, upgradeTo: 'czech', slow: 0.75, desc: '上陸した敵の足を遅らせる' },
  { id: 'czech', name: '対戦車障害物', kind: 'device', effect: 'slow', rarity: 3, slow: 0.55, desc: '鉄骨を組んだ障害物。敵の足を大きく遅らせる' },
  { id: 'mine', name: '地雷', kind: 'device', effect: 'mine', rarity: 2, mineDmg: 70, desc: '持ち場の手前で爆発する。使い捨て（使った分はなくなる）' },
  { id: 'light', name: 'サーチライト', kind: 'device', effect: 'light', rarity: 2, upgradeTo: 'flare', light: 1, desc: '襲撃は夜。ないと全員の命中が下がる' },
  { id: 'flare', name: '照明弾', kind: 'device', effect: 'light', rarity: 4, light: 1.12, desc: '空から照らし、昼より見やすくする' },
];
export const FORT = Object.fromEntries(FORTS.map((f) => [f.id, f])) as Record<string, FortDef>;

export const STAR_MAX = 5;
/** 夜の命中（サーチライトがないとき） */
export const NIGHT_ACC = 0.85;
/** 設備の枠（持ち場ごと）。鋼材で増やせる */
export const BASE_DEVICE_SLOTS = 2;
export const MAX_DEVICE_SLOTS = 4;
export const slotCost = (extra: number) => ({ steel: 300 * (extra + 1) });

export interface OwnedFort {
  uid: number;
  id: string;
  /** 改修の★（0〜5） */
  star: number;
}

export interface PostSetup {
  weapon: number | null;
  devices: number[];
  extra: number;
}

export const emptyPosts = (): Record<PostId, PostSetup> => ({
  pier: { weapon: null, devices: [], extra: 0 },
  nest: { weapon: null, devices: [], extra: 0 },
  roof: { weapon: null, devices: [], extra: 0 },
});

export const deviceSlots = (s: GameState, post: PostId) => BASE_DEVICE_SLOTS + (s.posts[post]?.extra ?? 0);

// ───────── 改修した値 ─────────

/** 兵器の威力（★1つで +8%） */
export const weaponDmg = (f: OwnedFort) => (FORT[f.id].dmg ?? 1) * (1 + 0.08 * f.star);
/** 土嚢・防壁（★1つで受けるダメージがさらに 0.02 減る） */
export const guardOf = (f: OwnedFort) => Math.max(0.4, (FORT[f.id].guard ?? 1) - 0.02 * f.star);
/** 鉄条網（★1つで 0.03 ずつ遅くなる） */
export const slowOf = (f: OwnedFort) => Math.max(0.35, (FORT[f.id].slow ?? 1) - 0.03 * f.star);
/** 地雷（★1つで +10%） */
export const mineDmgOf = (f: OwnedFort) => (FORT[f.id].mineDmg ?? 0) * (1 + 0.1 * f.star);
/** 照らす（★1つで +2%） */
export const lightOf = (f: OwnedFort) => (FORT[f.id].light ?? 1) + 0.02 * f.star;

/** 一行で */
export function fortStats(f: OwnedFort): string {
  const d = FORT[f.id];
  if (d.kind === 'weapon') return `威力×${weaponDmg(f).toFixed(2)}・弾帯${d.belt}発×${d.belts}本`;
  if (d.effect === 'guard') return `受けるダメージ×${guardOf(f).toFixed(2)}`;
  if (d.effect === 'slow') return `敵の足×${slowOf(f).toFixed(2)}`;
  if (d.effect === 'mine') return `爆発 ${Math.round(mineDmgOf(f))}`;
  return `夜の命中×${lightOf(f).toFixed(2)}（ないと×${NIGHT_ACC}）`;
}

// ───────── 研究 ─────────

export type FortResearch = 'device' | 'weapon';
export const FORT_RESEARCH: Record<FortResearch, { name: string; cost: Partial<Resources>; note: string }> = {
  device: { name: '設備の研究', cost: { funds: 200, steel: 300 }, note: '鋼材を多く入れる→設備が出る' },
  weapon: { name: '兵器の研究', cost: { funds: 300, steel: 150, ammo: 600 }, note: '弾薬を多く入れる→兵器が出る' },
};
/** ★1〜4 の出やすさ（%）。上限は兵器工廠のレベル＋1 */
export const FORT_TIERS = [60, 30, 9, 1];

export function fortTierRates(s: GameState): number[] {
  const cap = Math.min(4, levelOf(s, 'arsenal') + 1);
  const t = [...FORT_TIERS];
  for (let i = 3; i >= cap; i--) {
    t[cap - 1] += t[i];
    t[i] = 0;
  }
  return t;
}

export function fortResearchBlocker(s: GameState, kind: FortResearch): string | null {
  for (const [k, v] of Object.entries(FORT_RESEARCH[kind].cost)) if ((s.resources[k as keyof Resources] ?? 0) < (v as number)) return '資源が足りない';
  return null;
}

export function rollFort(s: GameState, kind: FortResearch, x: number, y: number): FortDef {
  const rates = fortTierRates(s);
  let tier = 1;
  let acc = 0;
  for (let i = 0; i < 4; i++) {
    acc += rates[i];
    if (x * 100 < acc) {
      tier = i + 1;
      break;
    }
  }
  const pool = FORTS.filter((f) => f.kind === kind);
  for (let t = tier; t >= 1; t--) {
    const at = pool.filter((f) => f.rarity === t);
    if (at.length) return at[Math.min(at.length - 1, Math.floor(y * at.length))];
  }
  return pool[0];
}

function note(s: GameState, text: string) {
  s.noticeSeq += 1;
  s.notices = [...s.notices, { id: s.noticeSeq, at: s.lastTick, text }].slice(-20);
}

export function addFort(s: GameState, id: string, star = 0): OwnedFort {
  s.fortSeq += 1;
  const f = { uid: s.fortSeq, id, star };
  s.forts.push(f);
  return f;
}

export function researchFort(prev: GameState, kind: FortResearch, x: number, y: number):
  { ok: false; reason: string } | { ok: true; state: GameState; fort: OwnedFort } {
  const why = fortResearchBlocker(prev, kind);
  if (why) return { ok: false, reason: why };
  const s = structuredClone(prev);
  for (const [k, v] of Object.entries(FORT_RESEARCH[kind].cost)) s.resources[k as keyof Resources] -= v as number;
  const d = rollFort(s, kind, x, y);
  const f = addFort(s, d.id);
  note(s, `研究：${d.name}（★${d.rarity}）`);
  return { ok: true, state: s, fort: f };
}

// ───────── 置く ─────────

/** どこかの持ち場に置いてあるか */
export function placedAt(s: GameState, uid: number): PostId | null {
  for (const p of POST_IDS) if (s.posts[p].weapon === uid || s.posts[p].devices.includes(uid)) return p;
  return null;
}

/** 兵器の枠に置く（null で外す） */
export function setWeapon(prev: GameState, post: PostId, uid: number | null): GameState {
  const s = structuredClone(prev);
  if (uid !== null) {
    const f = s.forts.find((x) => x.uid === uid);
    if (!f || FORT[f.id].kind !== 'weapon') return prev;
    for (const p of POST_IDS) {
      if (s.posts[p].weapon === uid) s.posts[p].weapon = null;
    }
  }
  s.posts[post].weapon = uid;
  return s;
}

/** 設備の枠 i に置く（null で外す） */
export function setDevice(prev: GameState, post: PostId, i: number, uid: number | null): GameState {
  if (i >= deviceSlots(prev, post)) return prev;
  const s = structuredClone(prev);
  if (uid !== null) {
    const f = s.forts.find((x) => x.uid === uid);
    if (!f || FORT[f.id].kind !== 'device') return prev;
    for (const p of POST_IDS) s.posts[p].devices = s.posts[p].devices.filter((x) => x !== uid);
  }
  const list = [...s.posts[post].devices];
  if (uid === null) list.splice(i, 1);
  else if (i < list.length) list[i] = uid;
  else list.push(uid);
  s.posts[post].devices = list.slice(0, deviceSlots(s, post));
  return s;
}

/** 設備の枠を1つ増やす（鋼材） */
export function expandSlots(prev: GameState, post: PostId): { ok: false; reason: string } | { ok: true; state: GameState } {
  const extra = prev.posts[post].extra;
  if (BASE_DEVICE_SLOTS + extra >= MAX_DEVICE_SLOTS) return { ok: false, reason: 'これ以上増やせない' };
  const cost = slotCost(extra);
  if (prev.resources.steel < cost.steel) return { ok: false, reason: '鋼材が足りない' };
  const s = structuredClone(prev);
  s.resources.steel -= cost.steel;
  s.posts[post].extra += 1;
  return { ok: true, state: s };
}

// ───────── 改修・更新・解体 ─────────

export const improveCost = (f: OwnedFort) => ({ steel: 60 * (f.star + 1) });
export const UPGRADE_COST = { steel: 400, parts: 2 };

/** 素材にできる同じもの（置いていない、★の低いもの） */
export function materialFor(s: GameState, uid: number): OwnedFort | null {
  const f = s.forts.find((x) => x.uid === uid);
  if (!f) return null;
  const same = s.forts.filter((x) => x.id === f.id && x.uid !== uid && !placedAt(s, x.uid)).sort((a, b) => a.star - b.star);
  return same[0] ?? null;
}

export function improveBlocker(s: GameState, uid: number): string | null {
  const f = s.forts.find((x) => x.uid === uid);
  if (!f) return 'ない';
  if (f.star >= STAR_MAX) return '★が最大';
  if (!materialFor(s, uid)) return `素材の${FORT[f.id].name}がもう1つ要る`;
  if (s.resources.steel < improveCost(f).steel) return '鋼材が足りない';
  return null;
}

/** 改修：同じものを1つ素材にして★を1つ上げる */
export function improve(prev: GameState, uid: number): { ok: false; reason: string } | { ok: true; state: GameState } {
  const why = improveBlocker(prev, uid);
  if (why) return { ok: false, reason: why };
  const s = structuredClone(prev);
  const f = s.forts.find((x) => x.uid === uid)!;
  const mat = materialFor(s, uid)!;
  s.resources.steel -= improveCost(f).steel;
  s.forts = s.forts.filter((x) => x.uid !== mat.uid);
  f.star += 1;
  return { ok: true, state: s };
}

export function upgradeBlocker(s: GameState, uid: number): string | null {
  const f = s.forts.find((x) => x.uid === uid);
  if (!f) return 'ない';
  if (!FORT[f.id].upgradeTo) return '更新先がない';
  if (f.star < STAR_MAX) return `★${STAR_MAX}で更新できる`;
  if (s.resources.steel < UPGRADE_COST.steel) return '鋼材が足りない';
  if (s.resources.parts < UPGRADE_COST.parts) return '改造パーツが足りない';
  return null;
}

/** 更新：★5のものを上位のものにする（★は0に戻る） */
export function upgradeFort(prev: GameState, uid: number): { ok: false; reason: string } | { ok: true; state: GameState } {
  const why = upgradeBlocker(prev, uid);
  if (why) return { ok: false, reason: why };
  const s = structuredClone(prev);
  const f = s.forts.find((x) => x.uid === uid)!;
  s.resources.steel -= UPGRADE_COST.steel;
  s.resources.parts -= UPGRADE_COST.parts;
  const from = FORT[f.id].name;
  f.id = FORT[f.id].upgradeTo!;
  f.star = 0;
  note(s, `更新：${from} → ${FORT[f.id].name}`);
  return { ok: true, state: s };
}

/** 解体：鋼材が少し戻る。置いてあれば外す */
export function scrapFort(prev: GameState, uid: number): GameState {
  const f = prev.forts.find((x) => x.uid === uid);
  if (!f) return prev;
  const s = structuredClone(prev);
  for (const p of POST_IDS) {
    if (s.posts[p].weapon === uid) s.posts[p].weapon = null;
    s.posts[p].devices = s.posts[p].devices.filter((x) => x !== uid);
  }
  s.forts = s.forts.filter((x) => x.uid !== uid);
  s.resources.steel += 50 * FORT[f.id].rarity + 20 * f.star;
  return s;
}

/** 始めに持っている防衛兵器と設備 */
export function startForts(s: GameState) {
  const mg = addFort(s, 'm60_mount');
  const bag = addFort(s, 'sandbag');
  const light = addFort(s, 'light');
  s.posts.nest.weapon = mg.uid;
  s.posts.pier.devices = [bag.uid];
  s.posts.roof.devices = [light.uid];
}
