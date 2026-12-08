import { AMMO, COUNTER, EMPTY_MULT, WEAPON, fullLoadout, statsOf, type AmmoKind, type Branch, type Loadout } from './military';
import { ENEMY_SCALE, type Mission } from './missions';
import { rng, type Rng } from './rng';

export const FIELD_W = 600;
export const FIELD_H = 200;
export const DT = 0.1;
const WAVE2_AT = 25;
export const LOST_CHANCE = 0.25;

export interface BUnit {
  id: number;
  side: 'ally' | 'enemy';
  weaponId: string | null; // null = 輸送船
  uid?: number; // 自軍の所持兵器ID
  branch: Branch;
  hpMax: number;
  hp: number;
  atk: number;
  range: number;
  speed: number;
  interval: number;
  cooldown: number;
  x: number;
  y: number;
  loaded: Loadout;
  ammo: Loadout;
  spawnAt: number;
  convoy?: boolean;
  structure?: boolean; // 防衛設備
  stealth?: boolean;
  rare?: boolean;
}

export interface ShotFx {
  t: number;
  from: { x: number; y: number };
  to: { x: number; y: number };
  kind: AmmoKind | 'empty';
  side: 'ally' | 'enemy';
}

export type Outcome = 'win' | 'lose' | 'retreat' | null;

export interface Battle {
  mission: Mission;
  t: number;
  units: BUnit[];
  fx: ShotFx[];
  outcome: Outcome;
  reason: string;
  rand: Rng;
  defense?: boolean;
}

export interface SquadEntry {
  uid: number;
  weaponId: string;
  hp: number; // 0..1
  loadout: Loadout;
  atkMult?: number; // 乗員による補正
}

let seq = 0;
function makeUnit(side: 'ally' | 'enemy', weaponId: string, x: number, y: number, hpFrac: number, loadout: Loadout, spawnAt = 0, scale = 1): BUnit {
  const s = statsOf(weaponId);
  const hpMax = Math.round(s.hp * scale);
  return {
    id: ++seq,
    side,
    weaponId,
    branch: s.branch,
    hpMax,
    hp: Math.max(1, Math.round(hpMax * hpFrac)),
    atk: s.atk * scale,
    range: s.range,
    speed: s.speed,
    interval: s.interval,
    cooldown: 0.3 + (seq % 5) * 0.2,
    x,
    y,
    loaded: { ...loadout },
    ammo: { ...loadout },
    spawnAt,
    stealth: s.stealth,
    rare: s.rare,
  };
}

const laneY = (i: number, n: number) => Math.round(((i + 0.5) / n) * (FIELD_H - 30) + 15);

export function createBattle(mission: Mission, squad: SquadEntry[]): Battle {
  seq = 0;
  const units: BUnit[] = [];
  squad.forEach((e, i) => {
    const u = makeUnit('ally', e.weaponId, 110 + (i % 2) * 26, laneY(i, squad.length), e.hp, e.loadout);
    u.uid = e.uid;
    u.atk *= e.atkMult ?? 1;
    units.push(u);
  });
  if (mission.kind === 'escort') {
    units.push({
      id: ++seq, side: 'ally', weaponId: null, branch: 'armor', hpMax: 300 + 60 * mission.stars, hp: 300 + 60 * mission.stars,
      atk: 0, range: 0, speed: 0, interval: 1, cooldown: 99, x: 26, y: FIELD_H / 2, loaded: {}, ammo: {}, spawnAt: 0, convoy: true,
    });
  }
  const scale = ENEMY_SCALE[Math.max(0, Math.min(4, mission.stars - 1))];
  mission.enemies.forEach((id, i) => {
    units.push(makeUnit('enemy', id, FIELD_W - 110 - (i % 2) * 26, laneY(i, mission.enemies.length), 1, fullLoadout(id), 0, scale));
  });
  mission.wave2.forEach((id, i) => {
    units.push(makeUnit('enemy', id, FIELD_W - 20 - (i % 2) * 20, laneY(i, mission.wave2.length), 1, fullLoadout(id), WAVE2_AT, scale));
  });
  return { mission, t: 0, units, fx: [], outcome: null, reason: '', rand: rng(mission.seed * 31 + 7) };
}

export const isActive = (b: Battle, u: BUnit) => u.hp > 0 && b.t >= u.spawnAt;

const dist = (a: BUnit, b: BUnit) => Math.hypot(a.x - b.x, a.y - b.y);

function bestKind(u: BUnit, target: Branch): AmmoKind | null {
  let best: AmmoKind | null = null;
  let score = -1;
  for (const [k, n] of Object.entries(u.ammo) as [AmmoKind, number][]) {
    if (!n || n <= 0) continue;
    const v = AMMO[k].vs[target];
    if (v > score) {
      score = v;
      best = k;
    }
  }
  return best;
}

function pickTarget(b: Battle, u: BUnit): BUnit | null {
  let best: BUnit | null = null;
  let bestScore = Infinity;
  for (const o of b.units) {
    if (o.side === u.side || !isActive(b, o)) continue;
    // 相性が良い相手ほど近く感じる
    const mult = (COUNTER[u.branch][o.branch] * (o.convoy ? 1.3 : 1)) / (o.stealth ? 3 : 1);
    const score = dist(u, o) / mult;
    if (score < bestScore) {
      bestScore = score;
      best = o;
    }
  }
  return best;
}

