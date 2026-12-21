import { describe, expect, it } from 'vitest';
import {
  AMMO_PACK,
  HQ,
  W,
  HIGH_BONUS,
  inCone,
  hitForTest,
  suppSlow,
  seenByUs,
  isRevealed,
  REVEAL_TIME,
  AMBUSH,
  CENTER,
  onHigh,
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
  isRaidDay,
  makeSchedule,
  baseRange,
  raiseHq,
  stow,
  stowAll,
  candidates,
  hire,
  gradeRaid,
  lottery,
  lotteryEV,
  isBigRaid,
  WEAPONS,
  BOATS,
  DIR_NAMES,
  dispatch,
  recall,
  departAll,
  strengthOf,
  predict,
  makeOffers,
  missionBase,
  dailyIncome,
  borrow,
  repay,
  debtLimit,
  MISSIONS,
  STAR_NEED,
  type Game,
} from './sim';
const BOATS_NAME = (k: keyof typeof BOATS) => BOATS[k].name;
const DIR = (d: number) => DIR_NAMES[d];

function playDay(g: Game) {
  startRaid(g);
  let guard = 0;
  while (g.phase === 'raid' && guard++ < 30000) {
    step(g, 0.1);
    // 部下が1人以下になった部隊は本部へ補充に戻す（ふつうの遊び方のまね）
    if (guard % 10 === 0)
      for (const s of g.soldiers)
        if (g.phase === 'raid' && s.state === 'ok' && !s.resupply && s.members <= 1) issue(g, { type: 'resupply', soldierId: s.id });
    if (guard % 15 === 0 && g.phase === 'raid') react(g);
  }
}

/** 高い所にいない部隊を、本部にいちばん近い敵の方へ向ける（ふつうの遊び方のまね） */
function react(g: Game) {
  const c = { x: HQ.x + 1, y: HQ.y + 1 };
  const d = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
  const threat = g.raid!.enemies.filter((e) => e.landed).sort((a, b) => d(a, c) - d(b, c))[0];
  if (!threat) return;
  const mobile = g.soldiers.filter((s) => s.state === 'ok' && !s.resupply && !onHigh(g, s) && !at(g, s.post.x, s.post.y));
  if (!mobile.length) return;
  const spot = ring(g, 2)
    .filter((p) => canStand(g, p.x, p.y) && !g.soldiers.some((o) => o.state !== 'dead' && o.post.x === p.x && o.post.y === p.y))
    .sort((a, b) => d({ x: a.x + 0.5, y: a.y + 0.5 }, threat) - d({ x: b.x + 0.5, y: b.y + 0.5 }, threat))[0];
  if (!spot) return;
  const s = mobile.sort((a, b) => d(a, spot) - d(b, spot))[0];
  if (s.post.x !== spot.x || s.post.y !== spot.y) issue(g, { type: 'move', soldierId: s.id, x: spot.x, y: spot.y });
}

/** ふつうのプレイヤーのつもりで派遣する：無傷で済む依頼だけ、報酬の高い順に、足りる中で一番弱い部隊を出す。
 *  襲撃の日は1部隊だけ出す。長期契約は、留守のあいだに襲撃がなく、次の大襲撃までに帰るものだけ */
function autoDispatch(g: Game) {
  const alive = g.soldiers.filter((s) => s.state === 'ok').length;
  const keep = isRaidDay(g) ? alive - 1 : 0;
  let earned = 0;
  const order = g.offers.map((o, i) => ({ o, i })).sort((a, b) => b.o.reward - a.o.reward);
  for (const { o, i } of order) {
    const home = g.soldiers.filter((s) => s.state === 'ok' && s.away === 0 && !g.offers.some((x) => x.squadId === s.id));
    if (home.length <= keep) break;
    const bigDay = Math.ceil(g.day / 10) * 10;
    if (g.day + MISSIONS[o.kind].days > bigDay) continue;
    // 長期契約は、留守のあいだに襲撃がないときだけ（襲撃の日の朝に帰るのはよい）
    if (MISSIONS[o.kind].days > 1 && g.raidDays.some((d) => d > g.day && d < g.day + MISSIONS[o.kind].days)) continue;
    const s = home.filter((x) => predict(strengthOf(x), o.need).outcome === 'safe').sort((a, b) => strengthOf(a) - strengthOf(b))[0];
    if (s && dispatch(g, i, s.id)) earned += o.reward;
  }
  return earned;
}

