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
import { CHAR, rarityOf } from '../characters';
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
  g.mercs = g.mercs.filter((m) => rarityOf(m.charId!) === 1);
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
      console.log(`★${stars} +★3（先頭）  ${trial(() => newPlus('ashford'), stars, N)}`);
    }
  });
});

// ───────── 襲撃 ─────────
import { applyRaid, autoPicks, createRaid, nextWave, pullBack, stationHeal, supplyAll } from '../raid';
import { soldierOf } from './gear';
import { hireMerc as hire2 } from '../people';

function raidTrial(make: () => GameState, night: number, n: number) {
  let win = 0;
  let waves = 0;
  let dead = 0;
  let ammo = 0;
  let kits = 0;
  for (let i = 0; i < n; i++) {
    const g = make();
    g.week = night * 8;
    g.resources.ammo = 6000;
    g.resources.medkit = 20;
    const picks = autoPicks(g, g.mercs.map((m) => m.id), (id) => soldierOf(g.mercs.find((m) => m.id === id)!).power);
    const so = createRaid(g, picks, T0 + i * 7);
    so.r = ((seed) => { let x = seed; return { ...so.r, next: () => ((x = (x * 1103515245 + 12345) % 2147483648) / 2147483648) }; })(i * 9973 + night);
    for (let k = 0; k < 10 && !so.outcome; k++) {
      runSortie(so, so.t + 600);
      if (so.raid!.phase === 'break') {
        for (const id of [...so.raid!.critical]) pullBack(so, id);
        for (const a of so.allies) stationHeal(so, a.id);
        supplyAll(so);
        if (!nextWave(so)) so.outcome = 'retreat';
      }
    }
    const { summary } = applyRaid(g, so, T0);
    if (summary.result === 'win') win++;
    waves += summary.wavesCleared;
    dead += summary.dead.length;
    ammo += summary.ammoUsed;
    kits += summary.kitsUsed;
  }
  return `勝率 ${Math.round((win / n) * 100)}%・撃退 ${(waves / n).toFixed(1)}波・戦死 ${(dead / n).toFixed(2)}・弾 ${Math.round(ammo / n)}発・キット ${(kits / n).toFixed(1)}`;
}

/** 6人（始めの4人＋★2を2人） */
function six(): GameState {
  const g = createInitialState(T0);
  for (const id of ['dubois', 'rossi']) {
    const m = hire2(g.mercs.length + 10, id);
    m.gear = { weapon: START_GUN[CHAR[id].gun], pack: 'pack_s' };
    g.mercs.push(m);
  }
  return g;
}

describe.skipIf(!(globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.SIM)('襲撃のバランス', () => {
  it('夜ごとに、始めの4人と6人で比べる', () => {
    const N = 30;
    for (const night of [1, 2, 3]) {
      console.log(`第${night}夜 4人  ${raidTrial(() => createInitialState(T0), night, N)}`);
      console.log(`第${night}夜 6人  ${raidTrial(six, night, N)}`);
    }
  });
});
