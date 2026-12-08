import { beforeEach, describe, expect, it } from 'vitest';
import { loadGame } from './save';

const T0 = 1_700_000_000_000;

describe('セーブの移行', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    (globalThis as any).localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    };
  });

  it('M1のセーブ（傭兵が人数だけ）を M3 形式で読める', () => {
    const m1 = {
      version: 1, resources: { funds: 5, fuel: 0, steel: 0, electronics: 0, food: 0, ammo: 0, rare: 0 },
      platforms: [{ q: 0, r: 0, facility: { type: 'hq', level: 3 } }], mercs: 8, lastTick: T0, notices: [], noticeSeq: 0,
    };
    localStorage.setItem('offshore-save-v1', JSON.stringify(m1));
    const s = loadGame(T0);
    expect(s.version).toBe(3);
    expect(s.mercs.length).toBe(8);
    expect(s.units.length).toBeGreaterThan(0);
    expect(s.platforms[0].facility!.level).toBe(3);
    expect(s.resources.funds).toBe(5);
  });
});
