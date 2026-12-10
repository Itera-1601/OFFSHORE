/**
 * バランスの確かめ（ふだんのテストでは動かさない）。
 * SIM=1 npx vitest run src/core/ops/balance.sim.test.ts
 */
import { describe, it } from 'vitest';
import { createInitialState, m3Defaults } from '../game';
import type { Mission } from '../missions';
import { equipDefaults, packOf, weaponOf } from './equipment';
import { applySortie, createSortie, defaultLoad, rescue, runSortie, type SquadChoice } from './sortie';
import { hireMerc } from '../people';
import { START_GUN } from './equipment';
import { CHAR } from '../characters';
import type { GameState } from '../types';

const T0 = 1_700_000_000_000;
const mission = (seed: number, stars: number): Mission => ({
  id: 99, kind: 'assault', title: '試し', client: 'x', stars, enemies: [], wave2: [], rewards: { funds: 300 },
  timeLimit: 120, expiresAt: T0 + 9e9, seed,
});

/** 今までの始まり（ランダムな傭兵6人のうち4人で出る） */
function oldStart(): GameState {
  const g = createInitialState(T0);
  g.mercs = m3Defaults(T0, 6).mercs;
  g.mercSeq = 6;
  equipDefaults(g);
  return g;
}
/** フリーランス3人だけ */
function freeOnly(): GameState {
  const g = createInitialState(T0);
  g.mercs = g.mercs.filter((m) => CHAR[m.charId!].unit === 'free');
  return g;
}
/** 新しい始まり（フリーランス3人＋ジョンソン） */
const newStart = () => createInitialState(T0);
/** 新しい始まり＋スカウトで★3を1人 */
function newPlus(charId: string): GameState {
  const g = createInitialState(T0);
  const m = hireMerc(9, charId);
  m.gear = { weapon: START_GUN[CHAR[charId].gun], pack: 'pack_s' };
  g.mercs.unshift(m);
  return g;
}

function trial(make: () => GameState, stars: number, n: number) {
  let win = 0;
  let dead = 0;
  let time = 0;
  for (let i = 0; i < n; i++) {
    const g = make();
    g.resources.ammo = 5000;
    g.resources.medkit = 10;
    const m = mission(100 + i, stars);
    g.missions = [m];
    const picks: SquadChoice[] = g.mercs.slice(0, 4).map((x) => ({ mercId: x.id, load: defaultLoad(packOf(x).capacity, weaponOf(x).type, 600, 2) }));
    const so = createSortie(g, m, picks, T0);
    // 倒れた仲間はすぐ助けに行く（人がやる操作のかわり）
    runSortie(so, 900, (o) => o.allies.forEach((x) => x.state === 'down' && rescue(o, x.id)));
    const { summary } = applySortie(g, so, m, T0, 99);
    if (summary.result === 'success') win++;
    dead += summary.dead.length;
    time += so.t;
  }
  return `勝率 ${Math.round((win / n) * 100)}%・戦死 ${(dead / n).toFixed(2)}人/回・時間 ${Math.round(time / n)}秒`;
}

describe.skipIf(!(globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.SIM)('始めの隊員のバランス', () => {
  it('今まで（6人中4人）と、新しい始まりを比べる', () => {
    const N = 40;
    for (const stars of [1, 2, 3]) {
      console.log(`★${stars} 今まで      ${trial(oldStart, stars, N)}`);
      console.log(`★${stars} フリー3人   ${trial(freeOnly, stars, N)}`);
      console.log(`★${stars} 新しい始め  ${trial(newStart, stars, N)}`);
      console.log(`★${stars} +★3（先頭）  ${trial(() => newPlus('takano'), stars, N)}`);
    }
  });
});
