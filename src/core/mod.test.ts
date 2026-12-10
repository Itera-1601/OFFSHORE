import { describe, expect, it } from 'vitest';
import { createInitialState } from './game';
import { equip } from './ops/equipment';
import { MOD_COST, applyMod, modMul, rerollCost, reroll, rollLines, rollTier, toggleLock } from './mod';

const T0 = 1_700_000_000_000;
const seq = (xs: number[]) => {
  let i = 0;
  return () => xs[i++ % xs.length];
};

describe('改造', () => {
  it('段階は低いほど出やすい（1〜5が60%、6〜10が35%、11〜15が5%）', () => {
    expect(rollTier(0.1, 0)).toBe(1);
    expect(rollTier(0.7, 0.99)).toBe(10);
    expect(rollTier(0.97, 0.99)).toBe(15);
  });

  it('1行目は必ず付き、同じ能力は重ならない', () => {
    for (let k = 0; k < 50; k++) {
      const lines = rollLines([], seq([0.01 * k, 0.3, 0.6, 0.2, 0.1, 0.9, 0.4, 0.2, 0.7]));
      expect(lines.length).toBeGreaterThanOrEqual(1);
      expect(new Set(lines.map((l) => l.stat)).size).toBe(lines.length);
    }
  });

  it('改造すると改造パーツを使い、武器を外せなくなり、戦いの倍率が変わる', () => {
    let s = createInitialState(T0);
    s.resources.parts = 10;
    const m = s.mercs[0];
    const r = applyMod(s, m.id, seq([0, 0.0, 0.99, 0.99, 0, 0.0, 0.99, 0.99, 0, 0.5, 0.99, 0.99]));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    s = r.state;
    expect(s.resources.parts).toBe(10 - MOD_COST);
    const mm = s.mercs[0];
    expect(mm.mod!.lines.length).toBeGreaterThan(0);
    expect(equip(s, mm.id, 'weapon', null).ok).toBe(false);
    const mul = modMul(mm);
    expect(Object.values(mul).some((v) => v !== 1)).toBe(true);
  });

  it('振り直し：固定した行は残り、固定するほど高い', () => {
    let s = createInitialState(T0);
    s.resources.parts = 20;
    const id = s.mercs[0].id;
    const r = applyMod(s, id, seq([0, 0.1, 0.5, 0.5]));
    if (!r.ok) throw new Error();
    s = toggleLock(r.state, id, 0);
    const first = s.mercs[0].mod!.lines[0];
    expect(rerollCost(s.mercs[0].mod!)).toBe(2);
    const r2 = reroll(s, id, seq([0.9, 0.2, 0.3, 0.7]));
    if (!r2.ok) throw new Error(r2.reason);
    expect(r2.state.mercs[0].mod!.lines[0]).toEqual(first);
    expect(r2.state.resources.parts).toBe(s.resources.parts - 2);
  });
});
