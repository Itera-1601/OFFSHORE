import { isInjured } from './people';
import { FACILITY, type FacilityId, type GameState, type Platform } from './types';

/**
 * 修理：襲撃で壊れた施設は、隊員を回して直す。直るまで生産が止まる。
 * 1人が1週働くと1進む。全部で8（2人なら4週、4人なら2週）。休んだ週は2倍進む。
 * 回した隊員は、直るまで出撃も派遣もできない。
 */
export const REPAIR_WORK = 8;
export const REPAIR_MAX_CREW = 4;

export const isBroken = (p: Platform) => (p.facility?.repairLeft ?? 0) > 0;
export const brokenPlatforms = (s: GameState) => s.platforms.filter(isBroken);
export const brokenOf = (s: GameState, id: FacilityId) => s.platforms.find((p) => p.facility?.type === id && isBroken(p));

/** 修理に回している隊員 */
export const repairCrew = (s: GameState) => new Set(s.platforms.flatMap((p) => p.facility?.repairCrew ?? []));

/** 隊員を修理に回す／外す */
export function toggleRepair(prev: GameState, id: FacilityId, mercId: number): { ok: false; reason: string } | { ok: true; state: GameState } {
  const s = structuredClone(prev);
  const p = brokenOf(s, id);
  if (!p?.facility) return { ok: false, reason: '壊れていない' };
  const crew = p.facility.repairCrew ?? [];
  if (crew.includes(mercId)) {
    p.facility.repairCrew = crew.filter((x) => x !== mercId);
    return { ok: true, state: s };
  }
  if (crew.length >= REPAIR_MAX_CREW) return { ok: false, reason: `修理は${REPAIR_MAX_CREW}人まで` };
  if (repairCrew(s).has(mercId)) return { ok: false, reason: 'ほかの修理に回っている' };
  p.facility.repairCrew = [...crew, mercId];
  return { ok: true, state: s };
}

/** 1週ぶん修理を進める（endWeek から呼ぶ）。直ったら知らせの文を返す */
export function advanceRepair(s: GameState, rested: boolean): string[] {
  const events: string[] = [];
  for (const p of brokenPlatforms(s)) {
    const f = p.facility!;
    const crew = (f.repairCrew ?? []).filter((id) => {
      const m = s.mercs.find((x) => x.id === id);
      return m && !isInjured(m, s.lastTick);
    });
    f.repairCrew = (f.repairCrew ?? []).filter((id) => s.mercs.some((m) => m.id === id));
    const name = FACILITY[f.type].name;
    if (crew.length === 0) {
      events.push(`${name}が壊れたまま（人を回すと直る）`);
      continue;
    }
    f.repairLeft = Math.max(0, (f.repairLeft ?? 0) - crew.length * (rested ? 2 : 1));
    if (f.repairLeft <= 0) {
      f.repairLeft = 0;
      f.repairCrew = [];
      events.push(`${name}の修理が終わった`);
    } else {
      events.push(`${name}の修理 あと${Math.ceil(f.repairLeft / crew.length / (rested ? 2 : 1))}週`);
    }
  }
  return events;
}

/** 今の人数で、あと何週か */
export function repairWeeks(p: Platform): number | null {
  const n = p.facility?.repairCrew?.length ?? 0;
  if (!n) return null;
  return Math.ceil((p.facility?.repairLeft ?? 0) / n);
}