export function step(b: Battle) {
  if (b.outcome) return;
  b.t = Math.round((b.t + DT) * 1000) / 1000;
  for (const u of b.units) {
    if (!isActive(b, u) || u.convoy) continue;
    u.cooldown -= DT;
    const target = pickTarget(b, u);
    if (!target) continue;
    const d = dist(u, target);
    if (d > u.range) {
      const move = Math.min(u.speed * DT, d - u.range * 0.9);
      u.x += ((target.x - u.x) / d) * move;
      u.y += ((target.y - u.y) / d) * move;
      continue;
    }
    if (u.cooldown > 0) continue;
    u.cooldown = u.interval;
    const kind = bestKind(u, target.branch);
    let dmg = u.atk * COUNTER[u.branch][target.branch] * b.rand.range(0.9, 1.1);
    if (kind) {
      dmg *= AMMO[kind].vs[target.branch];
      u.ammo[kind] = (u.ammo[kind] ?? 0) - 1;
    } else {
      dmg *= EMPTY_MULT;
    }
    target.hp = Math.max(0, target.hp - dmg);
    b.fx.push({ t: b.t, from: { x: u.x, y: u.y }, to: { x: target.x, y: target.y }, kind: kind ?? 'empty', side: u.side });
  }
  b.fx = b.fx.filter((f) => b.t - f.t < 0.4);
  judge(b);
}

function judge(b: Battle) {
  const allies = b.units.filter((u) => u.side === 'ally' && !u.convoy && u.hp > 0);
  const enemiesLeft = b.units.filter((u) => u.side === 'enemy' && u.hp > 0);
  const convoy = b.units.find((u) => u.convoy);
  const defense = b.mission.kind === 'defense';
  if (convoy && convoy.hp <= 0) return end(b, 'lose', defense ? '司令部が陥落した' : '輸送船が沈んだ');
  if (allies.length === 0 && !defense) return end(b, 'lose', '部隊が全滅した');
  if (enemiesLeft.length === 0) return end(b, 'win', defense ? '襲撃を退けた' : '敵を全滅させた');
  if (b.t >= b.mission.timeLimit) {
    if (b.mission.kind === 'escort') return end(b, 'win', '輸送船を守り切った');
    if (defense) return end(b, 'win', '持ちこたえ、敵は撤退した');
    return end(b, 'lose', '時間切れ');
  }
}

function end(b: Battle, o: Outcome, reason: string) {
  b.outcome = o;
  b.reason = reason;
}

export function retreat(b: Battle) {
  if (!b.outcome) end(b, 'retreat', '撤退した');
}

export function runToEnd(b: Battle, maxSteps = 20000) {
  for (let i = 0; i < maxSteps && !b.outcome; i++) step(b);
}

export interface BattleReport {
  outcome: 'win' | 'lose' | 'retreat';
  reason: string;
  time: number;
  survivors: { uid: number; hp: number }[]; // hp は 0..1（大破は 0）
  wrecked: { uid: number; weaponId: string }[]; // 大破：修理すれば戻る
  lost: { uid: number; weaponId: string }[]; // 全損：失われる
  enemiesDestroyed: string[];
  ammoUsed: number; // 弾薬ポイント
  ammoLoaded: number;
  rareUsed?: number; // T5 の弾（希少素材）
  fuel: number;
}

export function report(b: Battle): BattleReport {
  const allies = b.units.filter((u) => u.side === 'ally' && !u.convoy);
  let used = 0;
  let loaded = 0;
  let fuel = 0;
  let rareUsed = 0;
  for (const u of allies) {
    const s = statsOf(u.weaponId!);
    for (const [k, n] of Object.entries(u.loaded) as [AmmoKind, number][]) {
      const spent = (n - (u.ammo[k] ?? 0)) * s.costPerShot;
      if (s.rare) {
        rareUsed += spent;
        continue;
      }
      loaded += n * s.costPerShot;
      used += spent;
    }
    fuel += s.fuel;
  }
  // 撃破された兵器のうち一部は全損（回収できない）。防衛設備は数えない
  const mobile = allies.filter((u) => !u.structure);
  const dead = mobile.filter((u) => u.hp <= 0);
  const lr = rng(b.mission.seed * 17 + 3);
  const lostSet = new Set(dead.filter(() => lr.next() < LOST_CHANCE).map((u) => u.id));
  return {
    outcome: (b.outcome ?? 'retreat') as BattleReport['outcome'],
    reason: b.reason,
    time: b.t,
    survivors: mobile.filter((u) => u.hp > 0).map((u) => ({ uid: u.uid!, hp: u.hp / u.hpMax })),
    wrecked: dead.filter((u) => !lostSet.has(u.id)).map((u) => ({ uid: u.uid!, weaponId: u.weaponId! })),
    lost: dead.filter((u) => lostSet.has(u.id)).map((u) => ({ uid: u.uid!, weaponId: u.weaponId! })),
    enemiesDestroyed: b.units.filter((u) => u.side === 'enemy' && u.hp <= 0).map((u) => u.weaponId!),
    ammoUsed: Math.ceil(used),
    ammoLoaded: Math.ceil(loaded),
    rareUsed: Math.ceil(rareUsed),
    fuel,
  };
}

export const unitLabel = (u: BUnit, defense = false) => (u.convoy ? (defense ? '司令部' : '輸送船') : WEAPON[u.weaponId!].short);
