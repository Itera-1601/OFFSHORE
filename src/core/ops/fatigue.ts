import type { Merc } from '../people';
import type { GameState } from '../types';

/** 疲労（0〜100）。出撃でたまり、時間で抜ける。医務室があると早く抜ける */
export type FatigueTier = 'fresh' | 'tired' | 'exhausted';
export const FATIGUE_NAME: Record<FatigueTier, string> = { fresh: '元気', tired: '疲れ', exhausted: '限界' };
export const FATIGUE_COLOR: Record<FatigueTier, string> = { fresh: '#4fd1c5', tired: '#f2b33d', exhausted: '#ff6b5b' };
export const FATIGUE_MUL: Record<FatigueTier, { acc: number; speed: number; dmg: number }> = {
  fresh: { acc: 1, speed: 1, dmg: 1 },
  tired: { acc: 0.88, speed: 0.92, dmg: 0.93 },
  exhausted: { acc: 0.72, speed: 0.8, dmg: 0.82 },
};
export const FATIGUE_TIRED = 35;
export const FATIGUE_EXHAUSTED = 70;

/** 1時間で抜ける疲労 */
export function recoveryPerHour(s: GameState): number {
  const medbay = s.platforms.reduce((max, p) => (p.facility?.type === 'medbay' ? Math.max(max, p.facility.level) : max), 0);
  return 20 + medbay * 10;
}

export function fatigueOf(s: GameState, m: Merc, now: number): number {
  const f = m.fatigue ?? 0;
  if (f <= 0) return 0;
  const hours = Math.max(0, now - (m.fatigueAt ?? now)) / 3_600_000;
  return Math.max(0, f - hours * recoveryPerHour(s));
}

export const tierOf = (f: number): FatigueTier => (f >= FATIGUE_EXHAUSTED ? 'exhausted' : f >= FATIGUE_TIRED ? 'tired' : 'fresh');

/** 元気に戻るまでの時間（ミリ秒） */
export function freshIn(s: GameState, m: Merc, now: number): number {
  const f = fatigueOf(s, m, now);
  if (f < FATIGUE_TIRED) return 0;
  return ((f - FATIGUE_TIRED + 0.01) / recoveryPerHour(s)) * 3_600_000;
}

/** 1回の出撃でたまる疲労：基本＋戦った時間＋受けた傷 */
export function fatigueGain(sec: number, hurtRatio: number): number {
  return Math.round(12 + Math.min(30, sec / 12) + Math.min(1, hurtRatio) * 12);
}

/** 疲労を加えて、時刻を今にそろえる */
export function addFatigue(s: GameState, m: Merc, now: number, gain: number) {
  m.fatigue = Math.min(100, fatigueOf(s, m, now) + gain);
  m.fatigueAt = now;
}
