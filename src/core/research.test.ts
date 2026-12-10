import { describe, expect, it } from 'vitest';
import { createInitialState } from './game';
import { ITEM } from './ops/equipment';
import { SIZE, gunRates, research, researchBlocker, rollItem, tierCap, tierRates } from './research';

const T0 = 1_700_000_000_000;

describe('研究', () => {
  it('兵器工廠Lv1なら★2まで。上限を超える分は★2にまとまる', () => {
    const s = createInitialState(T0);
    expect(tierCap(s)).toBe(2);
    expect(tierRates(s, 'l')).toEqual([10, 90, 0, 0]);
    expect(tierRates(s, 's')).toEqual([75, 25, 0, 0]);
  });

  it('副官の立ち位置の武器が出やすい（ロペス＝前衛ならSMGとショットガン）', () => {
    const s = createInitialState(T0);
    const r = gunRates(s);
    expect(r.smg).toBeGreaterThan(r.ar * 3);
    expect(r.sg).toBeGreaterThan(r.sr * 3);
    s.adjutant = s.mercs.find((m) => m.charId === 'okonkwo')!.id; // 後衛
    const b = gunRates(s);
    expect(b.sr).toBeGreaterThan(b.smg * 3);
  });

  it('武器が出るときは副官の種類が多く出る（1000回）', () => {
    const s = createInitialState(T0);
    let fav = 0;
    let weapons = 0;
    for (let i = 0; i < 1000; i++) {
      const it = rollItem(s, 'm', [((i * 37) % 100) / 100, 0.1, (i % 97) / 97, ((i * 13) % 89) / 89]);
      if (it.slot !== 'weapon') continue;
      weapons++;
      if (it.type === 'smg' || it.type === 'sg') fav++;
    }
    expect(weapons).toBe(1000);
    expect(fav / weapons).toBeGreaterThan(0.5);
  });

  it('研究すると資源が減り、倉庫と図鑑に入る。★の上限を超えない', () => {
    const s0 = createInitialState(T0);
    const r = research(s0, 'l', [0.99, 0.1, 0.5, 0.5]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.resources.funds).toBe(s0.resources.funds - SIZE.l.cost.funds!);
    expect(r.state.armory[r.item.id]).toBe((s0.armory[r.item.id] ?? 0) + 1);
    expect(r.state.codex).toContain(r.item.id);
    expect(r.item.tier).toBeLessThanOrEqual(2);
    expect(ITEM[r.item.id].rare).toBeFalsy();
  });

  it('資源が足りないと研究できない', () => {
    const s = createInitialState(T0);
    s.resources.electronics = 0;
    expect(researchBlocker(s, 'm')).toContain('足りない');
    expect(researchBlocker(s, 's')).toBeNull();
  });
});
