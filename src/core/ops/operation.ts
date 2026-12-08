import { rng, type Rng } from '../rng';
import { makeMerc, trustTier, type Merc } from '../people';
import type { Mission } from '../missions';
import type { GameState, Resources } from '../types';
import { GUNS, battleStats, cpPeriodOf, lagOf, soldierOf, type GunId, type TraitId } from './gear';
import { createSkirmish, isActive, type EnemySpec, type LayoutId, type Skirmish } from './skirmish';

// ───────── 作戦マップの型 ─────────

export type NodeKind = 'start' | 'goal' | 'fight' | 'watch' | 'supply' | 'prisoner' | 'trap' | 'empty';
export const NODE_GLYPH: Record<NodeKind, string> = {
  start: '発', goal: '標', fight: '戦', watch: '見', supply: '物', prisoner: '捕', trap: '罠', empty: '・',
};
export const NODE_NAME: Record<NodeKind, string> = {
  start: '上陸地点', goal: '目標', fight: '戦闘', watch: '見張り', supply: '物資', prisoner: '捕虜', trap: '罠', empty: '何もない',
};

/** 道を通る条件 */
export type EdgeCond = 'sniper' | 'light' | 'small' | 'alert5';
export const COND_NAME: Record<EdgeCond, string> = {
  sniper: '狙撃銃',
  light: '軽装のみ',
  small: '3人以下',
  alert5: '警戒5で封鎖',
};
export const COND_DESC: Record<EdgeCond, string> = {
  sniper: '狙撃銃を持った隊員がいれば通れる',
  light: '機関銃を持った隊員がいると通れない',
  small: '部隊が3人以下なら通れる',
  alert5: '警戒度が5以上になると通れない',
};

export interface OpNode {
  id: string;
  x: number;
  y: number;
  label: string;
  kind: NodeKind;
  revealed: boolean;
  done: boolean;
  detour?: boolean; // 寄り道（行き止まり）
}

export interface OpEdge {
  from: string;
  to: string;
  cond?: EdgeCond;
}

export interface OpSoldier {
  mercId: number;
  name: string;
  gun: GunId;
  hp: number;
  maxHp: number;
  power: number;
  traits: TraitId[];
  trust: number;
  captain: boolean;
  downed: boolean;
  critical: boolean;
}

export type Objective = 'raid' | 'rescue' | 'destroy';
export const OBJECTIVE_NAME: Record<Objective, string> = { raid: '制圧', rescue: '救出', destroy: '破壊' };
export const OBJECTIVE_DESC: Record<Objective, string> = {
  raid: '目標地点の敵を倒す',
  rescue: '目標地点の敵を倒し、要人を連れ帰る',
  destroy: '目標地点の敵を倒し、爆薬で施設を壊す（爆薬が必要）',
};

export interface OpLog {
  id: number;
  text: string;
  kind: 'good' | 'bad' | 'info';
}

export interface Operation {
  missionId: number;
  title: string;
  place: string;
  objective: Objective;
  stars: number;
  seed: number;
  nodes: OpNode[];
  edges: OpEdge[];
  at: string;
  prev: string | null;
  path: string[];
  alert: number;
  ammo: number;
  ammoTaken: number;
  medkits: number;
  explosives: number;
  loot: Partial<Resources>;
  prisoners: number;
  squad: OpSoldier[];
  log: OpLog[];
  logSeq: number;
  phase: 'map' | 'battle' | 'done';
  result: null | 'success' | 'fail' | 'retreat';
  objectiveDone: boolean;
  fightNode: string | null;
  battleNo: number;
}

// ───────── 地図のひな型（形は固定、中身は毎回ランダム） ─────────

interface Template {
  place: string;
  nodes: { id: string; x: number; y: number; label: string; fixed?: NodeKind; detour?: boolean }[];
  edges: [string, string, EdgeCond?][];
}

export const MAP_W = 620;
export const MAP_H = 300;

