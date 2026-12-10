import { CHAR, type Position } from './characters';
import { RAID_EVERY, WEEK_MS, weeksToRaid } from './clock';
import { addFatigue, fatigueGain } from './ops/fatigue';
import { GUNS } from './ops/gear';
import { packOf, weaponOf } from './ops/equipment';
import {
  RAID_BASE_X, RAID_SHORE_X, createSortie, defaultLoad, makeEnemy, pistolRoundsLeft, roundsLeft, squadTaken,
  type Fighter, type Sortie, type SquadChoice,
} from './ops/sortie';
import type { Mission } from './missions';
import { rng } from './rng';
import { REPAIR_WORK } from './repair';
import { FORT, NIGHT_ACC, guardOf, lightOf, mineDmgOf, slowOf, weaponDmg, type PostId } from './fortify';
import { GUNS as GUN_TABLE } from './ops/gear';
import { FACILITY, type FacilityId, type GameState, type Resources } from './types';

/**
 * 襲撃：8週ごとに、敵が基地に上がってくる。持ち場に隊員を置いて、ウェーブを迎え撃つ。
 * 戦いそのものは ops/sortie.ts の raidStep（味方は持ち場から動かない）。
 */

export const RAID_NOTICE_WEEKS = 3;
export const MAX_WAVES = 5;
/** 撃退したウェーブ1つあたりの報酬 */
export const PARTS_PER_WAVE = 1;
export const FAME_PER_WAVE = 10;
/** 襲撃で倒れた隊員の重傷 */
export const RAID_INJURY_WEEKS = 3;

export type RaidTrait = 'infantry' | 'sniper' | 'gunner';
export const RAID_TRAIT_NAME: Record<RaidTrait, string> = { infantry: '歩兵が多い', sniper: '狙撃兵がいる', gunner: '機関銃手がいる' };

export type { PostId };
export interface PostDef {
  id: PostId;
  name: string;
  position: Position;
  x: number;
  ys: [number, number];
}
/** 持ち場（右ほど海に近い）。各2人 */
export const POSTS: PostDef[] = [
  { id: 'pier', name: '桟橋', position: 'front', x: 470, ys: [105, 195] },
  { id: 'nest', name: '機銃座', position: 'mid', x: 320, ys: [85, 215] },
  { id: 'roof', name: '屋上', position: 'back', x: 175, ys: [70, 230] },
];
export const POST = Object.fromEntries(POSTS.map((p) => [p.id, p])) as Record<PostId, PostDef>;
export const POST_SLOTS = 2;

export interface RaidPick {
  mercId: number;
  post: PostId;
}

export interface RaidPlan {
  night: number;
  waves: number;
  big: boolean;
  trait: RaidTrait;
  target: FacilityId;
  /** その夜の週（0 が 1月 第1週） */
  week: number;
}

/** 次の襲撃が何夜目か（襲撃の週も含む） */
export function nextNight(s: GameState): number {
  return Math.floor((s.week + weeksToRaid(s.week) - (raidDue(s) ? RAID_EVERY : 0)) / RAID_EVERY);
}

/** 狙われうる施設（建っていて、生産しているもの） */
const TARGETS: FacilityId[] = ['arsenal', 'medbay', 'farm', 'hq'];

export function raidPlan(s: GameState, night: number): RaidPlan {
  const r = rng(9001 + night * 7919);
  const built = TARGETS.filter((t) => s.platforms.some((p) => p.facility?.type === t));
  const target = built.length ? r.pick(built) : 'hq';
  const trait = r.pick(['infantry', 'sniper', 'gunner'] as RaidTrait[]);
  return {
    night,
    waves: Math.min(MAX_WAVES, 3 + Math.floor((night - 1) / 2)),
    big: night % 5 === 0,
    trait,
    target,
    week: night * RAID_EVERY,
  };
}

/** 襲撃の週で、まだ迎え撃っていない */
export function raidDue(s: GameState): boolean {
  return s.week > 0 && s.week % RAID_EVERY === 0 && s.raidDoneWeek !== s.week;
}

/** 予告を出すか（3週前から） */
export const raidNoticeOn = (s: GameState) => raidDue(s) || weeksToRaid(s.week) <= RAID_NOTICE_WEEKS;

export const facilityName = (id: FacilityId) => FACILITY[id].name;

