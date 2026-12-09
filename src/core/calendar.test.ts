import { describe, expect, it } from 'vitest';
import { endWeek, salaryOf } from './calendar';
import { REST_FATIGUE, WEEK_MS, dateOf, weeksLeft, weeksToRaid } from './clock';
import { createInitialState } from './game';
import { fatigueOf } from './ops/fatigue';

const T0 = 1_700_000_000_000;

describe('暦', () => {
  it('日付は1ヶ月4週。0週目が1月第1週', () => {
    expect(dateOf(0).label).toBe('1月 第1週');
    expect(dateOf(3).label).toBe('1月 第4週');
    expect(dateOf(4).label).toBe('2月 第1週');
    expect(dateOf(48).label).toBe('1月 第1週');
  });

  it('襲撃まであと何週か（8週ごと）', () => {
    expect(weeksToRaid(0)).toBe(8);
    expect(weeksToRaid(3)).toBe(5);
    expect(weeksToRaid(7)).toBe(1);
    expect(weeksToRaid(8)).toBe(8);
  });

  it('残り時間は週で切り上げる', () => {
    expect(weeksLeft(0)).toBe(0);
    expect(weeksLeft(1)).toBe(1);
    expect(weeksLeft(WEEK_MS)).toBe(1);
    expect(weeksLeft(WEEK_MS + 1)).toBe(2);
  });

  it('1週進むと時計が1週ぶん進み、給料が引かれ、報告が出る', () => {
    const s0 = createInitialState(T0);
    const s1 = endWeek(s0);
    expect(s1.week).toBe(1);
    expect(s1.lastTick).toBe(T0 + WEEK_MS);
    expect(s1.weekReport?.from).toBe('1月 第1週');
    expect(s1.weekReport?.to).toBe('1月 第2週');
    expect(s1.weekReport?.salary).toBe(salaryOf(s0));
    expect(s1.resources.ammo).toBeGreaterThan(s0.resources.ammo);
  });

  it('任務の報酬は base との差で報告に入る', () => {
    const s0 = createInitialState(T0);
    const after = structuredClone(s0);
    after.resources.funds += 500;
    const s1 = endWeek(after, { base: s0.resources });
    expect(s1.weekReport?.reward).toBe(500);
  });

  it('休むと生産が多く、疲労が大きく抜ける', () => {
    const s0 = createInitialState(T0);
    for (const m of s0.mercs) {
      m.fatigue = 80;
      m.fatigueAt = T0;
    }
    const work = endWeek(s0);
    const rest = endWeek(s0, { rest: true });
    expect(rest.resources.steel).toBeGreaterThan(work.resources.steel);
    const m = s0.mercs[0];
    const fw = fatigueOf(work, work.mercs[0], work.lastTick);
    const fr = fatigueOf(rest, rest.mercs[0], rest.lastTick);
    expect(fw - fr).toBe(REST_FATIGUE);
    expect(m.fatigue).toBe(80);
    expect(rest.boost).toBeUndefined();
  });

  it('給料が払えないと資金は0で、信頼度が下がる', () => {
    const s0 = createInitialState(T0);
    s0.resources.funds = 0;
    s0.platforms = s0.platforms.filter((p) => p.facility?.type !== 'hq');
    const t0 = s0.mercs[0].trust;
    const s1 = endWeek(s0);
    expect(s1.resources.funds).toBe(0);
    expect(s1.mercs[0].trust).toBeLessThan(t0 + 1);
    expect(s1.weekReport?.events.some((e) => e.includes('給料'))).toBe(true);
  });
});