const TEMPLATES: Template[] = [
  {
    place: '北の石油リグ',
    nodes: [
      { id: 'S', x: 30, y: 150, label: '上陸地点', fixed: 'start' },
      { id: 'A', x: 110, y: 85, label: '倉庫' },
      { id: 'B', x: 110, y: 225, label: '浮き桟橋' },
      { id: 'C', x: 190, y: 85, label: '検問所' },
      { id: 'D', x: 270, y: 35, label: '見張り台' },
      { id: 'E', x: 270, y: 150, label: '正面の桟橋' },
      { id: 'F', x: 230, y: 255, label: '下の通路' },
      { id: 'G', x: 350, y: 35, label: '独房' },
      { id: 'H', x: 370, y: 150, label: '配管ルート' },
      { id: 'I', x: 350, y: 255, label: '燃料タンク' },
      { id: 'J', x: 450, y: 95, label: '甲板' },
      { id: 'K', x: 470, y: 225, label: '詰所' },
      { id: 'M', x: 575, y: 265, label: '弾薬庫', detour: true },
      { id: 'L', x: 560, y: 150, label: '管制棟', fixed: 'goal' },
    ],
    edges: [
      ['S', 'A'], ['S', 'B'], ['A', 'C'], ['C', 'D', 'sniper'], ['C', 'E'], ['B', 'E', 'small'], ['B', 'F'],
      ['D', 'G'], ['G', 'J'], ['E', 'H', 'light'], ['E', 'J'], ['H', 'L'], ['H', 'K'], ['F', 'I'], ['I', 'K'],
      ['K', 'L'], ['K', 'M'], ['J', 'L', 'alert5'],
    ],
  },
  {
    place: '密輸港',
    nodes: [
      { id: 'S', x: 30, y: 150, label: '上陸地点', fixed: 'start' },
      { id: 'A', x: 120, y: 60, label: '防波堤' },
      { id: 'B', x: 120, y: 150, label: '荷揚げ場' },
      { id: 'C', x: 120, y: 245, label: '漁船だまり' },
      { id: 'D', x: 230, y: 35, label: '灯台' },
      { id: 'E', x: 230, y: 125, label: 'クレーン下' },
      { id: 'F', x: 240, y: 230, label: '冷凍倉庫' },
      { id: 'G', x: 345, y: 75, label: '監視塔' },
      { id: 'H', x: 350, y: 185, label: 'コンテナ置き場' },
      { id: 'I', x: 455, y: 30, label: '密輸品の倉庫', detour: true },
      { id: 'J', x: 455, y: 130, label: '税関跡' },
      { id: 'K', x: 460, y: 245, label: '給油所' },
      { id: 'L', x: 570, y: 150, label: '事務所', fixed: 'goal' },
    ],
    edges: [
      ['S', 'A'], ['S', 'B'], ['S', 'C'], ['A', 'D'], ['A', 'E', 'small'], ['B', 'E'], ['B', 'F'], ['C', 'F', 'light'],
      ['D', 'G'], ['E', 'G'], ['E', 'H'], ['F', 'H', 'sniper'], ['F', 'K'], ['G', 'I'], ['G', 'J'], ['H', 'J'],
      ['H', 'K'], ['J', 'L', 'alert5'], ['K', 'L'],
    ],
  },
];

export const placeOf = (m: Mission) => TEMPLATES[m.seed % TEMPLATES.length].place;

const KIND_POOL: NodeKind[] = ['fight', 'fight', 'fight', 'watch', 'watch', 'supply', 'supply', 'prisoner', 'trap', 'empty'];

export const objectiveOf = (m: Mission): Objective =>
  m.kind === 'escort' || m.kind === 'capture' ? 'rescue' : m.kind === 'salvage' || m.kind === 'special' ? 'destroy' : 'raid';

export interface SquadChoice {
  mercId: number;
  gun: GunId;
}

export const OP_MAX_AMMO = 40;
export const OP_MEDKITS = 2;