/** 持ち場の選び方：武器の立ち位置の持ち場に、空いていれば入れる */
export function postFor(position: Position): PostId {
  return POSTS.find((p) => p.position === position)!.id;
}

/** 隊員の武器の立ち位置 */
export function weaponPosition(gun: keyof typeof GUNS): Position {
  if (gun === 'smg' || gun === 'sg' || gun === 'hg') return 'front';
  if (gun === 'ar' || gun === 'dmr') return 'mid';
  return 'back';
}

export function raidPrepBlocker(s: GameState, picks: RaidPick[]): string | null {
  if (picks.length === 0) return '持ち場に隊員を置く';
  for (const p of POSTS) if (picks.filter((x) => x.post === p.id).length > POST_SLOTS) return `${p.name}は${POST_SLOTS}人まで`;
  return null;
}

/** 敵は何人ずつ、何秒おきに上がってくるか */
const GROUP = 4;
const GROUP_EVERY = 7;

/** 敵の強さ（任務の★に相当） */
const raidStars = (night: number) => Math.min(5, 1 + Math.floor(night / 2));

function spawnWave(so: Sortie) {
  const rd = so.raid!;
  const plan = { night: rd.night, big: rd.big, trait: rd.trait as RaidTrait };
  const r = so.r;
  const stars = raidStars(plan.night);
  let id = Math.max(100, ...so.enemies.map((e) => e.id));
  const w = rd.wave;
  const grunts = Math.min(28, 8 + w * 3 + plan.night + (plan.trait === 'infantry' ? 3 : 0));
  const elites = (w >= 2 ? 1 + Math.floor(plan.night / 3) : 0) + (plan.trait !== 'infantry' && w >= 2 ? 1 : 0);
  const spawnX = () => RAID_SHORE_X + r.range(120, 300);
  const y = () => r.range(50, 250);
  const list: Fighter[] = [];
  for (let k = 0; k < grunts; k++) {
    const e = makeEnemy(++id, 'grunt', stars, spawnX(), y(), r);
    // 3人に1人くらいは、持ち場を抜けて施設を狙う（突破役）
    if (k % 3 === 2) Object.assign(e, { reinf: true, rusher: true, speed: 55 });
    list.push(e);
  }
  for (let k = 0; k < elites; k++) {
    const gun = plan.trait === 'sniper' ? 'sr' : plan.trait === 'gunner' ? 'mg' : undefined;
    list.push(makeEnemy(++id, 'elite', stars, spawnX() + 60, y(), r, gun));
  }
  if (plan.big && w === rd.waves) list.push(makeEnemy(++id, 'boss', stars, RAID_SHORE_X + 330, 150, r));
  // 前のウェーブの倒れた敵は片づける
  so.enemies = so.enemies.filter((e) => e.alive);
  // 群れ（4人ずつ）に分けて、7秒おきに上がってくる。精鋭と指揮官は最後の群れ
  rd.queue = list.map((e, i) => ({ at: so.t + Math.floor(i / GROUP) * GROUP_EVERY, e }));
}

