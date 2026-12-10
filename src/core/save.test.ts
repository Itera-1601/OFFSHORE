import { beforeEach, describe, expect, it } from 'vitest';
import { createInitialState } from './game';
import { loadGame, saveGame } from './save';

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

  it('暦より前のセーブは引き継がず、最初から始める（知らせを1つ出す）', () => {
    const m1 = {
      version: 1, resources: { funds: 5, fuel: 0, steel: 0, electronics: 0, food: 0, ammo: 0, rare: 0 },
      platforms: [{ q: 0, r: 0, facility: { type: 'hq', level: 3 } }], mercs: 8, lastTick: T0, notices: [], noticeSeq: 0,
    };
    localStorage.setItem('offshore-save-v1', JSON.stringify(m1));
    const s = loadGame(T0);
    expect(s.week).toBe(0);
    expect(s.mercs.length).toBe(4);
    expect(s.platforms[0].facility!.level).toBe(1);
    expect(s.resources.funds).toBe(2000);
    expect(s.notices[0].text).toContain('最初から');
  });

  it('暦はあるが、スカウトより前の隊員（キャラでない）のセーブも最初から', () => {
    const g = createInitialState(T0);
    g.week = 3;
    delete g.mercs[0].charId;
    saveGame(g);
    const s = loadGame(T0);
    expect(s.week).toBe(0);
    expect(s.mercs.every((m) => m.charId)).toBe(true);
  });

  it('暦のあとのセーブはそのまま読める', () => {
    const g = createInitialState(T0);
    g.week = 5;
    g.resources.funds = 1234;
    saveGame(g);
    const s = loadGame(T0 + 999_999);
    expect(s.week).toBe(5);
    expect(s.resources.funds).toBe(1234);
  });
});