export function createOperation(s: GameState, m: Mission, picks: SquadChoice[], intelLv: number): Operation {
  const r = rng(m.seed ^ 0x5eed);
  const tpl = TEMPLATES[m.seed % TEMPLATES.length];
  const nodes: OpNode[] = tpl.nodes.map((n) => {
    let kind: NodeKind = n.fixed ?? r.pick(KIND_POOL);
    if (n.detour) kind = r.next() < 0.5 ? 'supply' : 'prisoner';
    return { id: n.id, x: n.x, y: n.y, label: n.label, kind, revealed: !!n.fixed, done: n.fixed === 'start', detour: n.detour };
  });
  const squad: OpSoldier[] = picks.map((p, i) => {
    const merc = s.mercs.find((x) => x.id === p.mercId)!;
    const st = soldierOf(merc);
    const maxHp = battleStats(st.power, st.traits, p.gun).hp;
    return { mercId: merc.id, name: merc.name, gun: p.gun, hp: maxHp, maxHp, power: st.power, traits: st.traits, trust: merc.trust, captain: i === 0, downed: false, critical: false };
  });
  // 事前の偵察：諜報室のレベルと「目がいい」隊員の数だけ中身が分かる
  const reveal = 2 + intelLv + squad.filter((x) => x.traits.includes('eagle')).length;
  const hidden = nodes.filter((n) => !n.revealed);
  for (let i = 0; i < reveal && hidden.length > 0; i++) {
    const k = Math.floor(r.next() * hidden.length);
    hidden[k].revealed = true;
    hidden.splice(k, 1);
  }
  const ammo = Math.min(OP_MAX_AMMO, Math.floor(s.resources.ammo));
  const objective = objectiveOf(m);
  return {
    missionId: m.id, title: m.title, place: tpl.place, objective, stars: m.stars, seed: m.seed,
    nodes, edges: tpl.edges.map(([from, to, cond]) => ({ from, to, cond })),
    at: 'S', prev: null, path: ['S'], alert: 0, ammo, ammoTaken: ammo, medkits: OP_MEDKITS,
    explosives: objective === 'destroy' ? 1 : 0, loot: {}, prisoners: 0, squad, log: [], logSeq: 0,
    phase: 'map', result: null, objectiveDone: false, fightNode: null, battleNo: 0,
  };
}

const active = (op: Operation) => op.squad.filter((x) => !x.downed);
const hasTrait = (op: Operation, t: TraitId) => active(op).some((x) => x.traits.includes(t));

export function condOk(op: Operation, c: EdgeCond | undefined): boolean {
  if (!c) return true;
  const sq = active(op);
  switch (c) {
    case 'sniper': return sq.some((x) => x.gun === 'sr');
    case 'light': return !sq.some((x) => x.gun === 'mg');
    case 'small': return sq.length <= 3;
    case 'alert5': return op.alert < 5;
  }
}

export interface Move {
  to: string;
  cond?: EdgeCond;
  ok: boolean;
  back?: boolean;
}

export function movesFrom(op: Operation): Move[] {
  if (op.phase !== 'map') return [];
  const list: Move[] = op.edges.filter((e) => e.from === op.at).map((e) => ({ to: e.to, cond: e.cond, ok: condOk(op, e.cond) }));
  // 来た道は戻れる（行き止まりや条件で詰まらないように）
  if (op.prev && !list.some((m) => m.to === op.prev)) list.push({ to: op.prev, ok: true, back: true });
  return list;
}

function log(op: Operation, text: string, kind: OpLog['kind'] = 'info') {
  op.logSeq += 1;
  op.log = [...op.log, { id: op.logSeq, text, kind }].slice(-6);
}

function addLoot(op: Operation, k: keyof Resources, v: number) {
  op.loot[k] = (op.loot[k] ?? 0) + v;
}

export const ALERT_MAX = 10;
const raiseAlert = (op: Operation, v: number) => {
  op.alert = Math.min(ALERT_MAX, op.alert + v);
};

