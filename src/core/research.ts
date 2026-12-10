import { CHAR, type Position } from './characters';
import { levelOf } from './game';
import { ARMOR_ITEMS, ATTACH_ITEMS, PACK_ITEMS, WEAPON_ITEMS, addItem, type ItemDef } from './ops/equipment';
import type { GunId } from './ops/gear';
import type { GameState, Resources } from './types';

/**
 * 研究（装備のガチャ）。資源を入れて、ランダムに装備を1つ手に入れる。
 * - 入れる量（少なめ・ふつう・たっぷり）で、★の高いものが出やすくなる
 * - 副官の立ち位置で、出やすい武器の種類が変わる
 * - 出せる★の上限は兵器工廠のレベル＋1
 */

export type ResearchSize = 's' | 'm' | 'l';

export interface SizeDef {
  id: ResearchSize;
  name: string;
  cost: Partial<Resources>;
  /** ★1〜4 の出やすさ（%） */
  tiers: [number, number, number, number];
}

export const SIZES: SizeDef[] = [
  { id: 's', name: '少なめ', cost: { funds: 150, steel: 60 }, tiers: [75, 22, 3, 0] },
  { id: 'm', name: 'ふつう', cost: { funds: 400, steel: 150, electronics: 10 }, tiers: [35, 45, 17, 3] },
  { id: 'l', name: 'たっぷり', cost: { funds: 1000, steel: 300, electronics: 40 }, tiers: [10, 35, 40, 15] },
];
export const SIZE = Object.fromEntries(SIZES.map((x) => [x.id, x])) as Record<ResearchSize, SizeDef>;

/** 何が出るか（%） */
export const SLOT_RATE = { weapon: 55, attach: 20, armor: 15, pack: 10 };

/** 副官の立ち位置で出やすくなる武器（重みが4倍） */
export const FAVORED: Record<Position, GunId[]> = {
  front: ['smg', 'sg'],
  mid: ['ar', 'gl'],
  back: ['sr', 'dmr', 'mg'],
};
const FAVOR_MUL = 4;
/** 拳銃は出にくい */
const BASE_WEIGHT: Record<GunId, number> = { hg: 0.5, smg: 1, sg: 1, ar: 1, dmr: 1, mg: 1, gl: 1, sr: 1 };

export const tierCap = (s: GameState) => Math.min(4, levelOf(s, 'arsenal') + 1);

/** 副官の立ち位置（いなければ null） */
export function adjutantPosition(s: GameState): Position | null {
  const m = s.mercs.find((x) => x.id === s.adjutant);
  return m?.charId && CHAR[m.charId] ? CHAR[m.charId].position : null;
}

/** 兵器工廠のレベルで上限を超える分を、上限の★にまとめた出やすさ（%） */
export function tierRates(s: GameState, size: ResearchSize): number[] {
  const cap = tierCap(s);
  const t = [...SIZE[size].tiers];
  for (let i = 3; i >= cap; i--) {
    t[cap - 1] += t[i];
    t[i] = 0;
  }
  return t;
}

/** 武器の種類ごとの出やすさ（武器が出たときの中での割合、0〜1） */
export function gunRates(s: GameState): Record<GunId, number> {
  const pos = adjutantPosition(s);
  const w = { ...BASE_WEIGHT };
  if (pos) for (const g of FAVORED[pos]) w[g] *= FAVOR_MUL;
  const sum = Object.values(w).reduce((a, b) => a + b, 0);
  return Object.fromEntries(Object.entries(w).map(([k, v]) => [k, v / sum])) as Record<GunId, number>;
}

export function researchBlocker(s: GameState, size: ResearchSize): string | null {
  for (const [k, v] of Object.entries(SIZE[size].cost)) {
    if ((s.resources[k as keyof Resources] ?? 0) < (v as number)) return '資源が足りない';
  }
  return null;
}

function pickWeighted<T extends string>(rates: Record<T, number>, x: number): T {
  const keys = Object.keys(rates) as T[];
  const sum = keys.reduce((a, k) => a + rates[k], 0);
  let acc = 0;
  for (const k of keys) {
    acc += rates[k] / sum;
    if (x < acc) return k;
  }
  return keys[keys.length - 1];
}

/** 乱数 r（0〜1 を4つ）から、出る装備を決める */
export function rollItem(s: GameState, size: ResearchSize, r: [number, number, number, number]): ItemDef {
  const rates = tierRates(s, size);
  let tier = 1 + rates.findIndex((_, i) => r[0] * 100 < rates.slice(0, i + 1).reduce((a, b) => a + b, 0));
  if (tier < 1) tier = 1;
  const slot = pickWeighted(SLOT_RATE, r[1]);
  let pool: ItemDef[];
  if (slot === 'weapon') {
    const gun = pickWeighted(gunRates(s), r[2]);
    pool = WEAPON_ITEMS.filter((w) => w.type === gun && !w.rare);
  } else {
    pool = (slot === 'attach' ? ATTACH_ITEMS : slot === 'armor' ? ARMOR_ITEMS : PACK_ITEMS).filter((i) => !i.rare);
  }
  // その★のものがなければ、1つずつ下げる
  for (let t = tier; t >= 1; t--) {
    const at = pool.filter((i) => i.tier === t);
    if (at.length) return at[Math.min(at.length - 1, Math.floor(r[3] * at.length))];
  }
  const low = [...pool].sort((a, b) => a.tier - b.tier);
  return low[0];
}

export function research(
  prev: GameState,
  size: ResearchSize,
  r: [number, number, number, number],
): { ok: false; reason: string } | { ok: true; state: GameState; item: ItemDef; isNew: boolean } {
  const why = researchBlocker(prev, size);
  if (why) return { ok: false, reason: why };
  const s = structuredClone(prev);
  for (const [k, v] of Object.entries(SIZE[size].cost)) s.resources[k as keyof Resources] -= v as number;
  const item = rollItem(s, size, r);
  const isNew = !s.codex.includes(item.id);
  addItem(s, item.id, 1);
  s.noticeSeq += 1;
  s.notices = [...s.notices, { id: s.noticeSeq, at: s.lastTick, text: `研究：${item.name}（★${item.tier}）${isNew ? '・新しい' : ''}` }].slice(-20);
  return { ok: true, state: s, item, isNew };
}
