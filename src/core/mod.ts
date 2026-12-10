import type { Merc } from './people';
import type { GameState } from './types';

/**
 * 改造（ニケのオーバーロードを参考）。
 * - 隊員が持っている武器を、その隊員の専用にする。外せなくなる代わりに、追加の能力が最大3行ランダムで付く
 * - 値は15段階。低い段階ほど出やすい（1〜5：60%、6〜10：35%、11〜15：5%）
 * - 改造パーツ（襲撃でしか手に入らない）で振り直せる。気に入った行は固定でき、固定するほど1回が高い
 * - 戦死すると、武器ごと失う
 */

export type ModStat = 'dmg' | 'acc' | 'rof' | 'reload' | 'speed' | 'far' | 'taken';
export const MOD_STATS: ModStat[] = ['dmg', 'acc', 'rof', 'reload', 'speed', 'far', 'taken'];
export const MOD_NAME: Record<ModStat, string> = {
  dmg: '威力', acc: '命中', rof: '連射', reload: 'リロード', speed: '足の速さ', far: '遠くの命中', taken: '受けるダメージ',
};
/** 1段階あたりの効き（%） */
export const MOD_STEP: Record<ModStat, number> = { dmg: 1.5, acc: 1.2, rof: 1.2, reload: 2, speed: 2, far: 2, taken: 1 };

export interface ModLine {
  stat: ModStat;
  tier: number;
  locked: boolean;
}

export interface WeaponMod {
  /** 改造した武器の id（この武器を持っている間だけ効く） */
  weapon: string;
  lines: ModLine[];
}

export const MOD_COST = 2;
/** 振り直し：1 ＋ 固定した行の数 */
export const rerollCost = (mod: WeaponMod) => 1 + mod.lines.filter((l) => l.locked).length;
/** 2行目・3行目が付く確率 */
const LINE_CHANCE = [1, 0.5, 0.3];

export function modText(l: ModLine): string {
  const v = Math.round(l.tier * MOD_STEP[l.stat] * 10) / 10;
  if (l.stat === 'taken') return `${MOD_NAME[l.stat]} −${v}%`;
  if (l.stat === 'reload') return `${MOD_NAME[l.stat]} ${v}%速い`;
  return `${MOD_NAME[l.stat]} +${v}%`;
}

/** 段階を決める（x は 0〜1） */
export function rollTier(x: number, y: number): number {
  const band = x < 0.6 ? 0 : x < 0.95 ? 1 : 2;
  return band * 5 + 1 + Math.min(4, Math.floor(y * 5));
}

/** 行を作り直す（固定した行は残す）。rand は 0〜1 を返す */
export function rollLines(keep: ModLine[], rand: () => number): ModLine[] {
  const out: ModLine[] = [];
  for (let i = 0; i < 3; i++) {
    const old = keep[i];
    if (old?.locked) {
      out.push(old);
      continue;
    }
    if (rand() >= LINE_CHANCE[i]) continue;
    const taken = new Set([...out.map((l) => l.stat), ...keep.filter((l) => l.locked).map((l) => l.stat)]);
    const free = MOD_STATS.filter((s) => !taken.has(s));
    if (!free.length) continue;
    out.push({ stat: free[Math.min(free.length - 1, Math.floor(rand() * free.length))], tier: rollTier(rand(), rand()), locked: false });
  }
  return out;
}

/** 今の武器が改造済みか */
export const modOf = (m: Merc): WeaponMod | null => (m.mod && m.gear?.weapon === m.mod.weapon ? m.mod : null);

export function modBlocker(s: GameState, mercId: number): string | null {
  const m = s.mercs.find((x) => x.id === mercId);
  if (!m?.gear?.weapon) return '武器を持っていない';
  if (modOf(m)) return 'もう改造してある';
  if (s.resources.parts < MOD_COST) return `改造パーツが${MOD_COST}つ要る`;
  return null;
}

/** 改造する：今の武器を専用にして、行を作る */
export function applyMod(prev: GameState, mercId: number, rand: () => number): { ok: false; reason: string } | { ok: true; state: GameState } {
  const why = modBlocker(prev, mercId);
  if (why) return { ok: false, reason: why };
  const s = structuredClone(prev);
  const m = s.mercs.find((x) => x.id === mercId)!;
  s.resources.parts -= MOD_COST;
  m.mod = { weapon: m.gear!.weapon!, lines: rollLines([], rand) };
  return { ok: true, state: s };
}

export function rerollBlocker(s: GameState, mercId: number): string | null {
  const m = s.mercs.find((x) => x.id === mercId);
  const mod = m && modOf(m);
  if (!mod) return '改造していない';
  if (mod.lines.length && mod.lines.every((l) => l.locked)) return '全部の行を固定している';
  if (s.resources.parts < rerollCost(mod)) return '改造パーツが足りない';
  return null;
}

export function reroll(prev: GameState, mercId: number, rand: () => number): { ok: false; reason: string } | { ok: true; state: GameState } {
  const why = rerollBlocker(prev, mercId);
  if (why) return { ok: false, reason: why };
  const s = structuredClone(prev);
  const m = s.mercs.find((x) => x.id === mercId)!;
  s.resources.parts -= rerollCost(m.mod!);
  m.mod!.lines = rollLines(m.mod!.lines, rand);
  return { ok: true, state: s };
}

export function toggleLock(prev: GameState, mercId: number, i: number): GameState {
  const s = structuredClone(prev);
  const m = s.mercs.find((x) => x.id === mercId);
  const l = m?.mod?.lines[i];
  if (l) l.locked = !l.locked;
  return s;
}

/** 戦いに入れる倍率 */
export function modMul(m: Merc) {
  const mod = modOf(m);
  const v = (stat: ModStat) => (mod?.lines.filter((l) => l.stat === stat).reduce((a, l) => a + l.tier * MOD_STEP[stat], 0) ?? 0) / 100;
  return {
    dmg: 1 + v('dmg'),
    acc: 1 + v('acc'),
    rof: 1 + v('rof'),
    reload: 1 - v('reload'),
    speed: 1 + v('speed'),
    far: 1 + v('far'),
    taken: 1 - v('taken'),
  };
}