const ENEMY_NAMES = ['敵兵', '敵兵', '敵兵', '歩哨', '傭兵'];

export function enemyGroup(r: Rng, stars: number, count: number, boss = false): EnemySpec[] {
  const pool: GunId[] = stars >= 3 ? ['ar', 'ar', 'smg', 'mg', 'sr', 'sg'] : stars >= 2 ? ['ar', 'ar', 'smg', 'mg', 'hg'] : ['ar', 'smg', 'hg', 'hg'];
  const list: EnemySpec[] = [];
  for (let i = 0; i < count; i++) {
    const gun = boss && i === 0 ? 'mg' : r.pick(pool);
    list.push({
      name: gun === 'mg' ? '機関銃手' : gun === 'sr' ? '狙撃手' : r.pick(ENEMY_NAMES),
      gun, power: 26 + stars * 7 + r.int(-4, 4), hp: Math.round(75 + stars * 8),
    });
  }
  return list;
}

/** 道を進む。戦闘なら Skirmish を返す */
export function moveTo(op: Operation, to: string): { ok: boolean; reason?: string; battle?: Skirmish } {
  const mv = movesFrom(op).find((m) => m.to === to);
  if (!mv) return { ok: false, reason: 'そこへは進めない' };
  if (!mv.ok) return { ok: false, reason: `条件を満たしていない：${COND_DESC[mv.cond!]}` };
  op.prev = op.at;
  op.at = to;
  op.path.push(to);
  const node = op.nodes.find((n) => n.id === to)!;
  node.revealed = true;
  raiseAlert(op, hasTrait(op, 'stealthy') && op.path.length % 2 === 0 ? 0 : 1);
  if (node.done) return { ok: true };
  const r = rng(op.seed + op.path.length * 977);
  switch (node.kind) {
    case 'fight':
    case 'goal':
      return { ok: true, battle: startBattle(op, node, r) };
    case 'watch':
      if (active(op).some((x) => x.gun === 'sr' || x.traits.includes('stealthy'))) {
        node.done = true;
        log(op, `${node.label}：見張りを静かに倒した`, 'good');
        return { ok: true };
      }
      raiseAlert(op, 1);
      log(op, `${node.label}：見張りに見つかった！`, 'bad');
      return { ok: true, battle: startBattle(op, node, r, 2) };
    case 'supply': {
      node.done = true;
      const roll = r.next();
      if (roll < 0.4) {
        op.ammo += 20;
        log(op, `${node.label}：弾薬を見つけた（+20）`, 'good');
      } else if (roll < 0.7) {
        op.medkits += 1;
        log(op, `${node.label}：救急キットを見つけた`, 'good');
      } else {
        const v = 40 + op.stars * 20;
        addLoot(op, 'funds', v);
        log(op, `${node.label}：資金を回収した（+${v}）`, 'good');
      }
      if (node.detour) addLoot(op, 'fuel', 20);
      return { ok: true };
    }
    case 'prisoner':
      node.done = true;
      op.prisoners += 1;
      log(op, `${node.label}：捕虜を見つけた。連れ帰れば勧誘できる`, 'good');
      return { ok: true };
    case 'trap': {
      node.done = true;
      if (hasTrait(op, 'eagle')) {
        log(op, `${node.label}：罠を見破った`, 'good');
        return { ok: true };
      }
      const victim = r.pick(active(op));
      victim.hp = Math.max(1, victim.hp - 30);
      raiseAlert(op, 1);
      log(op, `${node.label}：罠！ ${victim.name}がけがをした`, 'bad');
      return { ok: true };
    }
    default:
      node.done = true;
      log(op, `${node.label}：何もなかった`);
      return { ok: true };
  }
}

