import { describe, expect, it } from 'vitest';
import {
  AMMO_PACK,
  HQ,
  W,
  at,
  autoBuild,
  buyAmmo,
  canStand,
  forecast,
  gradeOf,
  issue,
  newGame,
  nextDay,
  place,
  repair,
  repairAll,
  planRaid,
  ring,
  sell,
  setPost,
  shieldK,
  startRaid,
  step,
  updateFlow,
  upgrade,
  type Game,
} from './sim';

function playDay(g: Game) {
  startRaid(g);
  let guard = 0;
  while (g.phase === 'raid' && guard++ < 30000) step(g, 0.1);
}

function playAll(seed: number) {
  const g = newGame(seed);
  const deaths: number[] = [];
  const times: number[] = [];
  while (g.phase === 'build') {
    autoBuild(g);
    playDay(g);
    deaths.push(g.lastResult?.dead.length ?? 0);
    times.push(g.lastResult?.time ?? 0);
    if ((g.phase as string) === 'result') nextDay(g);
  }
  return { g, deaths, times };
}

describe('TD試作（斜め見下ろし）のシミュレーション', () => {
  it('等級は4つの能力値の合計で決まる', () => {
    expect(gradeOf({ shoot: 1, hp: 1, move: 1, calm: 1 })).toBe('D');
    expect(gradeOf({ shoot: 3, hp: 3, move: 3, calm: 3 })).toBe('B');
    expect(gradeOf({ shoot: 5, hp: 5, move: 5, calm: 4 })).toBe('S');
  });

  it('その日の襲撃は日の始めに固定される（同じセーブなら同じ）', () => {
    expect(planRaid(newGame(3)).spawns).toEqual(planRaid(newGame(3)).spawns);
    expect(forecast(newGame(3))).toEqual(forecast(newGame(3)));
  });

  it('土のうを置いて強化・売る（9割戻る）。本部の上には置けない', () => {
    const g = newGame(1);
    const m0 = g.money;
    expect(place(g, 2, 2, 'wall')).toBe(true);
    expect(place(g, 2, 2, 'wall')).toBe(false);
    expect(place(g, HQ.x, HQ.y, 'wall')).toBe(false);
    expect(upgrade(g, 2, 2)).toBe(true);
    expect(g.money).toBe(m0 - 10 - 20);
    expect(sell(g, 2, 2)).toBe(true);
    expect(g.money).toBe(m0 - 30 + 27);
  });

  it('傷んだ物は直してからでないと強化できない', () => {
    const g = newGame(7);
    place(g, 2, 2, 'wall');
    const st = at(g, 2, 2)!;
    st.hp = 10;
    expect(upgrade(g, 2, 2)).toBe(false);
    expect(repair(g, 2, 2)).toBe(true);
    expect(upgrade(g, 2, 2)).toBe(true);
  });

  it('崩れた土のうのマスは、建築中は持ち場にできない。襲撃で崩れた所にいた兵士は、終わったら空いたマスへ移る', () => {
    const g = newGame(8);
    place(g, 2, 2, 'wall');
    at(g, 2, 2)!.hp = 0;
    const s = g.soldiers[0];
    expect(setPost(g, s.id, 2, 2)).toBe(false);
    // 襲撃中に崩れた所へ移されて、そのまま終わった場合
    startRaid(g);
    s.post = { x: 2, y: 2 };
    g.raid!.spawns = [];
    g.raid!.enemies = [];
    step(g, 0.1);
    expect(g.phase).toBe('result');
    expect(s.post).not.toEqual({ x: 2, y: 2 });
    expect(at(g, s.post.x, s.post.y)?.kind).not.toBe('wall');
  });

  it('まとめて直す：お金が足りなければ直せるだけ直す', () => {
    const g = newGame(9);
    g.money = 1000;
    for (const p of ring(3)) place(g, p.x, p.y, 'wall');
    for (const p of ring(3)) at(g, p.x, p.y)!.hp = 0;
    g.money = 30;
    const r = repairAll(g);
    expect(r.fixed).toBeGreaterThan(0);
    expect(r.left).toBeGreaterThan(0);
    g.money = 1000;
    expect(repairAll(g).left).toBe(0);
  });

  it('弾は発注で買った分だけ。襲撃中にお金は増えない', () => {
    const g = newGame(2);
    const a0 = g.ammo;
    expect(buyAmmo(g)).toBe(true);
    expect(g.ammo).toBe(a0 + AMMO_PACK.count);
    place(g, HQ.x - 2, HQ.y - 2, 'tower');
    setPost(g, g.soldiers[0].id, HQ.x - 2, HQ.y - 2);
    startRaid(g);
    const m = g.money;
    for (let i = 0; i < 600 && g.phase === 'raid'; i++) step(g, 0.1);
    if (g.phase === 'raid') expect(g.money).toBe(m);
    expect(g.ammo).toBeLessThanOrEqual(a0 + AMMO_PACK.count);
  });

  it('兵士の持ち場は壁の上には置けず、塔には置ける', () => {
    const g = newGame(4);
    place(g, 3, 3, 'wall');
    place(g, 4, 3, 'tower');
    expect(canStand(g, 3, 3)).toBe(false);
    expect(setPost(g, g.soldiers[0].id, 4, 3)).toBe(true);
    expect(g.soldiers[0].post).toEqual({ x: 4, y: 3 });
  });

  it('囲いに穴があれば敵は回り込み、なければ壁を壊しに来る', () => {
    const g = newGame(5);
    g.money = 99999;
    for (const p of ring(3)) place(g, p.x, p.y, 'wall');
    startRaid(g);
    updateFlow(g);
    const closed = g.raid!.flow[0];
    g.phase = 'build';
    const hole = ring(3).find((p) => p.x === HQ.x - 3 && p.y === HQ.y)!;
    sell(g, hole.x, hole.y); // 西の辺に穴をあける
    g.phase = 'raid';
    updateFlow(g);
    const open = g.raid!.flow[0];
    expect(open).toBeLessThan(closed);
    // 道のりは有限（壁は壊せる）
    expect(closed).toBeLessThan(1e8);
    expect(at(g, hole.x, hole.y)).toBe(null);
  });

  it('盾兵は地上からの弾に強いが、塔の上からの弾は防げない', () => {
    expect(shieldK({ kind: 'shield' }, false)).toBeLessThan(1);
    expect(shieldK({ kind: 'shield' }, true)).toBe(1);
  });

  it('指示は遅れて届く', () => {
    const g = newGame(6);
    startRaid(g);
    issue(g, { type: 'fallback', on: true });
    step(g, 1);
    expect(g.raid!.fallback).toBe(false);
    step(g, 1.1);
    expect(g.raid!.fallback).toBe(true);
  });

  it('マス目の大きさ', () => {
    expect(W).toBeGreaterThan(HQ.x + HQ.size + 3);
  });

  it('ふつうに建てれば序盤はしのげる（バランスの目安）', () => {
    const N = 40;
    let won = 0;
    const lostDays: number[] = [];
    let deaths = 0;
    const times: number[] = [];
    for (let seed = 1; seed <= N; seed++) {
      const r = playAll(seed);
      if (r.g.phase === 'won') won++;
      else lostDays.push(r.g.day);
      deaths += r.deaths.reduce((a, b) => a + b, 0);
      times.push(...r.times);
    }
    const avgT = times.reduce((a, b) => a + b, 0) / times.length;
    console.log(
      `[TD試作] ${N}回中 ${won}回クリア / 負けた日 ${JSON.stringify(lostDays)} / 1回あたり死者 ${(deaths / N).toFixed(1)}人 / 襲撃の長さ 平均${avgT.toFixed(0)}秒`,
    );
    expect(lostDays.every((d) => d > 3)).toBe(true);
  }, 120000);
});
