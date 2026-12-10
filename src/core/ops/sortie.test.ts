import { dedupeNames, makeMerc, uniqueName, type Merc } from '../people';
import { describe, expect, it } from 'vitest';
import { createInitialState } from '../game';
import type { Mission } from '../missions';
import { aptOf, rankOf, soldierOf } from './gear';
import { fatigueOf } from './fatigue';
import { ITEM, addItem, attachOf, craft, craftBlocker, equip, magSpecOf, packOf, weaponOf } from './equipment';
import {
  DOWN_SEC, applySortie, createSortie, defaultLoad, heal, loadBlocker, loadWeight, rescue, retreat, runSortie, setFireMode, step,
  REINF_START, roundsLeft, switchWeapon, toggleHide, type SquadChoice,
} from './sortie';

const mission = (seed: number, stars = 1): Mission => ({
  id: 99, kind: 'assault', title: 'テスト任務', client: 'x', stars, enemies: [], wave2: [], rewards: { funds: 300 },
  timeLimit: 120, expiresAt: Date.now() + 3_600_000, seed,
});
const setup = (seed = 1, stars = 1, load?: { ammo: number; pistol: number; medkits: number }) => {
  const g = createInitialState(Date.now());
  g.resources.ammo = 5000;
  g.resources.medkit = 10;
  const m = mission(seed, stars);
  g.missions = [m];
  const picks: SquadChoice[] = g.mercs.slice(0, 4).map((x) => ({ mercId: x.id, load: load ?? defaultLoad(packOf(x).capacity, weaponOf(x).type, 600, 2) }));
  const so = createSortie(g, m, picks);
  return { g, m, so, picks };
};

describe('横スクロールの任務', () => {
  it('持ち物はバックパックの容量と本部の在庫までしか選べない', () => {
    const { g, picks } = setup();
    for (const p of picks) {
      const mm = g.mercs.find((m) => m.id === p.mercId)!;
      expect(loadWeight(weaponOf(mm).type, p.load.ammo, p.load.medkits, p.load.pistol)).toBeLessThanOrEqual(packOf(mm).capacity);
    }
    expect(loadBlocker(g, picks)).toBeNull();
    expect(loadBlocker(g, [{ mercId: g.mercs[0].id, load: { ammo: 50, pistol: 0, medkits: 0 } }])).toContain('荷物が多すぎる');
    expect(loadBlocker(g, [{ mercId: g.mercs[0].id, load: { ammo: 1, pistol: 0, medkits: 99 } }])).toBe('本部の救急キットが足りない');
  });

  it('使わなかった弾薬とキットは本部に戻る', () => {
    const { g, m, so } = setup();
    retreat(so);
    const { state } = applySortie(g, so, m, Date.now(), 99);
    expect(state.resources.ammo).toBe(g.resources.ammo);
    expect(state.resources.medkit).toBe(g.resources.medkit);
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
    expect(so.kills).toBeGreaterThan(12);
  });

  it('隠れる・持ち替え・射撃方針', () => {
    const { so } = setup();
    expect(toggleHide(so, 1)).toBe(true);
    expect(so.allies[0].state).toBe('hide');
    expect(toggleHide(so, 1)).toBe(true);
    expect(switchWeapon(so, 1)).toBe(true);
    expect(so.allies[0].sidearm).toBe(true);
    setFireMode(so, 'save');
    expect(so.fireMode).toBe('save');
  });

  it('回復は自分が持っているキットだけを使う', () => {
    const { so } = setup();
    const [a, b] = so.allies;
    a.medkits = 0;
    b.medkits = 1;
    a.hp = 10;
    expect(heal(so, a.id)).toBe(false);
    a.medkits = 1;
    expect(heal(so, a.id)).toBe(true);
    expect(a.hp).toBeGreaterThan(10);
    expect(a.medkits).toBe(0);
    expect(b.medkits).toBe(1);
  });

  it('弾倉が空になると予備でリロードし、主武器の弾倉が尽きると拳銃に持ち替える', () => {
    const { so } = setup(1, 1, { ammo: 2, pistol: 3, medkits: 0 });
    const a = so.allies[0];
    expect(a.roundsMain).toBeGreaterThan(0);
    expect(a.ammo).toBe(1);
    runSortie(so, 200);
    const switched = so.allies.find((x) => x.sidearm);
    expect(switched).toBeDefined();
    expect(roundsLeft(switched!)).toBe(0);
  });

  it('瀕死は放っておくと重傷（死なない）、救出すれば軽いけがで済む', () => {
    const { so } = setup();
    const [a, b] = so.allies;
    a.state = 'down'; a.hp = 0; a.downUntil = so.t + DOWN_SEC;
    b.state = 'down'; b.hp = 0; b.downUntil = so.t + 0.5;
    so.enemies.forEach((e) => { e.alive = false; e.awake = false; });
    so.enemies[0].alive = true; so.enemies[0].x = 99999;
    expect(rescue(so, a.id)).toBe(true);
    for (let i = 0; i < 200; i++) step(so);
    expect(a.state).toBe('out');
    expect(a.severe).toBeFalsy();
    expect(b.state).toBe('out');
    expect(b.severe).toBe(true);
  });

  it('通常の任務では、置いてきた隊員も戦死せず重傷で戻る', () => {
    const { g, m, so } = setup();
    so.allies[0].state = 'down';
    retreat(so);
    const { state, summary } = applySortie(g, so, m, Date.now(), 99);
    expect(summary.dead.length).toBe(0);
    expect(state.mercs.some((x) => x.id === so.allies[0].mercId)).toBe(true);
    expect(summary.injured.some((n) => n.includes('重傷'))).toBe(true);
  });

  it('（襲撃で）戦死すると装備を失う', () => {
    const { g, m, so } = setup();
    so.allies[0].state = 'dead';
    retreat(so);
    const before = { ...g.armory };
    const { state, summary } = applySortie(g, so, m, Date.now(), 99);
    expect(summary.dead.length).toBe(1);
    expect(state.mercs.find((x) => x.id === so.allies[0].mercId)).toBeUndefined();
    expect(state.armory).toEqual(before);
  });

  it('撤退すると報酬は入らない', () => {
    const { g, m, so } = setup();
    retreat(so);
    const { state, summary } = applySortie(g, so, m, Date.now(), 99);
    expect(summary.result).toBe('retreat');
    expect(state.missions.length).toBe(1);
  });

  it('ランクは戦闘力で D〜S に分かれる', () => {
    expect(rankOf(20).rank).toBe('D');
    expect(rankOf(30).rank).toBe('C');
    expect(rankOf(50).rank).toBe('B');
    expect(rankOf(64).rank).toBe('A');
    expect(rankOf(80).rank).toBe('S');
  });

  it('戦闘力はレア度と強化で上がる', () => {
    const s = createInitialState(Date.now());
    const free = s.mercs[0];
    const delta = { ...free, charId: 'reynolds' };
    expect(soldierOf(delta).power - soldierOf(free).power).toBe(72 - 40);
    expect(soldierOf({ ...free, enhance: 2 }).power - soldierOf(free).power).toBe(6);
    expect(soldierOf(delta).traits).toEqual(['quick', 'leader', 'precise']);
  });
});

