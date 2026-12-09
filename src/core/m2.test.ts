import { describe, expect, it } from 'vitest';
import { createBattle, report, retreat, runToEnd, step } from './battle';
import {
  HOUR, applyBattle, createInitialState, fastForward, resolveRecon, sortieBlocker, sortieCost,
  startProduction, tick, type SquadPick,
} from './game';
import { autoLoadout, fullLoadout, loadoutCost, statsOf, totalShots } from './military';
import { generateMission, type Mission } from './missions';

const T0 = 1_700_000_000_000;

const mission = (over: Partial<Mission> = {}): Mission => ({
  ...generateMission(1, 42, T0, 2),
  kind: 'assault',
  enemies: ['rifle_t1', 'mt55'],
  wave2: [],
  timeLimit: 150,
  ...over,
});

describe('兵器', () => {
  it('世代が上がると強く、弾も高くなる', () => {
    const t1 = statsOf('mt55');
    const t2 = statsOf('mt72');
    expect(t2.hp).toBeGreaterThan(t1.hp);
    expect(t2.costPerShot / t1.costPerShot).toBeGreaterThan(t2.atk / t1.atk);
  });

  it('おまかせ積み込み：戦車相手なら徹甲弾が多くなる', () => {
    const l = autoLoadout('mt55', ['armor', 'armor', 'armor']);
    expect(l.apfsds!).toBeGreaterThan(l.he!);
    expect(totalShots(l)).toBe(statsOf('mt55').load);
    const l2 = autoLoadout('mt55', ['infantry', 'infantry', 'infantry']);
    expect(l2.he!).toBeGreaterThan(l2.apfsds!);
  });
});

describe('任務', () => {
  it('同じシードなら同じ任務になる', () => {
    expect(generateMission(1, 99, T0, 3)).toEqual(generateMission(1, 99, T0, 3));
  });

  it('時間経過で任務ボードが埋まる', () => {
    const s = tick(createInitialState(T0), T0 + 1000);
    expect(s.missions.length).toBe(4);
    expect(s.missions.every((m) => m.stars <= 2)).toBe(true); // 司令部Lv1なら★2まで
  });
});

describe('戦闘', () => {
  it('必ず決着がつき、同じ条件なら同じ結果になる', () => {
    const squad = [
      { uid: 1, weaponId: 'mt55', hp: 1, loadout: fullLoadout('mt55') },
      { uid: 2, weaponId: 'rifle_t1', hp: 1, loadout: fullLoadout('rifle_t1') },
    ];
    const a = createBattle(mission(), squad);
    runToEnd(a);
    const b = createBattle(mission(), squad);
    runToEnd(b);
    expect(a.outcome).not.toBeNull();
    expect(report(a)).toEqual(report(b));
  });

  it('弾を積まないと与えるダメージが大きく落ちる', () => {
    const m = mission({ enemies: ['mt55'] });
    const loaded = createBattle(m, [{ uid: 1, weaponId: 'mt55', hp: 1, loadout: fullLoadout('mt55') }]);
    const empty = createBattle(m, [{ uid: 1, weaponId: 'mt55', hp: 1, loadout: {} }]);
    for (let i = 0; i < 150; i++) {
      step(loaded);
      step(empty);
    }
    const dealt = (b: typeof loaded) => {
      const e = b.units.find((u) => u.side === 'enemy')!;
      return e.hpMax - e.hp;
    };
    expect(dealt(loaded)).toBeGreaterThan(dealt(empty) * 2.5);
  });

  it('撤退すると即座に終わる', () => {
    const b = createBattle(mission(), [{ uid: 1, weaponId: 'mt55', hp: 1, loadout: fullLoadout('mt55') }]);
    step(b);
    retreat(b);
    expect(b.outcome).toBe('retreat');
  });

  it('護衛は第2波が後から出てくる', () => {
    const m = mission({ kind: 'escort', enemies: ['rifle_t1'], wave2: ['rifle_t1'], timeLimit: 75 });
    const b = createBattle(m, [{ uid: 1, weaponId: 'mt55', hp: 1, loadout: fullLoadout('mt55') }]);
    expect(b.units.some((u) => u.convoy)).toBe(true);
    runToEnd(b);
    expect(b.outcome).toBe('win');
  });
});

describe('出撃と結果', () => {
  it('弾薬と燃料が足りないと出撃できない', () => {
    const s = tick(createInitialState(T0), T0 + 1000);
    const m = s.missions[0];
    const squad: SquadPick[] = [{ uid: 4, loadout: fullLoadout('mt55') }];
    s.resources.ammo = 0;
    expect(sortieBlocker(s, m, squad)).toContain('弾薬');
    s.resources.ammo = 999;
    expect(sortieBlocker(s, m, squad)).toBeNull();
    expect(sortieCost(s, squad).ammo).toBe(Math.ceil(loadoutCost('mt55', fullLoadout('mt55'))));
  });

  it('勝つと報酬が入り、使った弾薬と燃料が減り、撃破された兵器は失われる', () => {
    let s = tick(createInitialState(T0), T0 + 1000);
    s.resources.ammo = 100;
    const m = s.missions[0];
    const before = s.resources.funds;
    const res = applyBattle(s, m.id, {
      outcome: 'win', reason: '', time: 30,
      survivors: [{ uid: 4, hp: 0.5 }], wrecked: [], lost: [{ uid: 5, weaponId: 'mt55' }], enemiesDestroyed: [],
      ammoUsed: 12, ammoLoaded: 30, fuel: 40,
    }, [{ uid: 4, loadout: {} }, { uid: 5, loadout: {} }], T0 + 1000);
    s = res.state;
    expect(s.resources.funds).toBeGreaterThan(before);
    expect(s.resources.ammo).toBe(88);
    expect(s.units.find((u) => u.uid === 5)).toBeUndefined();
    expect(s.units.find((u) => u.uid === 4)!.hp).toBe(0.5);
    expect(s.missions.find((x) => x.id === m.id)).toBeUndefined();
    // 時間が経つと修理される
    s = fastForward(s, 6 * HOUR, T0 + 1000);
    expect(s.units.find((u) => u.uid === 4)!.hp).toBe(1);
  });

  it('偵察は戦闘なしで決着する', () => {
    const s = tick(createInitialState(T0), T0 + 1000);
    const res = resolveRecon(s, s.missions[0].id, T0 + 2000);
    expect(['win', 'lose']).toContain(res.summary.outcome);
    expect(res.state.missions.length).toBe(3);
  });
});

describe('生産', () => {
  it('工廠がないと作れず、あれば時間後に完成する', () => {
    let s = createInitialState(T0);
    s.platforms = s.platforms.filter((p) => p.facility?.type !== 'arsenal');
    expect(startProduction(s, 'mt55', T0).ok).toBe(false);
    s.platforms.push({ q: 2, r: 0, facility: { type: 'arsenal', level: 1 } });
    const r = startProduction(s, 'mt55', T0);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    s = tick(r.state, T0 + 61_000);
    expect(s.units.filter((u) => u.weaponId === 'mt55').length).toBe(3);
    expect(startProduction(s, 'mt72', T0).ok).toBe(false);
  });
});
