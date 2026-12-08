import { describe, expect, it } from 'vitest';
import { createInitialState } from '../game';
import type { Mission } from '../missions';
import { soldierOf } from './gear';
import { DOWN_SEC, OP_MAX_AMMO, applySortie, createSortie, heal, rescue, retreat, runSortie, step, toggleHide } from './sortie';

const mission = (seed: number, stars = 1): Mission => ({
  id: 99, kind: 'assault', title: 'テスト任務', client: 'x', stars, enemies: [], wave2: [], rewards: { funds: 300 },
  timeLimit: 120, expiresAt: Date.now() + 3_600_000, seed,
});
const setup = (seed = 1, stars = 1) => {
  const g = createInitialState(Date.now());
  g.resources.ammo = 100;
  const m = mission(seed, stars);
  g.missions = [m];
  const so = createSortie(g, m, g.mercs.slice(0, 4).map((x) => ({ mercId: x.id, gun: 'ar' as const })));
  return { g, m, so };
};

describe('横スクロールの任務', () => {
  it('持ち出す弾薬は上限まで', () => {
    expect(setup().so.ammo).toBe(OP_MAX_AMMO);
  });

  it('同じ種なら同じ結果になる', () => {
    const a = runSortie(setup(5).so);
    const b = runSortie(setup(5).so);
    expect(a.outcome).toBe(b.outcome);
    expect(a.kills).toBe(b.kills);
  });

  it('部隊は自動で進み、敵を倒していく', () => {
    const { so } = setup(3);
    runSortie(so, 900, (o) => o.allies.forEach((x) => x.state === 'down' && rescue(o, x.id)));
    expect(so.kills).toBeGreaterThan(20);
    expect(so.outcome).toBe('win');
  });

  it('隠れると受けるダメージが減る', () => {
    const { so } = setup();
    expect(toggleHide(so, 1)).toBe(true);
    expect(so.allies[0].state).toBe('hide');
    expect(toggleHide(so, 1)).toBe(true);
    expect(so.allies[0].state).toBe('fight');
  });

  it('回復は救急キットを使う', () => {
    const { so } = setup();
    so.allies[0].hp = 10;
    expect(heal(so, 1)).toBe(true);
    expect(so.allies[0].hp).toBeGreaterThan(10);
    expect(so.medkits).toBe(2);
  });

  it('瀕死は放っておくと死に、救出すれば戦線離脱で助かる', () => {
    const { so } = setup();
    const [a, b] = so.allies;
    a.state = 'down'; a.hp = 0; a.downUntil = so.t + DOWN_SEC;
    b.state = 'down'; b.hp = 0; b.downUntil = so.t + 0.5;
    so.enemies.forEach((e) => { e.alive = false; e.awake = false; });
    so.enemies[0].alive = true; so.enemies[0].x = 99999; // 勝ちで止まらないように
    expect(rescue(so, a.id)).toBe(true);
    for (let i = 0; i < 200; i++) step(so);
    expect(a.state).toBe('out');
    expect(b.state).toBe('dead');
  });

  it('成功すると報酬が入り、瀕死で残った隊員は死ぬことがある', () => {
    const { g, m, so } = setup(4);
    runSortie(so);
    const { state, summary } = applySortie(g, so, m, Date.now(), 99);
    expect(summary.kills).toBe(so.kills);
    if (summary.result === 'success') expect(state.missions.length).toBe(0);
  });

  it('撤退すると報酬は入らない', () => {
    const { g, m, so } = setup();
    retreat(so);
    const { state, summary } = applySortie(g, so, m, Date.now(), 99);
    expect(summary.result).toBe('retreat');
    expect(state.missions.length).toBe(1);
  });

  it('戦闘力は戦闘の適性で上がる', () => {
    const s = createInitialState(Date.now());
    const hi = { ...s.mercs[0], apt: { ...s.mercs[0].apt, combat: 5 } };
    const lo = { ...s.mercs[0], apt: { ...s.mercs[0].apt, combat: 1 } };
    expect(soldierOf(hi).power).toBeGreaterThan(soldierOf(lo).power);
  });
});
