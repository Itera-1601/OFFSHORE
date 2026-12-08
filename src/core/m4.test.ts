import { describe, expect, it } from 'vitest';
import { report, runToEnd } from './battle';
import { createDefense, defenseSetup, generateRaid, warnLead } from './defense';
import {
  HOUR, applyDefense, buildDefense, createInitialState, fastForward, raidDue, raidWarned, tick, upgradeDefense,
} from './game';
import { fullLoadout } from './military';
import type { GameState } from './types';

const T0 = 1_700_000_000_000;

function veteran(): GameState {
  const s = createInitialState(T0);
  s.tutorial.done = true;
  s.platforms[0].facility!.level = 2; // 司令部Lv2
  s.resources = { ...s.resources, funds: 9000, steel: 9000, electronics: 150, ammo: 150 };
  return s;
}

describe('襲撃の予定', () => {
  it('チュートリアル中や司令部Lv1では襲撃が来ない', () => {
    const s = tick(createInitialState(T0), T0 + 10 * HOUR);
    expect(s.raid).toBeNull();
  });

  it.skip('（防衛戦は廃止）条件を満たすと襲撃が予定され、到達前に予告が出る', () => {
    let s = tick(veteran(), T0 + 1000);
    expect(s.raid).not.toBeNull();
    const at = s.raid!.expiresAt;
    expect(raidWarned(s, at - warnLead(0) - 1000)).toBe(false);
    expect(raidWarned(s, at - warnLead(0) + 1000)).toBe(true);
    s = fastForward(s, 3 * HOUR, T0 + 1000);
    expect(raidDue(s, T0 + 1000)).toBe(true);
  });
});

describe('防衛設備', () => {
  it('砲座に設置・強化でき、レーダーは1つまで', () => {
    let s = veteran();
    const r1 = buildDefense(s, { q: 0, r: 0 }, 0, 'def_radar');
    expect(r1.ok).toBe(true);
    if (r1.ok) s = r1.state;
    expect(buildDefense(s, { q: 0, r: -1 }, 0, 'def_radar').ok).toBe(false);
    const r2 = buildDefense(s, { q: 1, r: 0 }, 1, 'def_mg');
    expect(r2.ok).toBe(true);
    if (r2.ok) s = r2.state;
    const up = upgradeDefense(s, { q: 1, r: 0 }, 1);
    expect(up.ok).toBe(true);
    if (up.ok) expect(up.state.platforms[2].defenses![1].level).toBe(2);
  });
});

describe('防衛戦', () => {
  const garrison = [
    { uid: 4, weaponId: 'mt55', hp: 1, loadout: fullLoadout('mt55') },
    { uid: 1, weaponId: 'rifle_t1', hp: 1, loadout: fullLoadout('rifle_t1') },
  ];

  it('防衛設備があると勝ちやすい', () => {
    let wins = { none: 0, fort: 0 };
    let fort = veteran();
    for (const [i, h] of [[0, { q: 0, r: 0 }], [1, { q: 1, r: 0 }], [0, { q: -1, r: 1 }], [1, { q: 0, r: -1 }]] as const) {
      const id = i === 0 ? 'def_mg' : 'def_aa';
      const r = buildDefense(fort, h, i, id);
      if (r.ok) fort = r.state;
    }
    for (let seed = 1; seed <= 30; seed++) {
      const raid = generateRaid(seed * 97, T0, T0, 2);
      const a = createDefense(raid, defenseSetup(veteran(), garrison));
      runToEnd(a);
      const b = createDefense(raid, defenseSetup(fort, garrison));
      runToEnd(b);
      if (a.outcome === 'win') wins.none++;
      if (b.outcome === 'win') wins.fort++;
    }
    expect(wins.fort).toBeGreaterThan(wins.none);
    expect(wins.fort).toBeGreaterThanOrEqual(20);
  });

  it.skip('（防衛戦は廃止）負けると資源を奪われ、次の襲撃が予定される', () => {
    let s = tick(veteran(), T0 + 1000);
    const funds = s.resources.funds;
    const res = applyDefense(s, {
      outcome: 'lose', reason: '', time: 50, survivors: [], wrecked: [], lost: [], enemiesDestroyed: [],
      ammoUsed: 0, ammoLoaded: 0, fuel: 0,
    }, [], T0 + 1000, []);
    s = res.state;
    expect(s.resources.funds).toBeLessThan(funds);
    expect(res.summary.looted!.funds).toBeGreaterThan(0);
    expect(s.raid).toBeNull();
    expect(s.nextRaidAt).toBeGreaterThan(T0 + 1000 + 5 * HOUR);
  });

  it('防衛設備も弾薬を使い、在庫がないと弾が減る', () => {
    let s = veteran();
    const r = buildDefense(s, { q: 0, r: 0 }, 0, 'def_coastal');
    if (r.ok) s = r.state;
    const raid = generateRaid(5, T0, T0, 2);
    const full = createDefense(raid, defenseSetup(s, []));
    s.resources.ammo = 0;
    const empty = createDefense(raid, defenseSetup(s, []));
    const loaded = (b: typeof full) => Object.values(b.units.find((u) => u.structure)!.loaded).reduce((a, n) => a + (n ?? 0), 0);
    expect(loaded(full)).toBeGreaterThan(0);
    expect(loaded(empty)).toBe(0);
    runToEnd(full);
    expect(report(full).ammoUsed).toBeGreaterThan(0);
  });
});