function playAll(seed: number, send = true) {
  const g = newGame(seed);
  const deaths: number[] = [];
  const times: number[] = [];
  const grades: string[] = [];
  let ambushes = 0;
  let recruits = 0;
  let pins = 0;
  let sunk = 0;
  let earned = 0;
  let sent = 0;
  while (g.phase === 'build') {
    if (send) {
      const e = autoDispatch(g);
      earned += e;
      sent += g.offers.filter((o) => o.squadId !== null).length;
    }
    if (!isRaidDay(g)) {
      nextDay(g);
      continue;
    }
    autoBuild(g);
    playDay(g);
    const r = g.lastResult!;
    deaths.push(r.dead.length);
    times.push(r.time);
    grades.push((r.big ? '大' : '') + r.grade);
    ambushes += r.ambushes;
    pins += r.pins;
    recruits += r.recruits;
    sunk += r.sunk;
    if ((g.phase as string) === 'result') nextDay(g);
  }
  return { g, deaths, times, ambushes, recruits, pins, grades, sunk, earned, sent };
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
    expect(place(g, 8, 8, 'wall')).toBe(true);
    expect(place(g, 8, 8, 'wall')).toBe(false);
    expect(place(g, HQ.x, HQ.y, 'wall')).toBe(false);
    expect(upgrade(g, 8, 8)).toBe(true);
    expect(g.money).toBe(m0 - 10 - 20);
    expect(sell(g, 8, 8)).toBe(true);
    expect(g.money).toBe(m0 - 30 + 27);
  });

  it('傷んだ物は直してからでないと強化できない', () => {
    const g = newGame(7);
    place(g, 8, 8, 'wall');
    const st = at(g, 8, 8)!;
    st.hp = 10;
    expect(upgrade(g, 8, 8)).toBe(false);
    expect(repair(g, 8, 8)).toBe(true);
    expect(upgrade(g, 8, 8)).toBe(true);
  });

  it('崩れた土のうのマスは、建築中は持ち場にできない。襲撃で崩れた所にいた兵士は、終わったら空いたマスへ移る', () => {
    const g = newGame(8);
    place(g, 8, 8, 'wall');
    at(g, 8, 8)!.hp = 0;
    const s = g.soldiers[0];
    expect(setPost(g, s.id, 8, 8)).toBe(false);
    // 襲撃中に崩れた所へ移されて、そのまま終わった場合
    startRaid(g);
    s.post = { x: 8, y: 8 };
    g.raid!.spawns = [];
    g.raid!.enemies = [];
    step(g, 0.1);
    expect(g.phase).toBe('result');
    expect(s.post).not.toEqual({ x: 8, y: 8 });
    expect(at(g, s.post.x, s.post.y)?.kind).not.toBe('wall');
  });

  it('まとめて直す：お金が足りなければ直せるだけ直す', () => {
    const g = newGame(9);
    g.money = 1000;
    for (const p of ring(g, 3)) place(g, p.x, p.y, 'wall');
    for (const p of ring(g, 3)) at(g, p.x, p.y)!.hp = 0;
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
    place(g, 8, 9, 'wall');
    place(g, 9, 9, 'tower');
    expect(canStand(g, 8, 9)).toBe(false);
    expect(setPost(g, g.soldiers[0].id, 9, 9)).toBe(true);
    expect(g.soldiers[0].post).toEqual({ x: 9, y: 9 });
  });

  it('囲いに穴があれば敵は回り込み、なければ壁を壊しに来る', () => {
    const g = newGame(5);
    g.money = 99999;
    for (const p of ring(g, 3)) place(g, p.x, p.y, 'wall');
    startRaid(g);
    updateFlow(g);
    const corner = (HQ.y - 4) * W + HQ.x - 4;
    const closed = g.raid!.flow[corner];
    g.phase = 'build';
    const hole = ring(g, 3).find((p) => p.x === HQ.x - 3 && p.y === HQ.y)!;
    sell(g, hole.x, hole.y); // 西の辺に穴をあける
    g.phase = 'raid';
    updateFlow(g);
    const open = g.raid!.flow[corner];
    expect(open).toBeLessThan(closed);
    // 道のりは有限（壁は壊せる）
    expect(closed).toBeLessThan(1e8);
    expect(at(g, hole.x, hole.y)).toBe(null);
  });

  it('盾兵は地上からの弾に強いが、塔の上からの弾は防げない', () => {
    expect(shieldK({ kind: 'shield' }, false)).toBeLessThan(1);
    expect(shieldK({ kind: 'shield' }, true)).toBe(1);
  });

  it('指示はすぐ届く', () => {
    const g = newGame(6);
    startRaid(g);
    issue(g, { type: 'fallback', on: true });
    expect(g.raid!.fallback).toBe(true);
  });

  it('部隊は部下から傷を受け、本部で補充すると戻る', () => {
    const g = newGame(7);
    startRaid(g);
    const s = g.soldiers[0];
    const full = s.hp;
    s.members = 1;
    issue(g, { type: 'resupply', soldierId: s.id });
    expect(s.resupply).not.toBeNull();
    const back = { ...s.resupply! };
    for (let i = 0; i < 300 && s.resupply; i++) step(g, 0.1);
    expect(s.members).toBe(s.maxMembers);
    expect(s.hp).toBe(full);
    expect(s.post).toEqual(back);
  });

  it('視界：遠くの敵は見えない。索敵塔で見える', () => {
    const g = newGame(9);
    expect(seenByUs(g, 0, 12)).toBe(false);
    const s0 = g.soldiers[0];
    s0.face = 0;
    s0.weapon = 'sniper';
    // 細い扇：正面の遠くは見えて、横は見えない
    expect(inCone(g, s0, s0.x + 6, s0.y)).toBe(true);
    expect(inCone(g, s0, s0.x, s0.y + 3)).toBe(false);
    s0.weapon = 'shotgun';
    expect(inCone(g, s0, s0.x + 1.6, s0.y + 1.6)).toBe(true);
    expect(inCone(g, s0, s0.x + 4, s0.y)).toBe(false);
    expect(CENTER).toBe(12);
    expect(place(g, 7, 12, 'light')).toBe(true);
    expect(seenByUs(g, 1.5, 12.5)).toBe(true);
  });

  it('奇襲：バレていない部隊の一撃は強く、撃つとバレる', () => {
    const g = newGame(10);
    startRaid(g);
    const s = g.soldiers[0];
    expect(isRevealed(g, s)).toBe(false);
    s.revealUntil = g.raid!.t + REVEAL_TIME;
    expect(isRevealed(g, s)).toBe(true);
    expect(AMBUSH).toBeGreaterThan(1);
  });

  it('練度：生き延びると上がり、新兵で補充すると下がってお金がかかる', () => {
    const g = newGame(11);
    startRaid(g);
    const s = g.soldiers[0];
    s.members = 1;
    g.raid!.spawns = [];
    g.raid!.enemies = [];
    for (let i = 0; i < 2000 && g.phase === 'raid'; i++) step(g, 0.1);
    // 1上がって、新兵2人で2下がる
    expect(s.drill).toBe(0);
    expect(s.members).toBe(s.maxMembers);
    expect(g.lastResult!.recruits).toBe(2);
    expect(g.soldiers[1].drill).toBe(1);
  });

  it('制圧：撃たれ続けると伏せる。盾兵は伏せない', () => {
    const g = newGame(12);
    startRaid(g);
    const s = g.soldiers[0];
    const mk = (kind: 'landing' | 'shield') =>
      ({ id: 900 + g.raid!.enemies.length, boat: 0, aboard: false, kind, dir: 0, x: 9, y: 9, hp: 999, maxHp: 999, captain: false, landed: true, cd: 9 }) as const;
    g.raid!.enemies.push({ ...mk('landing') }, { ...mk('shield') });
    const [a, b] = g.raid!.enemies.slice(-2);
    for (let i = 0; i < 6; i++) {
      hitForTest(g, s, a, 1, 0.25);
      hitForTest(g, s, b, 1, 0.25);
    }
    expect(a.pinned).toBeGreaterThan(0);
    expect(b.pinned ?? 0).toBe(0);
    expect(suppSlow(b)).toBeLessThan(1);
  });

  it('高い所（見張り台）から撃つと射程が伸びる', () => {
    expect(HIGH_BONUS).toBeGreaterThan(0);
    const g = newGame(8);
    const s = g.soldiers[0];
    expect(place(g, s.post.x, s.post.y, 'perch')).toBe(true);
    startRaid(g);
    expect(onHigh(g, s)).not.toBeNull();
  });

  it('要塞の広さ：最初は10×10、本部を上げると四方に2列ずつ広がり、置いた物の位置は変わらない', () => {
    const g = newGame(13);
    expect(baseRange(g).size).toBe(10);
    place(g, 8, 8, 'wall');
    g.bigWins = 1;
    g.money = 9999;
    expect(raiseHq(g)).toBe(true);
    expect(raiseHq(g)).toBe(false); // 大襲撃に1回勝っただけなら Lv2 まで
    expect(baseRange(g).size).toBe(12);
    expect(at(g, 8, 8)?.kind).toBe('wall');
    expect(W).toBe(24);
  });

  it('襲撃の日程：大襲撃は10日ごと。小襲撃は2〜3日あけ、大襲撃の前の日にはない。あいだに2〜3回', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const days = makeSchedule(seed, 30);
      expect(days.filter(isBigRaid)).toEqual([10, 20, 30]);
      let prev = 0;
      for (const d of days) {
        if (!isBigRaid(d)) {
          expect([2, 3]).toContain(d - prev);
          expect(d % 10).not.toBe(9);
        }
        prev = d;
      }
      for (const b of [10, 20, 30]) {
        const n = days.filter((d) => d > b - 10 && d < b).length;
        expect(n).toBeGreaterThanOrEqual(2);
        expect(n).toBeLessThanOrEqual(3);
      }
    }
  });

  it('しまう：置いた物を手持ちに戻し、置き直すとお金はかからない（強化もそのまま）', () => {
    const g = newGame(14);
    place(g, 8, 8, 'wall');
    upgrade(g, 8, 8);
    const m = g.money;
    expect(stow(g, 8, 8)).toBe(true);
    expect(at(g, 8, 8)).toBe(null);
    expect(place(g, 9, 8, 'wall')).toBe(true);
    expect(g.money).toBe(m);
    expect(at(g, 9, 8)!.lv).toBe(2);
    place(g, 15, 15, 'spike');
    expect(stowAll(g)).toBe(2);
    expect(g.stock.length).toBe(2);
  });

  it('雇う：武器の違う3人から選ぶ', () => {
    const g = newGame(15);
    const c = candidates(g);
    expect(new Set(c.map((x) => x.weapon)).size).toBe(3);
    g.soldiers.pop(); // Lv1 は4部隊まで
    const s = hire(g, 2)!;
    expect(s.weapon).toBe(c[2].weapon);
  });

  it('評価：減点が少ないほど高い。報酬は評価で決まる', () => {
    const clean = gradeRaid({ hqLoss: 0, hqMax: 500, structCost: 0, lostMembers: 0, leadersDown: 0, ammoUsed: 0, left: 0 });
    expect(clean.grade).toBe('S');
    const bad = gradeRaid({ hqLoss: 400, hqMax: 500, structCost: 300, lostMembers: 10, leadersDown: 1, ammoUsed: 300, left: 5 });
    expect(bad.grade).toBe('C');
  });

  it('くじ：1日1回、手持ちの30%まで。運0の期待値は0.44', () => {
    const g = newGame(16);
    expect(lotteryEV(0)).toBeCloseTo(0.44, 2);
    expect(lotteryEV(8)).toBeGreaterThan(1);
    expect(lotteryEV(7)).toBeLessThan(1);
    const r = lottery(g, 99999)!;
    expect(r.bet).toBe(240);
    expect(lottery(g, 10)).toBe(null);
  });

  it('見つけるまで船は分からない：視界に入ったら報告が出て、進路が分かる', () => {
    const g = newGame(21);
    while (!isRaidDay(g)) nextDay(g);
    // 四方の縁に1部隊ずつ（外を向く）
    const posts = [{ x: 12, y: 8 }, { x: 15, y: 12 }, { x: 11, y: 15 }, { x: 8, y: 11 }];
    g.soldiers.forEach((s, i) => setPost(g, s.id, posts[i].x, posts[i].y));
    startRaid(g);
    let spottedAt = -1;
    let hidden = 0;
    for (let i = 0; i < 600 && g.phase === 'raid'; i++) {
      step(g, 0.1);
      for (const b of g.raid?.boats ?? []) {
        if (!b.spotted) {
          hidden++;
          expect(g.reports.some((r) => r.text === `${DIR(b.dir)}から${BOATS_NAME(b.kind)}！` && r.at && Math.hypot(r.at.x - b.x, r.at.y - b.y) < 0.01)).toBe(false);
        } else if (spottedAt < 0) spottedAt = g.raid!.t;
      }
    }
    expect(hidden).toBeGreaterThan(0);
    expect(spottedAt).toBeGreaterThan(0);
  });

  it('予報の方角は「らしい」までで、外れることがある', () => {
    let miss = 0;
    let n = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const g = newGame(seed);
      const d = g.raidDays[0];
      const f = forecast(g, d);
      expect(f.lean).toMatch(/らしい|つかめない/);
      const p = planRaid(g, d);
      const top = [0, 1, 2, 3].sort((a, b) => p.count[b] - p.count[a])[0];
      if (f.lean.endsWith('らしい')) {
        n++;
        if (!f.lean.startsWith(['北', '東', '南', '西'][top])) miss++;
      }
    }
    expect(miss).toBeGreaterThan(0);
    expect(miss).toBeLessThan(n);
  });

  it('扇の形：アサルト60°、ショットガン110°、スナイパー20°', () => {
    expect(WEAPONS.assault.half * 2).toBe(60);
    expect(WEAPONS.shotgun.half * 2).toBe(110);
    expect(WEAPONS.sniper.half * 2).toBe(20);
  });

  it('派遣：毎朝3件。大襲撃の日は来ない。出した部隊はその日の襲撃にいない', () => {
    const g = newGame(3);
    expect(g.offers.length).toBe(3);
    const big = newGame(3);
    big.day = 10;
    expect(makeOffers(big).length).toBe(0);
    const s = g.soldiers[0];
    expect(dispatch(g, 0, s.id)).toBe(true);
    expect(dispatch(g, 1, s.id)).toBe(false); // 同じ部隊は2件に出せない
    expect(recall(g, 0)).toBe(true);
    expect(dispatch(g, 0, s.id)).toBe(true);
    while (!isRaidDay(g)) {
      nextDay(g);
      g.offers.forEach((_, i) => recall(g, i));
    }
    if (g.soldiers[0].away === 0) dispatch(g, 0, g.soldiers[0].id);
    const out = g.offers.find((o) => o.squadId !== null);
    if (out) {
      startRaid(g);
      expect(g.soldiers.some((x) => x.id === out.squadId)).toBe(false);
    }
  });

  it('任務の結果は強さと必要な強さの差で決まる', () => {
    expect(predict(7, 7).outcome).toBe('safe');
    expect(predict(6, 7).outcome).toBe('minor');
    expect(predict(5, 7).outcome).toBe('minor');
    expect(predict(4, 7).outcome).toBe('bad');
    expect(predict(4, 7).rewardMult).toBe(0.5);
    expect(STAR_NEED.slice(1)).toEqual([5, 7, 9, 11, 13]);
    expect(missionBase(1)).toBe(77);
    expect(dailyIncome(1)).toBe(55);
  });

  it('足りない任務に出すと、部下がけがをして2日休む。帰ると報酬が入る', () => {
    const g = newGame(5);
    const s = g.soldiers[0];
    g.offers = [{ kind: 'escort', star: 3, need: strengthOf(s) + 1, reward: 200, squadId: null }];
    dispatch(g, 0, s.id);
    const day = g.day;
    const m0 = g.money;
    const before = s.members;
    // 襲撃のない日として進める
    g.raidDays = g.raidDays.filter((d) => d !== day);
    departAll(g);
    expect(s.away).toBe(day + 1);
    nextDay(g);
    expect(s.away).toBe(0);
    expect(s.members).toBe(before - 1);
    expect(s.hurtMembers).toBe(1);
    expect(g.money).toBeGreaterThanOrEqual(m0 + 200 + dailyIncome(g.day));
    g.raidDays = g.raidDays.filter((d) => d > g.day + 3);
    nextDay(g);
    nextDay(g);
    expect(s.members).toBe(before);
    expect(s.hurtMembers).toBe(0);
  });

  it('借金：限度まで借りられ、利子は毎朝1%', () => {
    const g = newGame(2);
    g.raidDays = [];
    let n = 0;
    while (borrow(g)) n++;
    expect(n * 100).toBe(debtLimit(g));
    expect(repay(g)).toBe(true);
    const d = g.debt;
    nextDay(g);
    expect(g.debt).toBe(d + Math.ceil(d * 0.01));
  });

  it('ふつうに建てれば序盤はしのげる（バランスの目安）', () => {
    const N = 40;
    let won = 0;
    const lostDays: number[] = [];
    let deaths = 0;
    const times: number[] = [];
    let amb = 0;
    let rec = 0;
    let pin = 0;
    let days = 0;
    let sunk = 0;
    const gradeCount: Record<string, number> = {};
    let fame = 0;
    let earned = 0;
    let sent = 0;
    for (let seed = 1; seed <= N; seed++) {
      const r = playAll(seed);
      earned += r.earned;
      sent += r.sent;
      sunk += r.sunk;
      for (const k of r.grades) gradeCount[k] = (gradeCount[k] ?? 0) + 1;
      if (r.g.phase === 'won') fame += r.g.fame;
      amb += r.ambushes;
      rec += r.recruits;
      pin += r.pins;
      days += r.times.length;
      if (r.g.phase === 'won') won++;
      else lostDays.push(r.g.day);
      deaths += r.deaths.reduce((a, b) => a + b, 0);
      times.push(...r.times);
    }
    const avgT = times.reduce((a, b) => a + b, 0) / times.length;
    console.log(
      `[TD試作] ${N}回中 ${won}回クリア / 負けた日 ${JSON.stringify(lostDays.sort((a, b) => a - b))} / 1回あたり死者 ${(deaths / N).toFixed(1)}人 / 襲撃の長さ 平均${avgT.toFixed(0)}秒 / 襲撃1回あたり 奇襲${(amb / days).toFixed(1)}回・新兵${(rec / days).toFixed(1)}人・伏せた敵${(pin / days).toFixed(1)}回・沈めた船${(sunk / days).toFixed(1)} / 評価 ${JSON.stringify(gradeCount)} / クリア時の名声 平均${(fame / Math.max(1, won)).toFixed(1)} / 派遣 1回あたり${(sent / N).toFixed(1)}件・任務の報酬${(earned / N).toFixed(0)}`,
    );
    expect(lostDays.every((d) => d > 5)).toBe(true);
    expect(won).toBeGreaterThan(N * 0.25);
  }, 600000);
});
