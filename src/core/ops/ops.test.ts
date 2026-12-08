import { describe, expect, it } from 'vitest';
import { createInitialState } from '../game';
import type { Mission } from '../missions';
import { soldierOf } from './gear';
import { applyOperation, createOperation, endBattle, movesFrom, moveTo, retreatOp } from './operation';
import { allies, createSkirmish, issueAim, issueOrder, runSkirmish, step, type SkirmishSetup } from './skirmish';

const setup = (seed: number, enemies = 3): SkirmishSetup => ({
  seed,
  allies: [
    { mercId: 1, name: 'A', gun: 'ar', hp: 100, maxHp: 100, power: 55, traits: [], trust: 'normal', lag: 0.8, captain: true },
    { mercId: 2, name: 'B', gun: 'mg', hp: 100, maxHp: 100, power: 50, traits: [], trust: 'normal', lag: 1, captain: false },
    { mercId: 3, name: 'C', gun: 'sr', hp: 100, maxHp: 100, power: 50, traits: [], trust: 'normal', lag: 1, captain: false },
    { mercId: 4, name: 'D', gun: 'smg', hp: 100, maxHp: 100, power: 45, traits: [], trust: 'normal', lag: 1, captain: false },
  ],
  enemies: Array.from({ length: enemies }, () => ({ name: '敵兵', gun: 'ar' as const, power: 40, hp: 90 })),
  night: false,
  ammo: 60,
  medkits: 2,
  cpPeriod: 4,
});

const mission = (seed: number, kind: Mission['kind'] = 'assault'): Mission => ({
  id: 99, kind, title: 'テスト任務', client: 'x', stars: 1, enemies: [], wave2: [], rewards: { funds: 300 },
  timeLimit: 120, expiresAt: Date.now() + 3_600_000, seed,
});

describe('戦闘（隊員への命令）', () => {
  it('同じ種なら同じ結果になる', () => {
    const a = runSkirmish(createSkirmish(setup(5)));
    const b = runSkirmish(createSkirmish(setup(5)));
    expect(a.outcome).toBe(b.outcome);
    expect(a.t).toBeCloseTo(b.t);
  });

  it('命令は遅れて届き、指揮ポイントを使う', () => {
    const sk = createSkirmish(setup(1));
    const d = allies(sk)[3];
    const x0 = d.x;
    expect(issueOrder(sk, [d.id], 'advance')).toBe(true);
    expect(sk.cp).toBe(2);
    step(sk);
    expect(d.x).toBe(x0); // まだ届いていない
    for (let i = 0; i < 30; i++) step(sk);
    expect(d.x).toBeGreaterThan(x0);
  });

  it('全員への命令は2ポイント、応急手当は1人ずつ', () => {
    const sk = createSkirmish(setup(2));
    const ids = allies(sk).map((u) => u.id);
    expect(issueOrder(sk, ids, 'medkit')).toBe(false);
    expect(issueOrder(sk, ids, 'advance')).toBe(true);
    expect(sk.cp).toBe(1);
  });

  it('前進して戦えば、たいてい勝てる', () => {
    let wins = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const sk = createSkirmish(setup(seed));
      const ids = allies(sk).map((u) => u.id);
      issueOrder(sk, ids, 'advance');
      for (let i = 0; i < 80; i++) step(sk);
      issueOrder(sk, ids, 'advance');
      runSkirmish(sk);
      if (sk.outcome === 'win') wins++;
    }
    expect(wins).toBeGreaterThanOrEqual(12);
  });

  it('目標指示した敵を狙う', () => {
    const sk = createSkirmish(setup(3));
    const foe = sk.units.find((u) => u.side === 'enemy')!;
    const c = allies(sk)[0];
    expect(issueAim(sk, [c.id], { kind: 'unit', id: foe.id })).toBe(true);
    for (let i = 0; i < 12; i++) step(sk);
    expect(c.aim).toEqual({ kind: 'unit', id: foe.id });
  });
});

describe('作戦マップ', () => {
  it('道を選んで進み、成功すれば報酬が入る', () => {
    const s = createInitialState(Date.now());
    s.resources.ammo = 80;
    const m = mission(11);
    s.missions = [m];
    const picks = s.mercs.slice(0, 3).map((x) => ({ mercId: x.id, gun: 'ar' as const }));
    const op = createOperation(s, m, picks, 0);
    expect(op.ammo).toBe(60);
    let guard = 0;
    while (op.phase !== 'done' && guard++ < 30) {
      if (op.phase === 'map') {
        const mv = movesFrom(op).filter((x) => x.ok && !x.back);
        if (mv.length === 0) {
          retreatOp(op);
          break;
        }
        const res = moveTo(op, mv[mv.length - 1].to);
        if (res.battle) {
          const sk = res.battle;
          const ids = allies(sk).map((u) => u.id);
          issueOrder(sk, ids, 'advance');
          runSkirmish(sk);
          endBattle(op, sk);
        }
      }
    }
    expect(op.phase).toBe('done');
    const { state, summary } = applyOperation(s, op, m, Date.now(), 99);
    expect(['success', 'fail', 'retreat']).toContain(summary.result);
    if (summary.result === 'success') {
      expect(state.missions.length).toBe(0);
      expect(state.resources.funds).toBeGreaterThan(s.resources.funds);
    }
  });

  it('条件のある道は、満たさないと進めない', () => {
    const s = createInitialState(Date.now());
    const m = mission(0); // 石油リグ
    const picks = s.mercs.slice(0, 2).map((x) => ({ mercId: x.id, gun: 'mg' as const }));
    const op = createOperation(s, m, picks, 0);
    op.at = 'C';
    const d = movesFrom(op).find((x) => x.to === 'D')!;
    expect(d.cond).toBe('sniper');
    expect(d.ok).toBe(false);
  });

  it('戦闘力は戦闘の適性で上がる', () => {
    const s = createInitialState(Date.now());
    const m = { ...s.mercs[0], apt: { ...s.mercs[0].apt, combat: 5 } };
    const w = { ...s.mercs[0], apt: { ...s.mercs[0].apt, combat: 1 } };
    expect(soldierOf(m).power).toBeGreaterThan(soldierOf(w).power);
  });
});
