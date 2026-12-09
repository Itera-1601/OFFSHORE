import { describe, expect, it } from 'vitest';
import {
  HOUR, capOf, createInitialState, expansionSlots, fastForward, platformLimit,
  rates, startBuild, startExpand, startUpgrade, tick,
} from './game';
import { hexToPixel, pixelToHex } from './hex';

const T0 = 1_700_000_000_000;

describe('hex', () => {
  it('座標の往復が一致する', () => {
    for (const h of [{ q: 0, r: 0 }, { q: 2, r: -1 }, { q: -3, r: 2 }]) {
      const p = hexToPixel(h);
      expect(pixelToHex(p.x, p.y)).toEqual(h);
    }
  });
});

describe('生産', () => {
  it('1時間で採掘リグLv1が燃料90を生む', () => {
    const s = createInitialState(T0);
    const after = tick(s, T0 + HOUR);
    expect(after.resources.fuel).toBeCloseTo(300 + 90, 5);
  });

  it('食料は傭兵の人数ぶん減り、0未満にならない', () => {
    const s = createInitialState(T0);
    expect(rates(s).perHour.food).toBe(40 - 12);
    s.resources.food = 0;
    s.platforms = s.platforms.filter((p) => p.facility?.type !== 'farm');
    expect(tick(s, T0 + HOUR).resources.food).toBe(0);
  });

  it('保管上限を超えない', () => {
    const s = createInitialState(T0);
    const after = tick(s, T0 + 11 * HOUR);
    expect(after.resources.fuel).toBeLessThanOrEqual(capOf(after, 'fuel'));
  });

  it('オフライン進行は12時間で打ち止め', () => {
    const s = createInitialState(T0);
    const a = tick(s, T0 + 12 * HOUR).resources.funds;
    const b = tick(s, T0 + 48 * HOUR).resources.funds;
    expect(b).toBeCloseTo(a, 5);
  });
});

describe('工事', () => {
  it('強化すると資源を払い、時間後にレベルが上がる', () => {
    const s = createInitialState(T0);
    const r = startUpgrade(s, { q: 1, r: 0 }, T0);
    // 司令部Lv1なのでリグはLv2にできない
    expect(r.ok).toBe(false);
    const hq = startUpgrade(s, { q: 0, r: 0 }, T0);
    expect(hq.ok).toBe(true);
    if (!hq.ok) return;
    expect(hq.state.resources.funds).toBeLessThan(s.resources.funds);
    const done = tick(hq.state, T0 + 10 * 60_000);
    expect(done.platforms[0].facility!.level).toBe(2);
    expect(done.notices.at(-1)!.text).toContain('Lv2');
  });

  it('甲板を増設してから施設を建てられる', () => {
    let s = createInitialState(T0);
    const slot = expansionSlots(s)[0];
    const ex = startExpand(s, slot, T0);
    expect(ex.ok).toBe(true);
    if (!ex.ok) return;
    s = tick(ex.state, T0 + 60_000);
    const b = startBuild(s, slot, 'warehouse', T0 + 60_000);
    expect(b.ok).toBe(true);
    if (!b.ok) return;
    s = tick(b.state, T0 + 10 * 60_000);
    expect(s.platforms.find((p) => p.q === slot.q && p.r === slot.r)!.facility!.type).toBe('warehouse');
  });

  it('甲板の枚数は司令部レベルで制限される', () => {
    let s = createInitialState(T0);
    s.resources.funds = 99999;
    s.resources.steel = 99999;
    let now = T0;
    while (s.platforms.length < platformLimit(s)) {
      const r = startExpand(s, expansionSlots(s)[0], now);
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      now += 10 * 60_000;
      s = tick(r.state, now);
    }
    const blocked = startExpand(s, expansionSlots(s)[0], now);
    expect(blocked.ok).toBe(false);
  });

  it('同時工事は2件まで', () => {
    let s = createInitialState(T0);
    s.platforms = s.platforms.filter((p) => p.facility?.type !== 'arsenal');
    s.resources.funds = 99999;
    s.resources.steel = 99999;
    const slots = expansionSlots(s);
    for (let i = 0; i < 2; i++) {
      const r = startExpand(s, slots[i], T0);
      expect(r.ok).toBe(true);
      if (r.ok) s = r.state;
    }
    expect(startExpand(s, slots[2], T0).ok).toBe(false);
  });

  it('早送りで工事が終わる', () => {
    const s = createInitialState(T0);
    const r = startUpgrade(s, { q: 0, r: 0 }, T0);
    if (!r.ok) throw new Error(r.reason);
    const ff = fastForward(r.state, HOUR, T0);
    expect(ff.platforms[0].facility!.level).toBe(2);
  });
});
