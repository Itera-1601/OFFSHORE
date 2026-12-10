import { describe, expect, it } from 'vitest';
import { salaryOf } from './calendar';
import { CHARS, ENHANCE_MAX, SCOUT_COST, UNITS, rollChar, unitRate } from './characters';
import { createInitialState, mercCapacity } from './game';
import { canEnhance, resolveScout, scout, scoutBlocker } from './scout';

const T0 = 1_700_000_000_000;

describe('キャラと部隊', () => {
  it('6部隊・18人で、各部隊に前衛・中衛・後衛が1人ずつ', () => {
    expect(UNITS.length).toBe(6);
    expect(CHARS.length).toBe(18);
    for (const u of UNITS) {
      const ps = CHARS.filter((c) => c.unit === u.id).map((c) => c.position).sort();
      expect(ps).toEqual(['back', 'front', 'mid']);
    }
    expect(new Set(CHARS.map((c) => c.name)).size).toBe(18);
  });

  it('スカウトの確率は合計1で、★4は2%', () => {
    const sum = UNITS.reduce((a, u) => a + unitRate(u), 0);
    expect(sum).toBeCloseTo(1, 9);
    expect(unitRate(UNITS.find((u) => u.id === 'delta')!)).toBeCloseTo(0.02, 9);
  });

  it('乱数の小さい側からデルタ、大きい側はフリーランス', () => {
    expect(rollChar(0.001, 0.5).unit).toBe('delta');
    expect(rollChar(0.999, 0.5).unit).toBe('free');
    expect(rollChar(0.999, 0.999).id).toBe('okonkwo');
  });

  it('始めはフリーランスの3人＋ジョンソンと名声60。給料はレア度で決まる', () => {
    const s = createInitialState(T0);
    expect(s.mercs.map((m) => m.charId)).toEqual(['lopez', 'kowalski', 'okonkwo', 'johnson']);
    expect(s.resources.fame).toBe(60);
    expect(salaryOf(s)).toBe(45);
    s.mercs.push({ ...s.mercs[0], id: 9, charId: 'reynolds' });
    expect(salaryOf(s)).toBe(85);
  });
});

describe('スカウト', () => {
  it('まだいないキャラはすぐ仲間になり、資金と名声が減る', () => {
    const s0 = createInitialState(T0);
    const r = scout(s0, 0.001, 0.5);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.outcome.kind).toBe('new');
    expect(r.state.mercs.length).toBe(5);
    expect(r.state.mercs[4].name).toBe('レイノルズ');
    expect(r.state.resources.funds).toBe(s0.resources.funds - SCOUT_COST.funds);
    expect(r.state.resources.fame).toBe(s0.resources.fame - SCOUT_COST.fame);
  });

  it('被ったら選ぶまで止まる。強化の素材にすると強化が1上がる', () => {
    const s0 = createInitialState(T0);
    const r = scout(s0, 0.999, 0.1); // ロペス（もういる）
    expect(r.ok && r.outcome.kind).toBe('dup');
    if (!r.ok) return;
    expect(scoutBlocker(r.state)).toContain('選んでいない');
    const s1 = resolveScout(r.state, 'enhance');
    expect(s1.mercs.length).toBe(4);
    expect(s1.mercs[0].enhance).toBe(1);
    expect(s1.scoutResult).toBeNull();
  });

  it('2人目として雇うと、同じ名前の隊員が増える', () => {
    const r = scout(createInitialState(T0), 0.999, 0.1);
    if (!r.ok) throw new Error();
    const s1 = resolveScout(r.state, 'hire');
    expect(s1.mercs.filter((m) => m.name === 'ロペス').length).toBe(2);
  });

  it('強化が上限なら素材にできない', () => {
    const s0 = createInitialState(T0);
    s0.mercs[0].enhance = ENHANCE_MAX;
    const r = scout(s0, 0.999, 0.1);
    if (!r.ok) throw new Error();
    expect(canEnhance(r.state)).toBe(false);
    const s1 = resolveScout(r.state, 'enhance');
    expect(s1.mercs[0].enhance).toBe(ENHANCE_MAX);
    expect(s1.mercs.length).toBe(5); // 素材にできないので2人目になる
  });

  it('資金・名声が足りないか、兵舎がいっぱいならスカウトできない', () => {
    const s = createInitialState(T0);
    s.resources.fame = 0;
    expect(scoutBlocker(s)).toContain('名声');
    s.resources.fame = 99;
    s.resources.funds = 0;
    expect(scoutBlocker(s)).toContain('資金');
    s.resources.funds = 9999;
    while (s.mercs.length < mercCapacity(s)) s.mercs.push({ ...s.mercs[0], id: 100 + s.mercs.length });
    expect(scoutBlocker(s)).toContain('兵舎');
  });
});
