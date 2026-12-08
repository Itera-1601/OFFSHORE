import { createBattle, type Battle, type BUnit, type SquadEntry } from './battle';
import { hexToPixel } from './hex';
import { DEFENSE, fullLoadout, loadoutCost, powerOf, type Loadout } from './military';
import { T1_POOL, T2_POOL, T2_SHARE, type Mission } from './missions';
import { rng } from './rng';
import type { GameState, Resources } from './types';

export const HOUR = 3_600_000;
export const DEFENSE_SLOTS = 2;
export const DEFENSE_MAX_LEVEL = 3;
export const RAID_TIME_LIMIT = 150;
export const LOOT_RATE = 0.25;
export const FIRST_RAID_DELAY = 2 * HOUR;
export const RAID_INTERVAL = [6 * HOUR, 10 * HOUR];

const RAIDERS = ['ライバルPMC「ブラックタイド」', '海賊連合', '東湾共和国の特殊部隊', '群島解放戦線の過激派'];

/** 防衛設備のレベルによる強さ */
export const defenseScale = (level: number) => 1 + 0.3 * (level - 1);

export function defenseCost(id: string, level: number): Partial<Resources> {
  const mult = [1, 1.5, 2.2][level - 1] ?? 3;
  const out: Partial<Resources> = {};
  for (const [k, v] of Object.entries(DEFENSE[id].cost ?? {})) out[k as keyof Resources] = Math.round(((v as number) * mult) / 10) * 10;
  return out;
}

/** 砲座の位置（六角形の中心からのずれ） */
export const SLOT_OFFSET = [
  { x: 17, y: -14 },
  { x: -17, y: 14 },
];

/** 予告が出るのは到達のどれくらい前か（諜報室で早くなる） */
export const warnLead = (intelLv: number) => (0.5 + intelLv) * HOUR;

export function generateRaid(seed: number, now: number, at: number, hqLv: number): Mission {
  const r = rng(seed);
  const stars = Math.max(1, Math.min(5, hqLv));
  const count = 2 + stars;
  const units: string[] = [];
  for (let i = 0; i < count; i++) units.push(r.next() < T2_SHARE[stars] ? r.pick(T2_POOL) : r.pick(T1_POOL));
  units.sort((a, b) => powerOf(b) - powerOf(a));
  const base = Math.round((200 * Math.pow(stars, 1.4)) / 10) * 10;
  return {
    id: -seed,
    kind: 'defense',
    title: `拠点防衛：${r.pick(RAIDERS)}`,
    client: '自衛',
    stars,
    enemies: units.filter((_, i) => i % 2 === 0),
    wave2: units.filter((_, i) => i % 2 === 1),
    rewards: { funds: base, steel: 60 * stars },
    timeLimit: RAID_TIME_LIMIT,
    expiresAt: at, // 到達時刻
    seed,
  };
}

export interface DefenseSetup {
  hqHp: number;
  structures: { id: string; level: number; x: number; y: number }[];
  garrison: SquadEntry[];
  radar: boolean;
  ammoAvailable: number;
}

export function defenseSetup(s: GameState, garrison: SquadEntry[]): DefenseSetup {
  const hqLv = s.platforms.find((p) => p.facility?.type === 'hq')?.facility?.level ?? 1;
  const structures: DefenseSetup['structures'] = [];
  for (const p of s.platforms) {
    const c = hexToPixel(p);
    (p.defenses ?? []).forEach((d, i) => structures.push({ id: d.id, level: d.level, x: c.x + SLOT_OFFSET[i].x, y: c.y + SLOT_OFFSET[i].y }));
  }
  return {
    hqHp: 500 + 150 * hqLv,
    structures,
    garrison,
    radar: structures.some((x) => x.id === 'def_radar'),
    ammoAvailable: s.resources.ammo,
  };
}

/** 防衛戦をつくる。防衛設備は弾薬の在庫から順に弾を積む（足りなければ減る） */
export function createDefense(raid: Mission, setup: DefenseSetup): Battle {
  // まずは通常の戦闘として部隊と敵を作り、配置だけ基地の形に置き直す
  const b = createBattle({ ...raid, kind: 'escort' }, setup.garrison);
  b.mission = raid;
  b.defense = true;
  let ammo = setup.ammoAvailable - setup.garrison.reduce((s, g) => s + loadoutCost(g.weaponId, g.loadout), 0);

  const units: BUnit[] = [];
  let nextId = Math.max(...b.units.map((u) => u.id)) + 1;
  // 司令部（守る対象）
  const hq = b.units.find((u) => u.convoy)!;
  hq.x = 0;
  hq.y = 0;
  hq.hpMax = setup.hqHp;
  hq.hp = setup.hqHp;
  units.push(hq);
  // 守備隊：司令部のまわり
  const allies = b.units.filter((u) => u.side === 'ally' && !u.convoy);
  allies.forEach((u, i) => {
    const a = (i / Math.max(1, allies.length)) * Math.PI * 2;
    u.x = Math.round(Math.cos(a) * 40);
    u.y = Math.round(Math.sin(a) * 30);
    units.push(u);
  });
  // 防衛設備
  for (const st of setup.structures) {
    const scale = defenseScale(st.level) * (setup.radar && st.id !== 'def_radar' ? 1.15 : 1);
    let loadout: Loadout = st.id === 'def_radar' ? {} : fullLoadout(st.id);
    const cost = loadoutCost(st.id, loadout);
    if (cost > 0 && ammo < cost) {
      // 在庫が足りない分だけ減らす
      const f = Math.max(0, ammo / cost);
      loadout = Object.fromEntries(Object.entries(loadout).map(([k, v]) => [k, Math.floor((v ?? 0) * f)]));
    }
    ammo -= loadoutCost(st.id, loadout);
    const tmp = createBattle({ ...raid, enemies: [], wave2: [], kind: 'assault' }, [{ uid: -1, weaponId: st.id, hp: 1, loadout }]);
    const u = tmp.units[0];
    u.id = nextId++;
    u.uid = undefined;
    u.structure = true;
    u.x = st.x;
    u.y = st.y;
    u.hpMax = Math.round(u.hpMax * defenseScale(st.level));
    u.hp = u.hpMax;
    u.atk *= scale;
    if (setup.radar) u.range += 30;
    units.push(u);
  }
  // 敵：海の両側から上陸してくる
  const enemies = b.units.filter((u) => u.side === 'enemy');
  const r = rng(raid.seed + 11);
  const maxX = Math.max(160, ...units.map((u) => Math.abs(u.x))) + 120;
  enemies.forEach((u) => {
    const side = r.next() < 0.7 ? 1 : -1;
    u.x = side * (maxX + r.range(0, 30));
    u.y = r.range(-90, 90);
    units.push(u);
  });
  b.units = units;
  return b;
}

export interface DefenseLoot {
  lost: Partial<Resources>;
}

export function lootFor(s: GameState): Partial<Resources> {
  const out: Partial<Resources> = {};
  for (const k of ['funds', 'fuel', 'steel', 'food'] as const) out[k] = Math.floor(s.resources[k] * LOOT_RATE);
  return out;
}
