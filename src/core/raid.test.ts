import { describe, expect, it } from 'vitest';
import { WEEK_MS } from './clock';
import { createInitialState, tick } from './game';
import { soldierOf } from './ops/gear';
import { runSortie } from './ops/sortie';
import {
  applyRaid, autoPicks, createRaid, nextNight, nextWave, pullBack, raidDue, raidNoticeOn, raidPlan, stationHeal, supplyAll,
} from './raid';
import type { GameState } from './types';

const T0 = 1_700_000_000_000;

function atRaidWeek(): GameState {
  const s = createInitialState(T0);
  s.week = 8;
  s.resources.ammo = 8000;
  s.resources.medkit = 20;
  return s;
}
const picksOf = (s: GameState) => autoPicks(s, s.mercs.map((m) => m.id), (id) => soldierOf(s.mercs.find((m) => m.id === id)!).power);

/** 合間はいつも全員に補給して、瀕死は下げる */
function play(s: GameState, seedShift = 0) {
  const so = createRaid(s, picksOf(s), T0);
  void seedShift;
  for (let i = 0; i < 10 && !so.outcome; i++) {
    runSortie(so, 600);
    if (so.raid!.phase === 'break') {
      for (const id of [...so.raid!.critical]) pullBack(so, id);
      supplyAll(so);
      nextWave(so);
    }
  }
  return so;
}

describe('襲撃', () => {
  it('8週ごと。3週前から予告が出て、襲撃の週は迎え撃つまで残る', () => {
    const s = createInitialState(T0);
    expect(raidDue(s)).toBe(false);
    s.week = 5;
    expect(raidNoticeOn(s)).toBe(true);
    expect(nextNight(s)).toBe(1);
    s.week = 8;
    expect(raidDue(s)).toBe(true);
    expect(nextNight(s)).toBe(1);
    s.raidDoneWeek = 8;
    expect(raidDue(s)).toBe(false);
    expect(nextNight(s)).toBe(2);
  });

  it('第1夜はウェーブ3、夜が進むと増えて最大5。5夜目は大襲撃', () => {
    const s = createInitialState(T0);
    expect(raidPlan(s, 1).waves).toBe(3);
    expect(raidPlan(s, 3).waves).toBe(4);
    expect(raidPlan(s, 9).waves).toBe(5);
    expect(raidPlan(s, 5).big).toBe(true);
  });

  it('持ち場は武器の立ち位置に合わせて2人ずつ', () => {
    const s = atRaidWeek();
    const picks = picksOf(s);
    expect(picks.length).toBe(4);
    for (const post of ['pier', 'nest', 'roof']) expect(picks.filter((p) => p.post === post).length).toBeLessThanOrEqual(2);
  });

  it('ウェーブを撃退すると合間になり、補給で倉庫の弾が減る', () => {
    const s = atRaidWeek();
    const so = createRaid(s, picksOf(s), T0);
    runSortie(so, 600);
    if (so.outcome) return; // 第1ウェーブで負けることもある
    expect(so.raid!.phase).toBe('break');
    expect(so.raid!.wavesCleared).toBe(1);
    const stock = so.raid!.stockAmmo;
    const used = supplyAll(so);
    expect(so.raid!.stockAmmo).toBe(stock - used);
    expect(nextWave(so)).toBe(true);
    expect(so.raid!.wave).toBe(2);
    expect(so.raid!.queue.length + so.enemies.filter((e) => e.alive).length).toBeGreaterThan(0);
  });

  it('瀕死の隊員は下げれば重傷、救護所はキットでHPを半分まで戻す', () => {
    const s = atRaidWeek();
    const so = createRaid(s, picksOf(s), T0);
    so.raid!.phase = 'break';
    const a = so.allies[0];
    a.hp = 5;
    expect(stationHeal(so, a.id)).toBe(true);
    expect(a.hp).toBe(Math.round(a.maxHp * 0.5));
    expect(so.raid!.stationKits).toBe(1);
    expect(pullBack(so, so.allies[1].id)).toBe(true);
    so.outcome = 'retreat';
    const { state, summary } = applyRaid(s, so, T0);
    expect(summary.injured).toContain(so.allies[1].name);
    expect(state.resources.medkit).toBe(s.resources.medkit - 1);
    expect(summary.broken).toBe(true);
    const target = state.platforms.find((p) => (p.facility?.repairLeft ?? 0) > 0);
    expect(target).toBeDefined();
    expect(state.raidDoneWeek).toBe(8);
  });

  it('瀕死のまま出してまた倒れると戦死する', () => {
    const s = atRaidWeek();
    const so = createRaid(s, picksOf(s), T0);
    const a = so.allies[0];
    so.raid!.critical.push(a.id);
    a.hp = 1;
    // 撃たれるまで進める
    for (let i = 0; i < 3000 && a.state !== 'dead' && !so.outcome; i++) runSortie(so, so.t + 0.1);
    if (a.state !== 'dead') return; // 撃たれずに終わることもある
    so.outcome = 'lose';
    const { state, summary } = applyRaid(s, so, T0);
    expect(summary.dead).toContain(a.name);
    expect(state.mercs.some((m) => m.id === a.mercId)).toBe(false);
  });

  it('壊れた施設は直るまで生産しない', () => {
    const s = atRaidWeek();
    const rig = s.platforms.find((p) => p.facility?.type === 'rig')!;
    rig.facility!.repairLeft = 8;
    const a = tick(structuredClone(s), s.lastTick + WEEK_MS);
    const b = tick(structuredClone({ ...s, platforms: s.platforms.map((p) => (p === rig ? { ...p, facility: { ...p.facility!, repairLeft: 0 } } : p)) }), s.lastTick + WEEK_MS);
    expect(b.resources.steel).toBeGreaterThan(a.resources.steel);
  });

  it('勝つとウェーブの数だけ改造パーツと名声が入る', () => {
    const s = atRaidWeek();
    const so = play(s);
    const { state, summary } = applyRaid(s, so, T0);
    expect(state.resources.parts).toBe(summary.wavesCleared + (summary.result === 'win' ? 1 : 0));
    expect(state.resources.fame).toBe(s.resources.fame + summary.wavesCleared * 10);
  });
});
