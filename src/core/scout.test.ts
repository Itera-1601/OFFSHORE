import { describe, expect, it } from 'vitest';
import { salaryOf } from './calendar';
import { CHARS, ENHANCE_MAX, GROWTH_CAP, SCOUT, SCOUT_COST, UNITS, rollChar, unitRate } from './characters';
import { createInitialState, mercCapacity } from './game';
import { growthOf, soldierOf } from './ops/gear';
import { feeOf, loadBlocker, sortieFee } from './ops/sortie';
import { canEnhance, resolveScout, scout, scoutBlocker } from './scout';

const T0 = 1_700_000_000_000;

describe('キャラと部隊', () => {
  it('15部隊・1部隊1人。★1〜★5のそれぞれに前・中・後が1部隊ずつ', () => {
    expect(UNITS.length).toBe(15);
    expect(CHARS.length).toBe(15);
    for (const u of UNITS) expect(CHARS.filter((c) => c.unit === u.id).length).toBe(1);
    for (const r of [1, 2, 3, 4, 5] as const) {
      const ps = CHARS.filter((c) => UNITS.find((u) => u.id === c.unit)!.rarity === r).map((c) => c.position).sort();
      expect(ps).toEqual(['back', 'front', 'mid']);
    }
    expect(new Set(CHARS.map((c) => c.name)).size).toBe(15);
  });

  it('★4・★5だけが固有の技を持ち、特性は★1・★2が1つ、★3・★4が2つ、★5が3つ', () => {
    for (const c of CHARS) {
      const r = UNITS.find((u) => u.id === c.unit)!.rarity;
      expect(!!c.skill).toBe(r >= 4);
      expect(c.traits.length).toBe(r <= 2 ? 1 : r <= 4 ? 2 : 3);
    }
  });

  it('スカウトの確率は合計1。ふつうは★5が1%、大型は★1が出ない', () => {
    for (const k of ['normal', 'large'] as const) {
      expect(UNITS.reduce((a, u) => a + unitRate(u, k), 0)).toBeCloseTo(1, 9);
    }
    expect(unitRate(UNITS.find((u) => u.rarity === 5)!)).toBeCloseTo(0.01 / 3, 9);
    expect(UNITS.filter((u) => u.rarity === 1).every((u) => unitRate(u, 'large') === 0)).toBe(true);
  });

  it('乱数の小さい側は★5、大きい側は★1', () => {
    expect(rollChar(0.001).unit).toMatch(/byeokho|hound|frost/);
    expect(rollChar(0.999).unit).toMatch(/harbor|steel|savanna/);
    expect(rollChar(0.999, 'large').unit).not.toMatch(/harbor|steel|savanna/);
  });

  it('経験で伸びる上限はレア度で決まる（★1は+10、★5は+35）', () => {
    const s = createInitialState(T0);
    const free = { ...s.mercs[0], exp: 9999 };
    expect(growthOf(free)).toBe(GROWTH_CAP[1]);
    expect(growthOf({ ...free, charId: 'reynolds' })).toBe(GROWTH_CAP[5]);
    expect(soldierOf({ ...free, charId: 'reynolds' }).power - soldierOf(free).power).toBe(72 - 40 + 35 - 10);
  });

  it('始めは4人と名声60。給料と出撃費はレア度で決まる（★1は出撃費0）', () => {
    const s = createInitialState(T0);
    expect(s.mercs.map((m) => m.charId)).toEqual(['lopez', 'kowalski', 'okonkwo', 'johnson']);
    expect(s.resources.fame).toBe(60);
    expect(salaryOf(s)).toBe(45);
    expect(feeOf(s.mercs[0])).toBe(0);
    expect(sortieFee(s, s.mercs.map((m) => ({ mercId: m.id })))).toBe(10);
    s.resources.funds = 5;
    const picks = s.mercs.map((m) => ({ mercId: m.id, load: { ammo: 2, pistol: 0, medkits: 0 } }));
    expect(loadBlocker(s, picks)).toContain('出撃費');
  });
});

describe('スカウト', () => {
  it('まだいないキャラはすぐ仲間になり、資金と名声が減る', () => {
    const s0 = createInitialState(T0);
    const r = scout(s0, 0.001);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.outcome.kind).toBe('new');
    expect(r.state.mercs.length).toBe(5);
    expect(r.state.mercs[4].name).toBe('カン');
    expect(r.state.resources.funds).toBe(s0.resources.funds - SCOUT_COST.funds);
    expect(r.state.resources.fame).toBe(s0.resources.fame - SCOUT_COST.fame);
  });

  it('大型スカウトは司令部Lv2から。費用も大きい', () => {
    const s = createInitialState(T0);
    s.resources.funds = 9999;
    s.resources.fame = 999;
    expect(scoutBlocker(s, 'large')).toContain('司令部');
    s.platforms.find((p) => p.facility?.type === 'hq')!.facility!.level = 2;
    const r = scout(s, 0.5, 'large');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.resources.funds).toBe(9999 - SCOUT.large.cost.funds);
  });

  it('被ったら選ぶまで止まる。強化の素材にすると強化が1上がる', () => {
    const s0 = createInitialState(T0);
    const r = scout(s0, 0.999); // ★1（始めからいる子）
    expect(r.ok && r.outcome.kind).toBe('dup');
    if (!r.ok) return;
    expect(scoutBlocker(r.state)).toContain('選んでいない');
    const s1 = resolveScout(r.state, 'enhance');
    expect(s1.mercs.length).toBe(4);
    expect(s1.mercs.some((m) => m.enhance === 1)).toBe(true);
    expect(s1.scoutResult).toBeNull();
  });

  it('2人目として雇うと、同じ名前の隊員が増える', () => {
    const r = scout(createInitialState(T0), 0.999);
    if (!r.ok) throw new Error();
    const name = r.state.mercs.find((m) => m.id === r.state.scoutResult!.dupOf)!.name;
    const s1 = resolveScout(r.state, 'hire');
    expect(s1.mercs.filter((m) => m.name === name).length).toBe(2);
  });

  it('強化が上限なら素材にできない', () => {
    const s0 = createInitialState(T0);
    for (const m of s0.mercs) m.enhance = ENHANCE_MAX;
    const r = scout(s0, 0.999);
    if (!r.ok) throw new Error();
    expect(canEnhance(r.state)).toBe(false);
    const s1 = resolveScout(r.state, 'enhance');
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