/** 襲撃の戦いを作る */
export function createRaid(s: GameState, picks: RaidPick[], now: number): Sortie {
  const plan = raidPlan(s, nextNight(s));
  const choices: SquadChoice[] = picks.map((p) => {
    const m = s.mercs.find((x) => x.id === p.mercId)!;
    return { mercId: p.mercId, load: defaultLoad(packOf(m).capacity, weaponOf(m).type, 99999, 2) };
  });
  const mission: Mission = {
    id: -1, kind: 'assault', title: `第${plan.night}夜の襲撃`, client: '', stars: raidStars(plan.night), enemies: [], wave2: [],
    rewards: {}, timeLimit: 0, expiresAt: 0, seed: 4242 + plan.night * 131,
  };
  const so = createSortie(s, mission, choices, now, POSTS.length * POST_SLOTS);
  so.enemies = [];
  so.props = [];
  so.place = '本部';
  so.squadX = 260;
  const spots: Record<number, { x: number; y: number; post: string }> = {};
  for (const post of POSTS) {
    const here = picks.map((p, i) => ({ p, a: so.allies[i] })).filter((x) => x.p.post === post.id && x.a);
    here.forEach(({ a }, k) => {
      spots[a.id] = { x: post.x, y: post.ys[k], post: post.id };
      a.x = post.x;
      a.y = post.ys[k];
      // 土嚢（見た目）
      so.props.push({ x: post.x + 22, y: post.ys[k], w: 12, h: 30, kind: 'sandbag' });
    });
  }
  const taken = squadTaken(so);
  const baseMax = 400 + plan.night * 80;
  so.raid = {
    night: plan.night, big: plan.big, waves: plan.waves, wave: 1, phase: 'battle', wavesCleared: 0,
    targetName: facilityName(plan.target), baseHp: baseMax, baseMax,
    spots, critical: [], pulled: [],
    stockAmmo: Math.max(0, Math.floor(s.resources.ammo) - taken.ammo - taken.pistol),
    stockKits: Math.max(0, Math.floor(s.resources.medkit) - taken.medkits), stationKits: 0,
    reserve: s.mercs.filter((m) => !picks.some((p) => p.mercId === m.id)).map((m) => m.id),
    trait: plan.trait,
    slow: 1, mines: [], crew: {}, queue: [],
  };
  applyForts(s, so, picks);
  // 兵器の弾帯が倉庫の弾より多ければ、本数を減らす
  for (const a of so.allies) {
    if (!so.raid.crew[a.id]) continue;
    while (a.ammo > 0 && squadTaken(so).ammo + squadTaken(so).pistol > s.resources.ammo) {
      a.ammo -= 1;
      a.ammoTaken -= 1;
    }
  }
  // 兵器に付いた隊員は弾帯を持ち出すので、倉庫の残りを数え直す
  const t2 = squadTaken(so);
  so.raid.stockAmmo = Math.max(0, Math.floor(s.resources.ammo) - t2.ammo - t2.pistol);
  spawnWave(so);
  return so;
}

/** 防衛兵器と設備を、戦いに入れる */
function applyForts(s: GameState, so: Sortie, picks: RaidPick[]) {
  const rd = so.raid!;
  const fort = (uid: number | null) => (uid === null ? undefined : s.forts.find((f) => f.uid === uid));
  const placed = POSTS.flatMap((p) => s.posts[p.id].devices.map((uid) => ({ post: p, f: fort(uid) }))).filter((x) => x.f);
  // 夜：サーチライトや照明弾がないと、全員の命中が下がる
  const lights = placed.filter((x) => FORT[x.f!.id].effect === 'light').map((x) => lightOf(x.f!));
  const night = lights.length ? Math.max(...lights) : NIGHT_ACC;
  for (const a of so.allies) a.acc *= night;
  // 鉄条網：いちばん効くもの
  const slows = placed.filter((x) => FORT[x.f!.id].effect === 'slow').map((x) => slowOf(x.f!));
  rd.slow = slows.length ? Math.min(...slows) : 1;
  // 地雷：置いた持ち場の手前
  rd.mines = placed.filter((x) => FORT[x.f!.id].effect === 'mine').map((x, i) => ({
    uid: x.f!.uid, x: x.post.x + 140 + (i % 2) * 30, y: x.post.ys[i % 2], dmg: mineDmgOf(x.f!), used: false,
  }));
  for (const post of POSTS) {
    const here = so.allies.filter((a, i) => picks[i]?.post === post.id);
    // 土嚢・防壁：その持ち場の隊員が受けるダメージを減らす
    const guards = s.posts[post.id].devices.map((uid) => fort(uid)).filter((f) => f && FORT[f.id].effect === 'guard').map((f) => guardOf(f!));
    if (guards.length) for (const a of here) a.armorTaken *= Math.min(...guards);
    // 兵器：その持ち場でいちばん戦闘力の低い隊員が付く
    const w = fort(s.posts[post.id].weapon);
    if (!w || here.length === 0) continue;
    const d = FORT[w.id];
    const a = [...here].sort((x, y) => x.power - y.power)[0];
    const g = GUN_TABLE[d.gun!];
    Object.assign(a, {
      gun: d.gun!, weaponId: w.id, weaponName: `${d.name}${w.star ? `★${w.star}` : ''}`,
      // 付く人のランクにあまり左右されない
      acc: (d.acc ?? 0.6) * (0.9 + a.power / 500) * night,
      dmgMul: weaponDmg(w), rofMul: d.rof ?? 1, reloadMul: 1, apt: false, attAcc: [1, 1, 1], attachName: '',
      magSize: d.belt!, ammo: d.belts! - 1, roundsMain: d.belt!, mag: d.belt!, ammoTaken: d.belts!,
      sidearm: false,
    });
    void g;
    rd.crew[a.id] = d.name;
  }
}

