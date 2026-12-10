import { describe, expect, it } from 'vitest';
import { beginDeploy, createBattle, deployTo, report, runToEnd, step, useSkill, DEPLOY_TILES, type SquadEntry } from './battle';
import {
  HOUR, busyUnits, crewAtkMult, createInitialState, crewFor, dispatchBlocker, dispatchDuration, fastForward,
  sortieBlocker, startDispatch, tick,
} from './game';
import { autoLoadout, fullLoadout } from './military';
import { enemyBranches, generateMission, type Mission } from './missions';
import type { Merc } from './people';
import type { GameState } from './types';

const T0 = 1_700_000_000_000;

const sim = (s: GameState, squad: { uid: number; loadout: any }[]) => (m: Mission, crew: Merc[]) => {
  const entries: SquadEntry[] = squad.map((p, i) => {
    const u = s.units.find((x) => x.uid === p.uid)!;
    return { uid: u.uid, weaponId: u.weaponId, hp: u.hp, loadout: p.loadout, atkMult: crewAtkMult(crew[i]) };
  });
  const b = createBattle(m, entries);
  runToEnd(b);
  return report(b);
};

describe('指揮する戦闘', () => {
  const mission = (): Mission => ({ ...generateMission(1, 3, T0, 4), kind: 'assault', enemies: ['mt72', 'if1', 'rifle_t1'], wave2: [], stars: 2 });
  const squad: SquadEntry[] = [
    { uid: 1, weaponId: 'mt55', hp: 1, loadout: fullLoadout('mt55') },
    { uid: 2, weaponId: 'mt55', hp: 1, loadout: fullLoadout('mt55') },
    { uid: 3, weaponId: 'rpg_t1', hp: 1, loadout: fullLoadout('rpg_t1') },
  ];

  it('配置フェーズでは時間が進まず、マスを入れ替えられる', () => {
    const b = createBattle(mission(), squad);
    beginDeploy(b);
    step(b);
    expect(b.t).toBe(0);
    const [a, c] = b.units.filter((u) => u.side === 'ally');
    deployTo(b, a.id, 1);
    expect(a.x).toBe(DEPLOY_TILES[1].x);
    expect(c.x).toBe(DEPLOY_TILES[0].x); // 入れ替わった
  });

  it('戦術行動はチャージが溜まるまで使えない', () => {
    const b = createBattle(mission(), squad);
    const u = b.units[0];
    expect(useSkill(b, u.id)).toBe(false);
    for (let i = 0; i < 200 && u.charge < 1; i++) step(b);
    expect(u.charge).toBe(1);
  });

  it('戦術行動を使うと早く・損害少なく勝てる', () => {
    let tAuto = 0;
    let tSkill = 0;
    let hpAuto = 0;
    let hpSkill = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const m = { ...mission(), seed };
      const a = createBattle(m, squad);
      runToEnd(a);
      const b = createBattle(m, squad);
      b.autoSkill = true;
      runToEnd(b);
      tAuto += a.t;
      tSkill += b.t;
      const hp = (x: typeof a) => x.units.filter((u) => u.side === 'ally').reduce((s, u) => s + u.hp, 0);
      hpAuto += hp(a);
      hpSkill += hp(b);
      expect(b.skillsUsed).toBeGreaterThan(0);
    }
    expect(tSkill).toBeLessThan(tAuto);
    expect(hpSkill).toBeGreaterThan(hpAuto);
  });
});

describe('派遣', () => {
  it('派遣すると部隊と乗員が不在になり、時間後に結果が届く', () => {
    let s = tick(createInitialState(T0), T0 + 1000);
    const m = s.missions[0];
    const squad = [4, 5].map((uid) => ({ uid, loadout: autoLoadout('mt55', enemyBranches(m)) }));
    const ammo = s.resources.ammo;
    const r = startDispatch(s, m.id, squad, T0 + 1000, sim(s, squad));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    s = r.state;
    expect(s.resources.ammo).toBeLessThan(ammo);
    expect(busyUnits(s).has(4)).toBe(true);
    expect(s.missions.find((x) => x.id === m.id)).toBeUndefined();
    expect(crewFor(s, 6, T0 + 1000).length).toBe(s.mercs.length - 2);
    expect(sortieBlocker(s, s.missions[0], [{ uid: 4, loadout: {} }], T0 + 1000)).toContain('派遣中');
    // 2枠目はない（ヘリポートなし）
    expect(dispatchBlocker(s, s.missions[0], [{ uid: 6, loadout: fullLoadout('za23') }], T0 + 1000)).toContain('派遣は同時に');
    s = fastForward(s, dispatchDuration(m) + 1000, T0 + 1000);
    expect(s.dispatches.length).toBe(0);
    expect(s.reports.length).toBe(1);
    expect(s.reports[0].read).toBe(false);
    expect(busyUnits(s).size).toBe(0);
  });

  it('アプリを閉じている間に帰還しても反映される', () => {
    let s = tick(createInitialState(T0), T0 + 1000);
    const m = s.missions[0];
    const squad = [{ uid: 4, loadout: fullLoadout('mt55') }];
    const r = startDispatch(s, m.id, squad, T0 + 1000, sim(s, squad));
    if (!r.ok) throw new Error(r.reason);
    s = tick(r.state, T0 + 2 * HOUR);
    expect(s.reports.length).toBe(1);
  });
});
