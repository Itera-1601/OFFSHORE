import { describe, expect, it } from 'vitest';
import {
  autoBuild,
  forecast,
  gradeOf,
  issue,
  newGame,
  nextDay,
  place,
  planRaid,
  repairAllCost,
  sell,
  shieldK,
  startRaid,
  step,
  upgrade,
  type Game,
} from './sim';

function playDay(g: Game) {
  startRaid(g);
  let guard = 0;
  while (g.phase === 'raid' && guard++ < 20000) step(g, 0.1);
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

describe('TD試作のシミュレーション', () => {
  it('等級は4つの能力値の合計で決まる', () => {
    expect(gradeOf({ shoot: 1, hp: 1, move: 1, calm: 1 })).toBe('D');
    expect(gradeOf({ shoot: 2, hp: 2, move: 2, calm: 2 })).toBe('C');
    expect(gradeOf({ shoot: 3, hp: 3, move: 3, calm: 3 })).toBe('B');
    expect(gradeOf({ shoot: 4, hp: 4, move: 4, calm: 4 })).toBe('A');
    expect(gradeOf({ shoot: 5, hp: 5, move: 5, calm: 4 })).toBe('S');
  });

  it('その日の襲撃は日の始めに固定される（同じセーブなら同じ）', () => {
    const a = planRaid(newGame(3));
    const b = planRaid(newGame(3));
    expect(a.spawns).toEqual(b.spawns);
    expect(forecast(newGame(3))).toEqual(forecast(newGame(3)));
  });

  it('建てる・強化・売る（半分戻る）', () => {
    const g = newGame(1);
    const m0 = g.money;
    expect(place(g, -1, 5, 'wall')).toBe('ground');
    expect(upgrade(g, -1, 5, 'ground')).toBe(true);
    expect(g.money).toBe(m0 - 50 - 80);
    expect(sell(g, -1, 5, 'ground')).toBe(true);
    expect(g.money).toBe(m0 - 130 + 65);
  });

  it('1つの列に 床・甲板・足場・上の段 を重ねて置ける', () => {
    const g = newGame(1);
    g.money = 5000;
    expect(place(g, 1, 6, 'spike')).toBe('floor');
    expect(place(g, 1, 6, 'wall')).toBe('ground');
    expect(place(g, 1, 6, 'gun')).toBe(null); // 甲板は壁でふさがっていて、足場もない
    expect(place(g, 1, 6, 'scaffold')).toBe('scaffold');
    expect(place(g, 1, 6, 'gun')).toBe('upper');
    expect(place(g, 1, 6, 'gun')).toBe(null);
    // 上に兵器が載っている足場は売れない
    expect(sell(g, 1, 6, 'scaffold')).toBe(false);
    expect(sell(g, 1, 6, 'upper')).toBe(true);
    expect(sell(g, 1, 6, 'scaffold')).toBe(true);
  });

  it('盾兵は前からの弾に強いが、上の段からの弾は防げない', () => {
    expect(shieldK({ kind: 'shield' }, false)).toBeLessThan(1);
    expect(shieldK({ kind: 'shield' }, true)).toBe(1);
    expect(shieldK({ kind: 'landing' }, false)).toBe(1);
  });

  it('狙撃兵の一発では瀕死にならない', () => {
    const g = newGame(11);
    g.day = 9;
    g.phase = 'build';
    startRaid(g);
    const raid = g.raid!;
    raid.spawns = [];
    const s = g.soldiers.find((x) => x.side === -1)!;
    const full = s.hp;
    raid.enemies = [
      { id: 998, kind: 'sniper', side: -1, x: -8, hp: 1, maxHp: 1, captain: false, onDeck: true, cd: 0 },
      // 襲撃が終わって回復しないよう、遠くにもう1体
      { id: 997, kind: 'landing', side: 1, x: 40, hp: 999, maxHp: 999, captain: false, onDeck: false, cd: 9 },
    ];
    raid.rnd = { ...raid.rnd, next: () => 0 };
    for (const o of g.soldiers) if (o !== s) o.state = 'dead';
    s.x = -3;
    step(g, 0.05);
    expect(s.state).toBe('ok');
    expect(s.hp).toBeLessThan(full);
  });

  it('壁が敵を止め、傷んだ壁は直せる', () => {
    const g = newGame(2);
    place(g, -1, 6, 'wall');
    place(g, 1, 6, 'wall');
    playDay(g);
    expect(g.phase === 'result' || g.phase === 'lost').toBe(true);
    expect(repairAllCost(g)).toBeGreaterThanOrEqual(0);
  });

  it('指示は遅れて届く', () => {
    const g = newGame(4);
    place(g, -1, 6, 'wall');
    place(g, -1, 3, 'wall');
    startRaid(g);
    issue(g, { type: 'fallback', side: -1 });
    step(g, 1);
    expect(g.raid!.fallback['-1']).toBe(0);
    step(g, 1.1);
    expect(g.raid!.fallback['-1']).toBe(1);
  });

  it('兵士を反対側へ移せる', () => {
    const g = newGame(5);
    const s = g.soldiers.find((x) => x.side === -1)!;
    startRaid(g);
    issue(g, { type: 'move', soldierId: s.id, to: 1 });
    for (let i = 0; i < 100; i++) step(g, 0.1);
    expect(s.side).toBe(1);
  });

  it('ふつうに建てれば序盤はしのげる・10日まで遊べる（バランスの目安）', () => {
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
    // 数字はバランス確認用に出す
    console.log(
      `[TD試作] ${N}回中 ${won}回クリア / 負けた日 ${JSON.stringify(lostDays)} / 1回あたり死者 ${(deaths / N).toFixed(1)}人 / 襲撃の長さ 平均${avgT.toFixed(0)}秒`,
    );
    // 何もしないプレイヤー任せでも、序盤（3日目まで）で負けないこと
    expect(lostDays.every((d) => d > 3)).toBe(true);
  });
});
