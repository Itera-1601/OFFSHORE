import data from '../data/military.json';
import type { Resources } from './types';

export type Branch = 'infantry' | 'armor' | 'air' | 'aa';
export type AmmoKind = 'normal' | 'apfsds' | 'he' | 'at' | 'aa';
export type Gen = 'T1' | 'T2' | 'T3' | 'T4' | 'T5';
export type Loadout = Partial<Record<AmmoKind, number>>;

export interface UnitTypeDef {
  name: string;
  branch: Branch;
  kinds: AmmoKind[];
  hp: number;
  atk: number;
  range: number;
  speed: number;
  interval: number;
  load: number;
  step: number;
  costPerShot: number;
  fuel: number;
  w: number;
  h: number;
  rare?: boolean; // 弾が希少素材製（T5）
  stealth?: boolean; // 狙われにくい
}

export interface WeaponDef {
  id: string;
  name: string;
  short: string;
  type: string;
  gen: Gen;
  model: string;
  cost?: Partial<Resources>;
  timeSec?: number;
}

export const GENERATIONS = data.generations as Record<Gen, { strength: number; ammoCost: number; label: string }>;
export const BRANCH_NAME = data.branches as Record<Branch, string>;
export const COUNTER = data.counter as Record<Branch, Record<Branch, number>>;
export const AMMO = data.ammoKinds as Record<AmmoKind, { name: string; class: string; vs: Record<Branch, number> }>;
export const EMPTY_MULT = data.emptyAmmoMultiplier;
export const TYPES = data.types as Record<string, UnitTypeDef>;
export const WEAPONS = data.weapons as WeaponDef[];
export const ANALYSIS_REQ = data.analysis as Record<Gen, number>;
export const ARSENAL_LV_FOR_GEN = data.arsenalLevelForGen as Record<Gen, number>;
export const FRAGMENTS_REQUIRED = (data as unknown as { fragmentsRequired: number }).fragmentsRequired;
export interface DefenseDef extends WeaponDef {
  desc: string;
}
export const DEFENSES = (data as unknown as { defenses: DefenseDef[] }).defenses;
export const DEFENSE = Object.fromEntries(DEFENSES.map((d) => [d.id, d])) as Record<string, DefenseDef>;
export const WEAPON = Object.fromEntries([...WEAPONS, ...DEFENSES].map((w) => [w.id, w])) as Record<string, WeaponDef>;

export interface Stats {
  hp: number;
  atk: number;
  range: number;
  speed: number;
  interval: number;
  load: number;
  costPerShot: number;
  branch: Branch;
  kinds: AmmoKind[];
  fuel: number;
  rare: boolean;
  stealth: boolean;
}

/** 兵器のステータス ＝ 種類の基準値 × 世代倍率 */
export function statsOf(weaponId: string): Stats {
  const w = WEAPON[weaponId];
  const t = TYPES[w.type];
  const g = GENERATIONS[w.gen];
  return {
    hp: Math.round(t.hp * g.strength),
    atk: t.atk * g.strength,
    range: t.range,
    speed: t.speed,
    interval: t.interval,
    load: t.load,
    costPerShot: t.costPerShot * g.ammoCost,
    branch: t.branch,
    kinds: t.kinds,
    fuel: t.fuel,
    rare: !!t.rare,
    stealth: !!t.stealth,
  };
}

/** 弾の代金：通常は弾薬、T5 は希少素材 */
export function ammoSplit(weaponId: string, l: Loadout): { ammo: number; rare: number } {
  const c = loadoutCost(weaponId, l);
  return statsOf(weaponId).rare ? { ammo: 0, rare: c } : { ammo: c, rare: 0 };
}

/** 戦力の目安（1秒あたりの火力 × 耐久の平方根） */
export function powerOf(weaponId: string, hpFrac = 1): number {
  const s = statsOf(weaponId);
  return Math.round(Math.sqrt((s.atk / s.interval) * s.hp * hpFrac) * 2);
}

export const totalShots = (l: Loadout) => Object.values(l).reduce((a, b) => a + (b ?? 0), 0);

export function loadoutCost(weaponId: string, l: Loadout): number {
  return totalShots(l) * statsOf(weaponId).costPerShot;
}

/** 敵の兵種構成から弾種を自動で配分する（おまかせ） */
export function autoLoadout(weaponId: string, enemyBranches: Branch[] | null): Loadout {
  const s = statsOf(weaponId);
  const t = TYPES[WEAPON[weaponId].type];
  if (s.kinds.length === 1) return { [s.kinds[0]]: s.load };
  // 敵が見えないときは均等
  const counts: Record<Branch, number> = { infantry: 1, armor: 1, air: 1, aa: 1 };
  if (enemyBranches) {
    for (const k of Object.keys(counts) as Branch[]) counts[k] = 0;
    for (const b of enemyBranches) counts[b] += 1;
  }
  const score = (k: AmmoKind) =>
    (Object.keys(counts) as Branch[]).reduce((sum, b) => sum + counts[b] * AMMO[k].vs[b] * COUNTER[s.branch][b], 0);
  const scores = s.kinds.map(score);
  const total = scores.reduce((a, b) => a + b, 0) || 1;
  const out: Loadout = {};
  let left = s.load;
  s.kinds.forEach((k, i) => {
    const n = i === s.kinds.length - 1 ? left : Math.round(((s.load * scores[i]) / total) / t.step) * t.step;
    out[k] = Math.max(0, Math.min(left, n));
    left -= out[k]!;
  });
  return out;
}

export const fullLoadout = (weaponId: string): Loadout => autoLoadout(weaponId, null);
