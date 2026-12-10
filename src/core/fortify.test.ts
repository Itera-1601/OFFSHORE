import { describe, expect, it } from 'vitest';
import { createInitialState } from './game';
import {
  FORT, NIGHT_ACC, STAR_MAX, addFort, expandSlots, improve, improveBlocker, placedAt, researchFort, rollFort, scrapFort, setDevice, setWeapon, upgradeFort,
} from './fortify';
import { autoPicks, createRaid } from './raid';
import { soldierOf } from './ops/gear';
import type { GameState } from './types';

const T0 = 1_700_000_000_000;
const at8 = () => {
  const s = createInitialState(T0);
  s.week = 8;
  s.resources.ammo = 6000;
  return s;
};
const picks = (s: GameState) => autoPicks(s, s.mercs.map((m) => m.id), (id) => soldierOf(s.mercs.find((m) => m.id === id)!).power);

describe('防衛兵器と設備', () => {
  it('始めは据え置き機銃（機銃座）・土嚢（桟橋）・サーチライトを持っている', () => {
    const s = createInitialState(T0);
    expect(s.forts.map((f) => f.id).sort()).toEqual(['light', 'm60_mount', 'sandbag']);
    expect(placedAt(s, s.posts.nest.weapon!)).toBe('nest');
  });

  it('研究：鋼材の研究は設備、弾薬の研究は兵器が出る。上限は兵器工廠のレベル＋1', () => {
    const s = createInitialState(T0);
    expect(FORT[rollFort(s, 'device', 0.99, 0.5).id].kind).toBe('device');
    expect(FORT[rollFort(s, 'weapon', 0.99, 0.5).id].kind).toBe('weapon');
    expect(FORT[rollFort(s, 'weapon', 0.99, 0.5).id].rarity).toBeLessThanOrEqual(2);
    const r = researchFort(s, 'weapon', 0.1, 0.1);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.state.resources.ammo).toBe(s.resources.ammo - 600);
  });

  it('改修：同じものを1つ素材にして★が上がる。素材がなければできない', () => {
    let s = createInitialState(T0);
    const bag = s.forts.find((f) => f.id === 'sandbag')!;
    expect(improveBlocker(s, bag.uid)).toContain('素材');
    addFort(s, 'sandbag');
    const r = improve(s, bag.uid);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    s = r.state;
    expect(s.forts.find((f) => f.uid === bag.uid)!.star).toBe(1);
    expect(s.forts.filter((f) => f.id === 'sandbag').length).toBe(1);
  });

  it('更新：★5の土嚢は防壁になり、★は0に戻る', () => {
    const s = createInitialState(T0);
    const bag = s.forts.find((f) => f.id === 'sandbag')!;
    bag.star = STAR_MAX;
    s.resources.parts = 5;
    const r = upgradeFort(s, bag.uid);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const f = r.state.forts.find((x) => x.uid === bag.uid)!;
    expect(f.id).toBe('hesco');
    expect(f.star).toBe(0);
  });

  it('置く：同じものは1か所だけ。枠は鋼材で増える。解体すると外れる', () => {
    let s = createInitialState(T0);
    const mg = s.posts.nest.weapon!;
    s = setWeapon(s, 'pier', mg);
    expect(s.posts.nest.weapon).toBeNull();
    expect(s.posts.pier.weapon).toBe(mg);
    const light = s.forts.find((f) => f.id === 'light')!.uid;
    s = setDevice(s, 'roof', 0, light);
    expect(placedAt(s, light)).toBe('roof');
    const r = expandSlots(s, 'roof');
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.state.posts.roof.extra).toBe(1);
    s = scrapFort(s, light);
    expect(s.posts.roof.devices).not.toContain(light);
  });

  it('襲撃：機銃には持ち場の1人が付き、弾帯を持ち出す。明かりがないと命中が下がる', () => {
    const s = at8();
    const so = createRaid(s, picks(s), T0);
    const crew = Object.keys(so.raid!.crew).map(Number);
    expect(crew.length).toBe(1);
    const a = so.allies.find((x) => x.id === crew[0])!;
    expect(a.weaponName).toContain('据え置き機銃');
    expect(a.ammoTaken * a.magSize).toBe(600);
    const dark = at8();
    dark.posts.pier.devices = [];
    dark.posts.nest.devices = [];
    dark.posts.roof.devices = [];
    const lit = at8();
    const lightUid = lit.forts.find((f) => f.id === 'light')!.uid;
    const lit2 = setDevice(lit, 'roof', 0, lightUid);
    const d = createRaid(dark, picks(dark), T0);
    const l = createRaid(lit2, picks(lit2), T0);
    const nonCrew = (so2: typeof d) => so2.allies.find((x) => !so2.raid!.crew[x.id])!;
    expect(nonCrew(d).acc / nonCrew(l).acc).toBeCloseTo(NIGHT_ACC, 5);
  });

  it('地雷は使うとなくなる', () => {
    const s = at8();
    const mine = addFort(s, 'mine');
    const s2 = setDevice(s, 'pier', 1, mine.uid);
    const so = createRaid(s2, picks(s2), T0);
    expect(so.raid!.mines.length).toBe(1);
  });
});