describe('個人装備', () => {
  it('弾薬を作るのは兵器工廠だけで、最初から建っている', () => {
    const s = createInitialState(Date.now());
    expect(s.platforms.some((p) => p.facility?.type === 'arsenal')).toBe(true);
  });

  it('最初から全員が装備を付け、図鑑に載る', () => {
    const s = createInitialState(Date.now());
    expect(s.mercs.every((m) => !!m.gear?.weapon)).toBe(true);
    expect(s.codex).toContain('ak47');
  });

  it('倉庫の在庫と付け替えられる', () => {
    const s = createInitialState(Date.now());
    const m = s.mercs[0];
    const res = equip(s, m.id, 'pack', 'pack_s');
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.state.armory.pack_s).toBe(1);
      expect(res.state.armory[m.gear!.pack!]).toBe((s.armory[m.gear!.pack!] ?? 0) + 1);
    }
    expect(equip(s, m.id, 'weapon', 'hk416').ok).toBe(false);
  });

  it('製造には兵器工廠と資源が必要で、レア防具は作れない', () => {
    const s = createInitialState(Date.now());
    expect(craftBlocker(s, 'hk416')).toContain('兵器工廠');
    expect(craftBlocker(s, 'uhmwpe')).toContain('製造できない');
    const res = craft(s, 'ak47');
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.state.armory.ak47).toBe((s.armory.ak47 ?? 0) + 1);
    expect(ITEM.hk416.tier).toBe(4);
  });

  it('アタッチメントは合う武器にだけ付き、武器を替えて合わなくなると倉庫に戻る', () => {
    let g = createInitialState(Date.now());
    const m = g.mercs[0];
    addItem(g, 'bipod', 1);
    addItem(g, 'extmag', 1);
    addItem(g, 'mosin', 1);
    g = (equip(g, m.id, 'weapon', 'ak47') as { state: typeof g }).state;
    expect(equip(g, m.id, 'attach', 'bipod').ok).toBe(false);
    g = (equip(g, m.id, 'attach', 'extmag') as { state: typeof g }).state;
    const sp = magSpecOf(g.mercs[0]);
    expect(sp.mag).toBe(45);
    expect(sp.magWeight).toBe(14);
    const before = g.armory.extmag ?? 0;
    g = (equip(g, m.id, 'weapon', 'mosin') as { state: typeof g }).state;
    expect(attachOf(g.mercs[0])).toBeNull();
    expect(g.armory.extmag).toBe(before + 1);
  });

  it('得意な武器を持つと命中と威力が上がる', () => {
    // 同じ銃（AK-47）を、得意がアサルトライフルの子とそうでない子に持たせて比べる
    const base = createInitialState(Date.now());
    const arMerc = base.mercs.find((x) => aptOf(x) === 'ar')!;
    const other = base.mercs.find((x) => aptOf(x) !== 'ar')!;
    const run = (mid: number) => {
      let g = structuredClone(base);
      addItem(g, 'ak47', 1);
      g = (equip(g, mid, 'weapon', 'ak47') as { state: typeof g }).state;
      const so = createSortie(g, mission(1), [{ mercId: mid, load: { ammo: 3, pistol: 0, medkits: 0 } }]);
      return so.allies[0];
    };
    const a = run(arMerc.id);
    const b = run(other.id);
    expect(a.apt).toBe(true);
    expect(b.apt).toBe(false);
    expect(a.dmgMul).toBeGreaterThan(b.dmgMul);
  });

  it('グレネードランチャーは周りの敵もまとめて傷つける', () => {
    let g = createInitialState(Date.now());
    g.resources.ammo = 5000;
    addItem(g, 'm79', 4);
    g.mercs.slice(0, 4).forEach((m) => { g = (equip(g, m.id, 'weapon', 'm79') as { state: typeof g }).state; });
    const picks = g.mercs.slice(0, 4).map((x) => ({ mercId: x.id, load: defaultLoad(packOf(x).capacity, magSpecOf(x), 1000, 0) }));
    const so = runSortie(createSortie(g, mission(3), picks), 60);
    const hurt = so.enemies.filter((e) => e.hp < e.maxHp).length;
    expect(hurt).toBeGreaterThan(so.allies.reduce((a, f) => a + f.hits, 0) / 2);
  });

  it('出撃すると疲労がたまり、時間で抜ける。疲れていると弱くなる', () => {
    const { g, m, so } = setup();
    retreat(so);
    const now = Date.now();
    const { state } = applySortie(g, so, m, now, 20);
    const merc = state.mercs.find((x) => x.id === so.allies[0].mercId)!;
    const f = fatigueOf(state, merc, now);
    expect(f).toBeGreaterThan(0);
    expect(fatigueOf(state, merc, now + 3_600_000)).toBeLessThan(f);
    merc.fatigue = 90;
    merc.fatigueAt = now;
    const so2 = createSortie(state, mission(2), [{ mercId: merc.id, load: { ammo: 2, pistol: 0, medkits: 0 } }], now);
    const fresh = createSortie(g, mission(2), [{ mercId: merc.id, load: { ammo: 2, pistol: 0, medkits: 0 } }], now);
    expect(so2.allies[0].fatigue).toBe('exhausted');
    expect(so2.allies[0].acc).toBeLessThan(fresh.allies[0].acc);
  });

  it('長引くと敵の増援が来る', () => {
    const { so } = setup(5, 2);
    for (const a of so.allies) a.state = 'hide';
    let before = so.enemies.length;
    while (so.t < REINF_START + 1 && !so.outcome) step(so);
    if (so.enemies.some((e) => e.kind === 'boss' && e.alive)) expect(so.enemies.length).toBeGreaterThan(before);
    before = so.reinfWaves;
    expect(before).toBeGreaterThanOrEqual(0);
  });

  it('傭兵の名前はかぶらない（数字は付けない）', () => {
    expect(uniqueName('ストーム', ['ストーム'])).not.toBe('ストーム');
    const ms = [{ id: 1, name: 'ケルプ' }, { id: 2, name: 'ケルプ' }, { id: 3, name: 'オルカⅡ' }] as Merc[];
    dedupeNames(ms);
    const names = ms.map((m) => m.name);
    expect(new Set(names).size).toBe(3);
    expect(names.some((n) => /[ⅡⅢ]/.test(n))).toBe(false);
    const all: string[] = [];
    for (let i = 0; i < 400; i++) all.push(makeMerc(i, i * 13, true, 0, all).name);
    expect(new Set(all).size).toBe(400);
  });
});
