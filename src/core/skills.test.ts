import { describe, expect, it } from 'vitest';
import { hireMerc } from './people';
import { createInitialState } from './game';
import { BREACH_ACC, BREACH_SEC, createSortie, hitChance } from './ops/sortie';
import type { Mission } from './missions';

const T0 = 1_700_000_000_000;
const mission: Mission = { id: 99, kind: 'assault', title: 't', client: 'x', stars: 1, enemies: [], wave2: [], rewards: {}, timeLimit: 120, expiresAt: T0 + 9e9, seed: 3 };

function squad(charIds: string[]) {
  const g = createInitialState(T0);
  g.mercs = charIds.map((id, i) => ({ ...hireMerc(i + 1, id), gear: { weapon: 'ak47', pack: 'pack_m' } }));
  g.resources.ammo = 9999;
  return createSortie(g, mission, g.mercs.map((m) => ({ mercId: m.id, load: { ammo: 3, pistol: 0, medkits: 0 } })), T0);
}

describe('固有の技', () => {
  it('突入：最初の15秒だけ、部隊全員の命中が上がる', () => {
    const so = squad(['reynolds', 'lopez']);
    const e = so.enemies[0];
    const a = so.allies[1];
    e.x = a.x + 300;
    e.y = a.y;
    const early = hitChance(so, a, e);
    so.t = BREACH_SEC + 1;
    const late = hitChance(so, a, e);
    expect(early / late).toBeCloseTo(BREACH_ACC, 5);
  });

  it('狙撃支援：部隊全員の遠くの敵への命中が上がる', () => {
    const a = squad(['virtanen', 'lopez']);
    const b = squad(['himuro', 'lopez']);
    for (const so of [a, b]) {
      so.enemies[0].x = so.allies[1].x + 900;
      so.enemies[0].y = so.allies[1].y;
      so.t = 99;
    }
    const pa = hitChance(a, a.allies[1], a.enemies[0]);
    const pb = hitChance(b, b.allies[1], b.enemies[0]);
    expect(pa).toBeGreaterThan(pb);
  });

  it('技はキャラから戦いの隊員に渡る', () => {
    const so = squad(['volkova', 'himuro', 'lopez']);
    expect(so.allies.map((a) => a.skill)).toEqual(['bulwark', 'oneshot', undefined]);
  });
});