// ───────── 合間の操作 ─────────

const inBattle = (a: Fighter) => a.state === 'fight' || a.state === 'hide';

/** 下げる：この夜はもう出ない。終わったら重傷 */
export function pullBack(so: Sortie, allyId: number): boolean {
  const rd = so.raid;
  const a = so.allies.find((x) => x.id === allyId);
  if (!rd || rd.phase !== 'break' || !a || !inBattle(a)) return false;
  a.state = 'out';
  if (!rd.pulled.includes(a.id)) rd.pulled.push(a.id);
  return true;
}

/** 救護所：倉庫のキット1つで、HPを半分まで戻す（瀕死は消えない） */
export function stationHeal(so: Sortie, allyId: number): boolean {
  const rd = so.raid;
  const a = so.allies.find((x) => x.id === allyId);
  if (!rd || rd.phase !== 'break' || !a || !inBattle(a) || rd.stockKits < 1 || a.hp >= a.maxHp * 0.5) return false;
  rd.stockKits -= 1;
  rd.stationKits += 1;
  a.hp = Math.round(a.maxHp * 0.5);
  a.lowWarned = false;
  return true;
}

/** 補給で入れられる弾倉の数（持ち出したときの本数まで） */
export function supplyNeed(a: Fighter): number {
  if (a.gun === 'hg') return 0;
  return Math.max(0, a.ammoTaken - a.ammo - (a.roundsMain > 0 ? 1 : 0));
}

/** 補給：倉庫の弾で、弾倉を持ち出したときの本数まで戻す */
export function supply(so: Sortie, allyId: number): number {
  const rd = so.raid;
  const a = so.allies.find((x) => x.id === allyId);
  if (!rd || rd.phase !== 'break' || !a || !inBattle(a)) return 0;
  const n = Math.min(supplyNeed(a), Math.floor(rd.stockAmmo / a.magSize));
  if (n <= 0) return 0;
  rd.stockAmmo -= n * a.magSize;
  a.ammo += n;
  a.ammoTaken += n;
  a.dry = false;
  a.outWarned = false;
  return n * a.magSize;
}

export function supplyAll(so: Sortie): number {
  return so.allies.reduce((sum, a) => sum + supply(so, a.id), 0);
}

/** 全員に補給するといくら使うか */
export function supplyAllCost(so: Sortie): number {
  return so.allies.filter(inBattle).reduce((sum, a) => sum + supplyNeed(a) * a.magSize, 0);
}

/** 次のウェーブへ */
export function nextWave(so: Sortie): boolean {
  const rd = so.raid;
  if (!rd || rd.phase !== 'break') return false;
  if (!so.allies.some(inBattle)) return false;
  rd.wave += 1;
  rd.phase = 'battle';
  spawnWave(so);
  return true;
}

// ───────── 結果 ─────────

export interface RaidSummary {
  result: 'win' | 'lose' | 'retreat';
  night: number;
  waves: number;
  wavesCleared: number;
  target: string;
  broken: boolean;
  gained: Partial<Resources>;
  ammoUsed: number;
  kitsUsed: number;
  dead: string[];
  injured: string[];
}

