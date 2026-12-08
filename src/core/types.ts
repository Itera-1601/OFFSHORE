import resourcesData from '../data/resources.json';
import facilitiesData from '../data/facilities.json';

export type ResourceId = 'funds' | 'fuel' | 'steel' | 'electronics' | 'food' | 'ammo' | 'rare';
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

export interface Platform {
  q: number;
  r: number;
  facility?: { type: FacilityId; level: number };
  job?: Job;
}

export interface Notice {
  id: number;
  at: number;
  text: string;
}

export interface GameState {
  version: 1;
  resources: Resources;
  platforms: Platform[];
  mercs: number;
  lastTick: number;
  notices: Notice[];
  noticeSeq: number;
}

export const emptyResources = (): Resources => ({
  funds: 0, fuel: 0, steel: 0, electronics: 0, food: 0, ammo: 0, rare: 0,
});
