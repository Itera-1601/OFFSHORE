import { weeksLeft } from '../core/clock';
import { RESOURCES, type Resources } from '../core/types';

export const fmtNum = (n: number) => Math.floor(n).toLocaleString('ja-JP');

/** 残りの時間を週で（暦は1週ずつ進むので、切り上げる） */
export function fmtTime(ms: number): string {
  return `${Math.max(1, weeksLeft(ms))}週`;
}

/** かかる時間を週で */
export function fmtDuration(ms: number): string {
  return `${Math.max(1, weeksLeft(ms))}週`;
}

export const resName = (id: keyof Resources) => RESOURCES.find((r) => r.id === id)!.name;
export const resColor = (id: keyof Resources) => RESOURCES.find((r) => r.id === id)!.color;

export const signed = (n: number) => (n > 0 ? `+${fmtNum(n)}` : n < 0 ? `-${fmtNum(-n)}` : '±0');
