import { describe, expect, it } from 'vitest';
import type { BattleReport } from './battle';
import {
  HOUR, analysisRequired, applyBattle, assignDept, createInitialState, crewFor, deptCap, fastForward,
  productionBlocker, sortieBlocker, startProduction, tick,
} from './game';
import { fullLoadout } from './military';
import { generateMission, type Mission } from './missions';
import { PRISONER_START_TRUST, trustTier } from './people';
import type { GameState } from './types';

const T0 = 1_700_000_000_000;

const report = (over: Partial<BattleReport>): BattleReport => ({
  outcome: 'win', reason: '', time: 30, survivors: [], wrecked: [], lost: [], enemiesDestroyed: [],
  ammoUsed: 0, ammoLoaded: 10, fuel: 0, ...over,
});

function withMission(s: GameState, m: Partial<Mission>): [GameState, Mission] {
  const mission = { ...generateMission(99, 123, T0, 2), id: 99, ...m } as Mission;
  s.missions.push(mission);
  return [s, mission];
}

describe('傭兵と部署', () => {
  it('最初の隊員は4人で、全員が戦闘班', () => {
    const s = createInitialState(T0);
    expect(s.mercs.length).toBe(4);
    expect(s.mercs.every((m) => m.dept === 'combat')).toBe(true);
    expect(crewFor(s, 6, T0).length).toBe(4);
  });

  it('研究開発班の定員は研究棟のレベルで決まる', () => {
    let s = createInitialState(T0);
    expect(deptCap(s, 'research')).toBe(0);
    expect(assignDept(s, 1, 'research', T0).ok).toBe(false);
    s.platforms.push({ q: 2, r: 0, facility: { type: 'lab', level: 1 } });
    const r = assignDept(s, 1, 'research', T0);
    expect(r.ok).toBe(true);
    if (r.ok) s = r.state;
    expect(s.mercs.find((m) => m.id === 1)!.dept).toBe('research');
  });

  it('乗員が足りないと出撃できない', () => {
    const s = tick(createInitialState(T0), T0 + 1000);
    for (const m of s.mercs) m.dept = 'none';
    const why = sortieBlocker(s, s.missions[0], [{ uid: 4, loadout: fullLoadout('mt55') }], T0 + 1000);
    expect(why).toContain('乗員');
  });

  it('食料が尽きると信頼度が下がり、不信が続くと脱走する', () => {
    let s = createInitialState(T0);
    s.resources.food = 0;
    s.platforms = s.platforms.filter((p) => p.facility?.type !== 'farm');
    const before = s.mercs.length;
    for (let i = 0; i < 6; i++) s = fastForward(s, 12 * HOUR, T0);
    expect(s.mercs.length).toBeLessThan(before);
    expect(s.notices.some((n) => n.text.includes('脱走'))).toBe(true);
  });
});

describe('鹵獲と捕虜', () => {
  it('確保任務で倒した歩兵は捕虜になり、時間で仲間になる', () => {
    let [s, m] = withMission(createInitialState(T0), { kind: 'capture', enemies: ['rifle_t1', 'rifle_t1'], wave2: [] });
    const res = applyBattle(s, m.id, report({ enemiesDestroyed: ['rifle_t1', 'rifle_t1'] }), [], T0);
    s = res.state;
    expect(res.summary.prisoners.length).toBe(2);
    const p = s.mercs.filter((x) => x.fromPrisoner);
    expect(p.length).toBe(2);
    expect(p[0].trust).toBe(PRISONER_START_TRUST);
    expect(trustTier(p[0].trust)).toBe('distrust');
    s = fastForward(s, 2 * HOUR, T0);
    expect(s.notices.some((n) => n.text.includes('仲間になった'))).toBe(true);
  });

  it('兵舎が満員だと捕虜を取れない', () => {
    let [s, m] = withMission(createInitialState(T0), { kind: 'capture' });
    s.platforms = s.platforms.filter((p) => p.facility?.type !== 'barracks'); // 定員6
    while (s.mercs.length < 6) s.mercs.push({ ...s.mercs[0], id: 100 + s.mercs.length });
    const res = applyBattle(s, m.id, report({ enemiesDestroyed: ['rifle_t1'] }), [], T0);
    expect(res.summary.prisoners.length).toBe(0);
  });

  it('T2兵器を規定数鹵獲して研究棟があれば設計図が手に入り、工廠Lv2で量産できる', () => {
    let s = createInitialState(T0);
    s.platforms.push({ q: 2, r: 0, facility: { type: 'lab', level: 1 } });
    s.platforms.push({ q: 2, r: -1, facility: { type: 'arsenal', level: 1 } });
    s.resources = { ...s.resources, funds: 9999, steel: 9999, electronics: 199 };
    expect(productionBlocker(s, 'mt72')).toContain('設計図');
    const need = analysisRequired(s, 'mt72');
    expect(need).toBe(3);
    s.analysis.mt72 = need;
    s = tick(s, T0 + 1000);
    expect(s.blueprints).toContain('mt72');
    expect(productionBlocker(s, 'mt72')).toContain('Lv2');
    s.platforms.find((p) => p.facility?.type === 'arsenal')!.facility!.level = 2;
    expect(startProduction(s, 'mt72', T0 + 1000).ok).toBe(true);
  });

  it('研究開発班が時間をかけて解析を進める', () => {
    let s = createInitialState(T0);
    s.platforms.push({ q: 2, r: 0, facility: { type: 'lab', level: 2 } });
    for (const m of s.mercs.slice(0, 4)) m.dept = 'research';
    s.analysisTarget = 'if1';
    s.analysis.if1 = 0.5;
    s = fastForward(s, 10 * HOUR, T0);
    expect(s.analysis.if1 ?? 0).toBeGreaterThan(0.5);
  });

  it('撃破された兵器の乗員は負傷し、生還した乗員は信頼度が上がる', () => {
    const [s, m] = withMission(createInitialState(T0), { kind: 'assault' });
    const crew = [1, 2];
    const t1 = s.mercs.find((x) => x.id === 1)!.trust;
    const res = applyBattle(
      s, m.id,
      report({ survivors: [{ uid: 4, hp: 0.9 }], wrecked: [{ uid: 5, weaponId: 'mt55' }] }),
      [{ uid: 4, loadout: {} }, { uid: 5, loadout: {} }], T0, crew,
    );
    expect(res.state.mercs.find((x) => x.id === 1)!.trust).toBe(t1 + 5);
    expect(res.state.mercs.find((x) => x.id === 2)!.injuredUntil).toBeGreaterThan(T0);
    expect(res.summary.injured.length).toBe(1);
  });
});