function layoutFor(r: Rng, label: string): LayoutId {
  if (/倉庫|冷凍|密輸品/.test(label)) return 'warehouse';
  if (/桟橋|港|漁船|防波堤|荷揚げ/.test(label)) return 'pier';
  if (/甲板|コンテナ|クレーン|リグ/.test(label)) return 'deck';
  if (/詰所|検問|監視|見張り|管制|事務所|税関/.test(label)) return 'yard';
  return r.pick(['deck', 'warehouse', 'pier', 'yard'] as LayoutId[]);
}

function startBattle(op: Operation, node: OpNode, r: Rng, fixedCount?: number): Skirmish {
  const isGoal = node.kind === 'goal';
  const base = fixedCount ?? 2 + Math.ceil(op.stars / 2) + (isGoal ? 1 : 0);
  const count = Math.min(7, base + Math.floor(op.alert / 3));
  const stars = isGoal ? op.stars + 1 : op.stars;
  const enemies = enemyGroup(r, stars, count, isGoal);
  const reinforce = op.alert >= 7 ? enemyGroup(r, stars, 2) : [];
  const cap = op.squad.find((x) => x.captain && !x.downed) ?? active(op)[0];
  op.phase = 'battle';
  op.fightNode = node.id;
  op.battleNo += 1;
  return createSkirmish({
    seed: op.seed + op.battleNo * 7919,
    allies: active(op).map((x) => ({
      mercId: x.mercId, name: x.name, gun: x.gun, hp: x.hp, maxHp: x.maxHp, power: x.power, traits: x.traits,
      trust: trustTier(x.trust), lag: lagOf(x.power, x.traits, x.trust, x === cap), captain: x === cap,
    })),
    enemies, reinforce, night: r.next() < 0.3, ammo: op.ammo, medkits: op.medkits, layout: layoutFor(r, node.label),
    cpPeriod: cpPeriodOf(cap.power, cap.traits),
  });
}

/** 戦闘の結果を作戦に戻す */
export function endBattle(op: Operation, sk: Skirmish) {
  const node = op.nodes.find((n) => n.id === op.fightNode)!;
  for (const u of sk.units.filter((x) => x.side === 'ally')) {
    const so = op.squad.find((x) => x.mercId === u.mercId)!;
    so.hp = Math.max(0, Math.round(u.hp));
    so.downed = u.downed;
    so.critical = u.downed && u.critical;
  }
  op.ammo = Math.floor(sk.ammo);
  op.medkits = sk.medkits;
  raiseAlert(op, Math.floor(sk.t / 15) + (sk.outcome === 'fled' ? 2 : 0) - (hasTrait(op, 'stealthy') ? 1 : 0));
  op.fightNode = null;
  if (active(op).length === 0) {
    op.phase = 'done';
    op.result = 'fail';
    log(op, '部隊が全滅した……', 'bad');
    return;
  }
  if (sk.outcome === 'win') {
    node.done = true;
    const kills = sk.units.filter((x) => x.side === 'enemy' && x.downed).length;
    addLoot(op, 'funds', kills * (10 + op.stars * 5));
    log(op, `${node.label}：敵を${kills}人倒した`, 'good');
    if (node.kind === 'goal') {
      if (op.objective === 'destroy') {
        if (op.explosives > 0) {
          op.explosives -= 1;
          op.objectiveDone = true;
          log(op, '爆薬で施設を破壊した！', 'good');
        } else log(op, '爆薬がないので施設を壊せなかった', 'bad');
      } else {
        op.objectiveDone = true;
        log(op, op.objective === 'rescue' ? '要人を確保した！' : '目標を制圧した！', 'good');
      }
      op.phase = 'done';
      op.result = op.objectiveDone ? 'success' : 'fail';
      return;
    }
  } else {
    // 離脱：その地点は片付いていない。来た道を戻る
    log(op, `${node.label}：戦闘から離脱した`, 'bad');
    if (op.prev) {
      op.at = op.prev;
      op.path.push(op.prev);
    }
  }
  op.phase = 'map';
}

