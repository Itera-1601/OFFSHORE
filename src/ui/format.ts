import { RESOURCES, type Resources } from '../core/types';

export const fmtNum = (n: number) => Math.floor(n).toLocaleString('ja-JP');

export function fmtTime(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const pad = (v: number) => String(v).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(sec)}` : `${m}:${pad(sec)}`;
}

export function fmtDuration(ms: number): string {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}秒`;
  const m = Math.floor(s / 60);
  if (m < 60) return s % 60 ? `${m}分${s % 60}秒` : `${m}分`;
  const h = Math.floor(m / 60);
  return m % 60 ? `${h}時間${m % 60}分` : `${h}時間`;
}

export const resName = (id: keyof Resources) => RESOURCES.find((r) => r.id === id)!.name;
export const resColor = (id: keyof Resources) => RESOURCES.find((r) => r.id === id)!.color;

export const signed = (n: number) => (n > 0 ? `+${fmtNum(n)}` : n < 0 ? `-${fmtNum(-n)}` : '±0');
