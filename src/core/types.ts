import resourcesData from '../data/resources.json';
import facilitiesData from '../data/facilities.json';
import type { Loadout } from './military';
import type { Mission } from './missions';
import type { Merc } from './people';
import type { Dispatch, ReportEntry } from './game';

export type ResourceId = 'funds' | 'fuel' | 'steel' | 'electronics' | 'food' | 'ammo' | 'medkit' | 'fame' | 'parts' | 'rare';
export type Resources = Record<ResourceId, number>;

export interface ResourceDef {
  id: ResourceId;
  name: string;
  short: string;
  color: string;
  baseCap: number;
  capPerWarehouseLv: number;
}

export type FacilityId =
  | 'hq' | 'barracks' | 'rig' | 'farm' | 'warehouse'
  | 'arsenal' | 'lab' | 'helipad' | 'intel' | 'medbay';

export interface FacilityDef {
  id: FacilityId;
  name: string;
  short: string;
  color: string;
  maxCount: number;
  buildable: boolean;
  desc: string;
  cost: Partial<Resources>;
  timeSec: number;
  produces?: Partial<Resources>;
  consumes?: Partial<Resources>;
  milestone: string;
}

export const RESOURCES = resourcesData as ResourceDef[];
export const RESOURCE_IDS = RESOURCES.map((r) => r.id);
export const FACILITIES = facilitiesData as FacilityDef[];
export const FACILITY = Object.fromEntries(FACILITIES.map((f) => [f.id, f])) as Record<FacilityId, FacilityDef>;

export type Job =
  | { kind: 'platform'; startAt: number; endAt: number }
  | { kind: 'build'; facility: FacilityId; startAt: number; endAt: number }
  | { kind: 'upgrade'; targetLevel: number; startAt: number; endAt: number };

export interface DefenseSlot {
  id: string; // def_mg など
  level: number;
}

export interface Platform {
  q: number;
  r: number;
  facility?: {
    type: FacilityId;
    level: number;
    /** 古い形（使わない） */
    brokenUntil?: number;
    /** 襲撃で壊れた。直るまでの残りの作業（0なら無事）。直るまで生産しない */
    repairLeft?: number;
    /** 修理に回している隊員 */
    repairCrew?: number[];
  };
  job?: Job;
  defenses?: DefenseSlot[]; // 砲座（最大2）
}

export interface Notice {
  id: number;
  at: number;
  text: string;
}

export interface OwnedUnit {
  uid: number;
  weaponId: string;
  hp: number; // 0..1
}

export interface Production {
  weaponId: string;
  startAt: number;
  endAt: number;
}

export interface GameState {
  version: 3;
  resources: Resources;
  platforms: Platform[];
  mercs: Merc[];
  lastTick: number;
  notices: Notice[];
  noticeSeq: number;
  // M2
  units: OwnedUnit[];
  unitSeq: number;
  missions: Mission[];
  missionSeq: number;
  nextMissionAt: number;
  production: Production | null;
  lastLoadouts: Record<number, Loadout>;
  lastSquad: number[];
  // M3
  mercSeq: number;
  blueprints: string[];
  analysis: Record<string, number>; // 兵器ごとの解析進捗（鹵獲1回＝1）
  analysisTarget: string | null;
  tutorial: { step: number; done: boolean };
  // M4
  raid: Mission | null; // 次の襲撃（kind = 'defense'、expiresAt が到達時刻）
  nextRaidAt: number; // 0 = まだ予定なし
  raidsSurvived: number;
  // M5
  fragments: Record<string, number>; // T5 設計図の断片
  /** 倉庫にある個人装備の数（付けていない分） */
  armory: Record<string, number>;
  /** 図鑑：一度でも手に入れた装備 */
  codex: string[];
  /** 経済の見直しの版（古いセーブの補充に使う） */
  econ?: number;
  // 派遣
  dispatches: Dispatch[];
  dispatchSeq: number;
  reports: ReportEntry[];
  reportSeq: number;
  // 暦（任務1回＝1週）
  /** 0 が 1月 第1週 */
  week: number;
  /** 帰ってきたとき・休んだときに出す「この1週間の基地」 */
  weekReport: import('./calendar').WeekReport | null;
  /** 1週休んでいる間だけ付く、生産と修理の倍率 */
  boost?: number;
  repairBoost?: number;
  // 隊員とスカウト
  /** 副官（隊員の id） */
  adjutant: number | null;
  /** スカウトで被ったとき、選ぶまで置いておく */
  scoutResult: { charId: string; dupOf: number } | null;
  // 襲撃
  /** 迎え撃った週（同じ週に2回は来ない） */
  raidDoneWeek: number | null;
  /** 迎え撃った夜の数 */
  raidNight: number;
  // 防衛兵器と設備
  forts: import('./fortify').OwnedFort[];
  fortSeq: number;
  /** 持ち場ごとに置いた兵器と設備 */
  posts: Record<import('./fortify').PostId, import('./fortify').PostSetup>;
}

export const emptyResources = (): Resources => ({
  funds: 0, fuel: 0, steel: 0, electronics: 0, food: 0, ammo: 0, medkit: 0, fame: 0, parts: 0, rare: 0,
});
