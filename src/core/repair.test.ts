import { describe, expect, it } from 'vitest';
import { endWeek } from './calendar';
import { busyMercs, createInitialState } from './game';
import { REPAIR_WORK, brokenOf, toggleRepair } from './repair';

const T0 = 1_700_000_000_000;

describe('修理', () => {
  function broken() {
    const s = createInitialState(T0);
    const p = s.platforms.find((x) => x.facility?.type === 'arsenal')!;
    p.facility!.repairLeft = REPAIR_WORK;
    return s;
  }

  it('人を回さないと直らない。2人なら4週で直る', () => {
    let s = endWeek(broken());
    expect(brokenOf(s, 'arsenal')).toBeDefined();
    s = broken();
    for (const m of s.mercs.slice(0, 2)) {
      const r = toggleRepair(s, 'arsenal', m.id);
      if (r.ok) s = r.state;
    }
    for (let i = 0; i < 3; i++) s = endWeek(s);
    expect(brokenOf(s, 'arsenal')).toBeDefined();
    s = endWeek(s);
    expect(brokenOf(s, 'arsenal')).toBeUndefined();
    expect(s.weekReport!.events.some((e) => e.includes('修理が終わった'))).toBe(true);
  });

  it('休んだ週は2倍進む。回した人は出撃できない', () => {
    let s = broken();
    const id = s.mercs[0].id;
    const r = toggleRepair(s, 'arsenal', id);
    if (r.ok) s = r.state;
    expect(busyMercs(s).has(id)).toBe(true);
    s = endWeek(s, { rest: true });
    expect(brokenOf(s, 'arsenal')!.facility!.repairLeft).toBe(REPAIR_WORK - 2);
  });

  it('壊れている間は弾薬を作らない', () => {
    const a = endWeek(broken());
    const b = endWeek(createInitialState(T0));
    expect(b.resources.ammo).toBeGreaterThan(a.resources.ammo);
  });
});
