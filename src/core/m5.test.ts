import { describe, expect, it } from 'vitest';
import { createBattle, report, runToEnd } from './battle';
import {
  applyBattle, createInitialState, defenseBlocker, productionBlocker, sortieBlocker, sortieCost, tick,
} from './game';
import { FRAGMENTS_REQUIRED, ammoSplit, fullLoadout, statsOf } from './military';
import { generateMission, pickEnemy, type Mission } from './missions';
import { rng } from './rng';

const T0 = 1_700_000_000_000;

describe('世代の構成', () => {
  it('★1は T1 だけ、★5 には T3 以上が混ざる', () => {
    const r = rng(1);
    const low = Array.from({ length: 50 }, () => pickEnemy(r, 1));
    expect(low.every((id) => ['rifle_t1', 'rpg_t1', 'mt55', 'za23', 'uh1x'].includes(id))).toBe(true);
    const high = Array.from({ length: 100 }, () => pickEnemy(r, 5));
    expect(high.some((id) => ['lp2', 'if3', 'ah6x', 'pt3', 'rifle_t3', 'mt10', 'uv4', 'hm4', 'jv4'].includes(id))).toBe(true);
  });

  it('特殊任務は司令部が高くないと出ない', () => {
    const low = Array.from({ length: 200 }, (_, i) => generateMission(i, i * 7, T0, 3));
    expect(low.some((m) => m.kind === 'special')).toBe(false);
    const high = Array.from({ length: 200 }, (_, i) => generateMission(i, i * 7, T0, 5));
    const sp = high.filter((m) => m.kind === 'special');
    expect(sp.length).toBeGreaterThan(10);
    expect(sp.every((m) => m.fragment && m.stars >= 4 && (m.rewards.rare ?? 0) > 0)).toBe(true);
  });
});

describe('T5', () => {
  it('T5 の弾は希少素材で払う', () => {
    expect(ammoSplit('rg0', fullLoadout('rg0')).rare).toBeGreaterThan(0);
    expect(ammoSplit('rg0', fullLoadout('rg0')).ammo).toBe(0);
    const s = createInitialState(T0);
    s.units.push({ uid: 99, weaponId: 'rg0', hp: 1 });
    const squad = [{ uid: 99, loadout: fullLoadout('rg0') }];
    expect(sortieCost(s, squad).rare).toBeGreaterThan(0);
    s.resources.rare = 0;
    expect(sortieBlocker(tick(s, T0 + 1000), tick(s, T0 + 1000).missions[0], squad, T0 + 1000)).toContain('希少素材');
  });

  it('光学迷彩部隊は狙われにくい', () => {
    const m = { ...generateMission(1, 5, T0, 2), enemies: ['mt55'], wave2: [], kind: 'assault' } as Mission;
    const b = createBattle(m, [
      { uid: 1, weaponId: 'oc1', hp: 1, loadout: fullLoadout('oc1') },
      { uid: 2, weaponId: 'rifle_t1', hp: 1, loadout: fullLoadout('rifle_t1') },
    ]);
    expect(statsOf('oc1').stealth).toBe(true);
    runToEnd(b);
    const oc = b.units.find((u) => u.weaponId === 'oc1')!;
    const rifle = b.units.find((u) => u.weaponId === 'rifle_t1')!;
    expect(oc.hp / oc.hpMax).toBeGreaterThanOrEqual(rifle.hp / rifle.hpMax);
  });

  it('特殊任務に勝つと断片が集まり、研究棟Lv3で設計図になり、工廠Lv5で量産できる', () => {
    let s = createInitialState(T0);
    s.platforms.push({ q: 2, r: 0, facility: { type: 'lab', level: 3 } });
    s.platforms.push({ q: 2, r: -1, facility: { type: 'arsenal', level: 4 } });
    for (let i = 0; i < FRAGMENTS_REQUIRED; i++) {
      const m = { ...generateMission(50 + i, 9, T0, 5), id: 50 + i, kind: 'special', fragment: 'wk1' } as Mission;
      s.missions.push(m);
      const r = report(createBattle(m, []));
      s = applyBattle(s, m.id, { ...r, outcome: 'win' }, [], T0).state;
    }
    expect(s.fragments.wk1).toBe(FRAGMENTS_REQUIRED);
    expect(s.blueprints).toContain('wk1');
    expect(productionBlocker(s, 'wk1')).toContain('Lv5');
    expect(defenseBlocker(s, { q: 0, r: 0 }, 0, 'def_laser')).toContain('設計図');
  });
});