export function applyRaid(prev: GameState, so: Sortie, now: number): { state: GameState; summary: RaidSummary } {
  const s: GameState = structuredClone(prev);
  const rd = so.raid!;
  const plan = raidPlan(prev, rd.night);
  const result = so.outcome === 'win' ? 'win' : so.outcome === 'retreat' ? 'retreat' : 'lose';
  // 弾とキット：持ち出した分（補給を含む）を引き、生きている隊員の残りを戻す
  const tk = squadTaken(so);
  const back = so.allies.filter((a) => a.state !== 'dead');
  const ammo0 = s.resources.ammo;
  const kits0 = s.resources.medkit;
  s.resources.ammo = Math.max(0, s.resources.ammo - tk.ammo - tk.pistol) + back.reduce((x, a) => x + roundsLeft(a) + pistolRoundsLeft(a), 0);
  s.resources.medkit = Math.max(0, s.resources.medkit - tk.medkits - rd.stationKits) + back.reduce((x, a) => x + a.medkits, 0);
  const gained: Partial<Resources> = {};
  const add = (k: keyof Resources, v: number) => {
    if (!v) return;
    gained[k] = (gained[k] ?? 0) + v;
    s.resources[k] = (s.resources[k] ?? 0) + v;
  };
  add('parts', rd.wavesCleared * PARTS_PER_WAVE + (result === 'win' ? 1 : 0));
  add('fame', rd.wavesCleared * FAME_PER_WAVE);
  add('steel', so.kills * 2);
  const dead: string[] = [];
  const injured: string[] = [];
  for (const a of so.allies) {
    const merc = s.mercs.find((x) => x.id === a.mercId);
    if (!merc) continue;
    // 負けたときに倒れたままの隊員は、瀕死なら戦死、そうでなければ重傷
    const died = a.state === 'dead' || (a.state === 'down' && result === 'lose' && rd.critical.includes(a.id));
    if (died) {
      dead.push(merc.name);
      s.mercs = s.mercs.filter((x) => x.id !== merc.id);
      if (s.adjutant === merc.id) s.adjutant = null;
      continue;
    }
    addFatigue(s, merc, now, fatigueGain(so.t, a.dmgTaken / Math.max(1, a.maxHp)));
    merc.exp = (merc.exp ?? 0) + a.kills + rd.wavesCleared * 2;
    const hurt = a.state === 'down' || a.state === 'out' || rd.pulled.includes(a.id) || rd.critical.includes(a.id);
    if (hurt) {
      merc.injuredUntil = now + RAID_INJURY_WEEKS * WEEK_MS;
      injured.push(merc.name);
    }
    if (result === 'win') merc.trust = Math.min(100, merc.trust + 4);
  }
  // 負け・撤退：狙われた施設が壊れる
  const broken = result !== 'win';
  if (broken) {
    const p = s.platforms.find((x) => x.facility?.type === plan.target);
    if (p?.facility) {
      p.facility.repairLeft = REPAIR_WORK;
      p.facility.repairCrew = [];
    }
  }
  // 使った地雷はなくなる
  const used = rd.mines.filter((m) => m.used).map((m) => m.uid);
  if (used.length) {
    s.forts = s.forts.filter((f) => !used.includes(f.uid));
    for (const p of POSTS) s.posts[p.id].devices = s.posts[p.id].devices.filter((u) => !used.includes(u));
  }
  s.raidDoneWeek = s.week;
  s.raidNight = rd.night;
  const head = result === 'win' ? '撃退' : result === 'retreat' ? '撤退' : '突破された';
  s.noticeSeq += 1;
  s.notices = [...s.notices, {
    id: s.noticeSeq, at: now,
    text: `第${rd.night}夜の襲撃：${head}（ウェーブ ${rd.wavesCleared}/${rd.waves}${dead.length ? `・戦死 ${dead.join('・')}` : ''}${broken ? `・${rd.targetName}が壊れた` : ''}）`,
  }].slice(-20);
  return {
    state: s,
    summary: {
      result, night: rd.night, waves: rd.waves, wavesCleared: rd.wavesCleared, target: rd.targetName, broken, gained,
      ammoUsed: Math.max(0, Math.round(ammo0 - s.resources.ammo)), kitsUsed: Math.max(0, Math.round(kits0 - s.resources.medkit)), dead, injured,
    },
  };
}

/** 持ち場の初期案：武器の立ち位置の持ち場へ、戦闘力の高い順に2人ずつ */
export function autoPicks(s: GameState, ids: number[], power: (id: number) => number): RaidPick[] {
  const picks: RaidPick[] = [];
  const sorted = [...ids].sort((a, b) => power(b) - power(a));
  for (const id of sorted) {
    const m = s.mercs.find((x) => x.id === id)!;
    const want = postFor(weaponPosition(weaponOf(m).type));
    const order = [want, ...POSTS.map((p) => p.id).filter((p) => p !== want)];
    const post = order.find((p) => picks.filter((x) => x.post === p).length < POST_SLOTS);
    if (post) picks.push({ mercId: id, post });
  }
  return picks;
}

/** キャラの立ち位置（あれば） */
export const charPosition = (charId?: string): Position | null => (charId && CHAR[charId] ? CHAR[charId].position : null);