export function retreatOp(op: Operation) {
  if (op.phase !== 'map') return;
  op.phase = 'done';
  op.result = 'retreat';
  log(op, 'ここまでの戦果で撤退した');
}

// ───────── 本部へ反映 ─────────

export interface OpSummary {
  result: 'success' | 'fail' | 'retreat';
  title: string;
  gained: Partial<Resources>;
  dead: string[];
  injured: string[];
  recruits: number;
  ammoUsed: number;
}

/** 倒れたまま帰還したときの死亡率（手当てが間に合わず重体なら高い） */
export const DEATH_CHANCE = 0.2;
export const DEATH_CRITICAL = 0.6;

export function applyOperation(prev: GameState, op: Operation, m: Mission | undefined, now: number, capacity: number): { state: GameState; summary: OpSummary } {
  const s: GameState = structuredClone(prev);
  const r = rng(op.seed ^ 0xdead);
  const result = op.result ?? 'retreat';
  const gained: Partial<Resources> = {};
  const add = (k: keyof Resources, v: number) => {
    if (!v) return;
    gained[k] = (gained[k] ?? 0) + v;
    s.resources[k] = (s.resources[k] ?? 0) + v;
  };
  // 弾薬：持って出た分を引き、残りを戻す
  s.resources.ammo = Math.max(0, s.resources.ammo - op.ammoTaken);
  add('ammo', 0);
  s.resources.ammo += op.ammo;
  if (result !== 'fail') for (const [k, v] of Object.entries(op.loot)) add(k as keyof Resources, v as number);
  if (result === 'success' && m) {
    for (const [k, v] of Object.entries(m.rewards)) add(k as keyof Resources, Math.round((v as number) * (op.alert <= 3 ? 1.2 : 1)));
    s.missions = s.missions.filter((x) => x.id !== m.id);
  }
  const dead: string[] = [];
  const injured: string[] = [];
  for (const so of op.squad) {
    const merc = s.mercs.find((x) => x.id === so.mercId);
    if (!merc) continue;
    if (so.downed) {
      const chance = (so.critical ? DEATH_CRITICAL : DEATH_CHANCE) * (so.traits.includes('tough') ? 0.5 : 1) * (result === 'fail' ? 1.3 : 1);
      if (r.next() < chance) {
        dead.push(merc.name);
        s.mercs = s.mercs.filter((x) => x.id !== merc.id);
        continue;
      }
      merc.injuredUntil = now + 2 * 3_600_000;
      injured.push(merc.name);
    } else if (so.hp < so.maxHp * 0.5) {
      merc.injuredUntil = now + 30 * 60_000;
      injured.push(merc.name);
    }
    if (result === 'success') merc.trust = Math.min(100, merc.trust + 3);
  }
  let recruits = 0;
  if (result !== 'fail') {
    for (let i = 0; i < op.prisoners && s.mercs.length < capacity; i++) {
      s.mercSeq += 1;
      s.mercs.push(makeMerc(s.mercSeq, op.seed + i * 31, true, now));
      recruits += 1;
    }
  }
  const head = result === 'success' ? '作戦成功' : result === 'fail' ? '作戦失敗' : '撤退';
  s.noticeSeq += 1;
  s.notices = [...s.notices, { id: s.noticeSeq, at: now, text: `${head}：${op.title}${dead.length ? `（戦死 ${dead.join('・')}）` : ''}` }].slice(-20);
  return { state: s, summary: { result, title: op.title, gained, dead, injured, recruits, ammoUsed: op.ammoTaken - op.ammo } };
}

/** 作戦に出せる傭兵 */
export function opCandidates(s: GameState, now: number, busy: Set<number>): Merc[] {
  return s.mercs.filter(
    (m) => m.recruitUntil <= now && m.injuredUntil <= now && !busy.has(m.id) && trustTier(m.trust) !== 'distrust',
  );
}

export const gunName = (g: GunId) => GUNS[g].name;
export const isUnitActive = isActive;
