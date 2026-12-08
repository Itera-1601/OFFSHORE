import * as Phaser from 'phaser';
import { DEPLOY_TILES, DT, FIELD_H, FIELD_W, isActive, step, tileAt, unitLabel, type BUnit, type Battle } from '../core/battle';
import { hexCorners, hexToPixel } from '../core/hex';
import { TYPES, WEAPON } from '../core/military';
import { store } from '../store';

const FONT = '"DotGothic16", monospace';
const TOP = 34; // 上のHUDの下
const COLORS = {
  ally: 0x6e7d4f,
  allyDark: 0x45502f,
  enemy: 0x8a4a3a,
  enemyDark: 0x5a2c22,
  wreck: 0x2a2a2a,
};
const FX_COLOR: Record<string, number> = {
  normal: 0xffe08a,
  apfsds: 0xffffff,
  he: 0xffa24c,
  at: 0xff8a4c,
  aa: 0x9fe8ff,
  empty: 0x9a9a9a,
  skill: 0xc08cff,
};

export class BattleScene extends Phaser.Scene {
  private g!: Phaser.GameObjects.Graphics;
  private bg!: Phaser.GameObjects.Graphics;
  private labels = new Map<number, Phaser.GameObjects.Text>();
  private battle: Battle | null = null;
  private acc = 0;
  private view = { cx: 0, cy: 0, sc: 1 };

  constructor() {
    super('battle');
  }

  create() {
    this.bg = this.add.graphics();
    this.g = this.add.graphics();
    this.scale.on('resize', (size: Phaser.Structs.Size) => {
      this.cameras.main.setSize(size.width, size.height);
      this.drawGround();
    });
    this.events.on('wake', () => this.reset());
    this.input.on('pointerup', (p: Phaser.Input.Pointer) => this.handleTap(p.x, p.y));
    this.reset();
  }

  /** 配置フェーズ：マスをタップして兵器を動かす（兵器が選ばれていなければ、そのマスの兵器を選ぶ） */
  private handleTap(sx: number, sy: number) {
    const snap = store.get();
    const b = snap.battle;
    if (!b || b.phase !== 'deploy' || b.defense) return;
    const tile = tileAt(sx - this.x0, sy - TOP);
    if (tile < 0) return;
    if (snap.ui.deploySel != null) {
      store.deployTile(tile);
      return;
    }
    const t = DEPLOY_TILES[tile];
    const u = b.units.find((x) => x.side === 'ally' && !x.convoy && x.x === t.x && x.y === t.y);
    if (u) store.deploySelect(u.id);
  }

  private get x0() {
    return Math.round((this.scale.width - FIELD_W) / 2);
  }

  private reset() {
    for (const t of this.labels.values()) t.destroy();
    this.labels.clear();
    this.battle = null;
    this.acc = 0;
    this.drawGround();
  }

  private drawGround() {
    const w = this.scale.width;
    const bg = this.bg;
    bg.clear();
    if (this.battle?.defense) {
      this.drawBase();
      return;
    }
    bg.fillStyle(0x0e3a52, 1).fillRect(0, 0, w, 360);
    // 砂地
    const x0 = this.x0 + 40;
    const x1 = this.x0 + FIELD_W - 30;
    bg.fillStyle(0x8a7a55, 1).fillRect(x0, TOP, x1 - x0, FIELD_H);
    bg.fillStyle(0x7d6e4b, 1);
    for (let x = x0; x < x1; x += 16) bg.fillRect(x, TOP, 1, FIELD_H);
    for (let y = TOP; y < TOP + FIELD_H; y += 16) bg.fillRect(x0, y, x1 - x0, 1);
    // 波打ち際
    bg.fillStyle(0xc9b98a, 1).fillRect(x0 - 3, TOP, 3, FIELD_H).fillRect(x1, TOP, 3, FIELD_H);
    bg.fillStyle(0x1b5672, 1);
    for (let i = 0; i < 60; i++) {
      const y = TOP + ((i * 37) % FIELD_H);
      bg.fillRect(this.x0 + ((i * 13) % 34), y, 6, 1);
      bg.fillRect(this.x0 + FIELD_W - 26 + ((i * 7) % 22), y, 6, 1);
    }
  }

  /** 防衛戦：基地の六角形を背景に描く */
  private drawBase() {
    const b = this.battle!;
    const w = this.scale.width;
    const bg = this.bg;
    bg.fillStyle(0x0e3a52, 1).fillRect(0, 0, w, 360);
    const maxX = Math.max(...b.units.map((u) => Math.abs(u.x))) + 20;
    const maxY = Math.max(...b.units.map((u) => Math.abs(u.y)), 60) + 20;
    const sc = Math.min(1.3, (w / 2 - 20) / maxX, (FIELD_H / 2 + 20) / maxY);
    this.view = { cx: Math.round(w / 2), cy: TOP + FIELD_H / 2 + 6, sc };
    bg.fillStyle(0x1b5672, 1);
    for (let i = 0; i < 160; i++) bg.fillRect((i * 97) % w, 30 + ((i * 53) % 220), 6, 1);
    for (const p of store.get().game.platforms) {
      const c = hexToPixel(p);
      const x = this.view.cx + c.x * sc;
      const y = this.view.cy + c.y * sc;
      bg.fillStyle(0x15191e, 1).fillPoints(hexCorners(x, y + 3, 0.94 * sc) as unknown as Phaser.Math.Vector2[], true);
      bg.fillStyle(0x56606b, 1).fillPoints(hexCorners(x, y, 0.94 * sc) as unknown as Phaser.Math.Vector2[], true);
      bg.lineStyle(1, 0x000000, 0.35).strokePoints(hexCorners(x, y, 0.78 * sc) as unknown as Phaser.Math.Vector2[], true);
    }
  }

  update(_time: number, delta: number) {
    const snap = store.get();
    if (snap.ui.mode !== 'battle' || !snap.battle) {
      this.scene.switch('base');
      return;
    }
    if (this.battle !== snap.battle) {
      this.reset();
      this.battle = snap.battle;
      this.drawGround();
    }
    const b = this.battle;
    if (!b.outcome) {
      this.acc += (Math.min(delta, 100) / 1000) * snap.ui.speed;
      while (this.acc >= DT && !b.outcome) {
        step(b);
        this.acc -= DT;
      }
      if (b.outcome) store.finishBattle();
    }
    this.draw(b);
  }

  private px(u: { x: number; y: number }) {
    if (this.battle?.defense) {
      const v = this.view;
      return { x: Math.round(v.cx + u.x * v.sc), y: Math.round(v.cy + u.y * v.sc) };
    }
    return { x: Math.round(this.x0 + u.x), y: Math.round(TOP + u.y) };
  }

  private draw(b: Battle) {
    const g = this.g;
    g.clear();
    if (b.phase === 'deploy' && !b.defense) {
      const sel = store.get().ui.deploySel;
      for (const t of DEPLOY_TILES) {
        const x = this.x0 + t.x;
        const y = TOP + t.y;
        const occupant = b.units.find((u) => u.side === 'ally' && !u.convoy && u.x === t.x && u.y === t.y);
        const on = occupant && occupant.id === sel;
        g.fillStyle(0x8fe39a, on ? 0.35 : 0.12).fillRect(x - 24, y - 24, 48, 48);
        // 枠線（strokeRect は使わず4辺を塗る）
        g.fillStyle(0x8fe39a, on ? 1 : 0.7).fillRect(x - 24, y - 24, 48, 1).fillRect(x - 24, y + 23, 48, 1).fillRect(x - 24, y - 24, 1, 48).fillRect(x + 23, y - 24, 1, 48);
      }
    }
    // 死んだものを先に（下に）描く
    const order = [...b.units].sort((a, c) => Number(a.hp > 0) - Number(c.hp > 0));
    for (const u of order) {
      if (b.t < u.spawnAt) {
        this.labelFor(u).setVisible(false);
        continue;
      }
      this.drawUnit(u, b);
    }
    for (const f of b.fx) {
      const age = b.t - f.t;
      const from = this.px(f.from);
      const to = this.px(f.to);
      const c = FX_COLOR[f.kind];
      if (f.kind === 'skill') {
        if (age < 0.35) {
          g.lineStyle(3, c, 0.9).lineBetween(from.x, from.y, to.x, to.y);
          g.fillStyle(0xffffff, 0.9).fillRect(to.x - 6, to.y - 6, 12, 12);
          g.fillStyle(c, 0.6).fillRect(to.x - 10, to.y - 10, 20, 20);
        }
      } else if (f.kind === 'at' || f.kind === 'aa' || f.kind === 'he') {
        const k = Math.min(1, age / 0.25);
        const x = from.x + (to.x - from.x) * k;
        const y = from.y + (to.y - from.y) * k;
        g.fillStyle(c, 1).fillRect(Math.round(x) - 1, Math.round(y) - 1, 3, 3);
        if (k >= 1) g.fillStyle(0xffd27a, 0.9).fillRect(to.x - 4, to.y - 4, 8, 8);
      } else if (age < 0.12) {
        g.lineStyle(1, c, 0.9).lineBetween(from.x, from.y, to.x, to.y);
        g.fillStyle(0xffffff, 0.8).fillRect(to.x - 1, to.y - 1, 2, 2);
      }
    }
  }

  private labelFor(u: BUnit) {
    let t = this.labels.get(u.id);
    if (!t) {
      t = this.add
        .text(0, 0, unitLabel(u, !!this.battle?.defense), { fontFamily: FONT, fontSize: '12px', color: u.side === 'ally' ? '#E8F0D8' : '#FFD9CF' })
        .setOrigin(0.5, 0);
      t.setShadow(1, 1, '#000000', 0, false, true);
      this.labels.set(u.id, t);
    }
    return t;
  }

  private drawUnit(u: BUnit, b: Battle) {
    const g = this.g;
    const { x, y } = this.px(u);
    const alive = u.hp > 0;
    const label = this.labelFor(u);
    const body = alive ? (u.side === 'ally' ? COLORS.ally : COLORS.enemy) : COLORS.wreck;
    const dark = alive ? (u.side === 'ally' ? COLORS.allyDark : COLORS.enemyDark) : COLORS.wreck;

    if (u.convoy && this.battle?.defense) {
      // 司令部
      g.fillStyle(alive ? 0x7a4e2d : COLORS.wreck, 1).fillRect(x - 12, y - 10, 24, 16);
      g.fillStyle(alive ? 0xe8a04a : COLORS.wreck, 1).fillRect(x - 3, y - 18, 2, 9);
      g.fillStyle(alive ? 0xe2553f : COLORS.wreck, 1).fillRect(x - 1, y - 18, 6, 4);
      label.setPosition(x, y + 7).setVisible(true);
      if (alive) this.hpBar(x, y - 24, 34, u);
      return;
    }
    if (u.structure) {
      const t = TYPES[WEAPON[u.weaponId!].type];
      const W = Math.round(t.w * 1.4);
      g.fillStyle(0x15191e, 1).fillRect(x - W / 2, y - W / 2 + 2, W, W);
      g.fillStyle(alive ? 0x8a8f96 : COLORS.wreck, 1).fillRect(x - W / 2, y - W / 2, W, W);
      g.fillStyle(alive ? 0x5a5f66 : COLORS.wreck, 1).fillRect(x - W / 2 + 2, y - W / 2 + 2, W - 4, W - 4);
      if (alive) {
        if (u.weaponId === 'def_radar') {
          const k = Math.floor(b.t * 6) % 4;
          g.fillStyle(0x9fe8ff, 1).fillRect(x - 1, y - 1, 2, 2).fillRect(x - 1 + [4, 0, -4, 0][k], y - 1 + [0, 4, 0, -4][k], 2, 2);
        } else {
          g.fillStyle(0x2a3038, 1).fillRect(x - 1, y - W / 2 - 4, 3, 6);
        }
      }
      label.setPosition(x, y + W / 2 + 1).setVisible(true).setAlpha(alive ? 1 : 0.5);
      if (alive) this.hpBar(x, y - W / 2 - 7, W + 4, u);
      return;
    }
    if (u.convoy) {
      g.fillStyle(0x15191e, 1).fillRect(x - 18, y - 4, 36, 12);
      g.fillStyle(alive ? 0x9aa3ad : COLORS.wreck, 1).fillRect(x - 17, y - 7, 34, 12);
      g.fillStyle(alive ? 0x5b6470 : COLORS.wreck, 1).fillRect(x - 6, y - 12, 12, 6);
      label.setPosition(x, y + 7).setVisible(true);
      if (alive) this.hpBar(x, y - 17, 34, u);
      return;
    }

    const t = TYPES[WEAPON[u.weaponId!].type];
    const W = Math.round(t.w * 1.5);
    const H = Math.round(t.h * 1.5);
    const air = u.branch === 'air';
    const lift = air && alive ? 10 : 0;
    const dir = u.side === 'ally' ? 1 : -1;
    if (W <= 5) {
      // 歩兵：3人
      for (const [dx, dy] of [[0, -5], [-5, 2], [5, 2]]) {
        g.fillStyle(0x15191e, 1).fillRect(x + dx - 2, y + dy + 1, 5, 2);
        g.fillStyle(body, 1).fillRect(x + dx - 2, y + dy - 4, 4, 6);
        g.fillStyle(dark, 1).fillRect(x + dx - 2, y + dy - 4, 4, 2);
      }
    } else {
      if (air) g.fillStyle(0x000000, 0.3).fillRect(x - W / 2 + 2, y + 2, W - 4, 3);
      else g.fillStyle(0x15191e, 1).fillRect(x - W / 2, y - H / 2 + 2, W, H);
      const top = y - H / 2 - lift;
      g.fillStyle(body, 1).fillRect(x - W / 2, top, W, H);
      g.fillStyle(dark, 1).fillRect(x - W / 2, top + H - 2, W, 2);
      if (alive) {
        if (u.branch === 'armor') {
          // 砲塔と砲身
          g.fillStyle(dark, 1).fillRect(x - 6, top + 3, 12, H - 7);
          g.fillStyle(0x2a3038, 1).fillRect(dir > 0 ? x + 6 : x - 6 - 13, top + 5, 13, 3);
        } else if (u.branch === 'aa') {
          g.fillStyle(0x2a3038, 1).fillRect(x - 1, top - 4, 2, 5).fillRect(x + 2, top - 4, 2, 5);
        } else if (air) {
          const spin = Math.floor(b.t * 20) % 2 === 0;
          g.fillStyle(0xd8dee4, 0.8).fillRect(spin ? x - 11 : x - 5, top - 2, spin ? 22 : 10, 1);
          g.fillStyle(dark, 1).fillRect(dir > 0 ? x - W / 2 - 5 : x + W / 2, top + 2, 5, 2);
        }
      } else {
        // 煙
        const k = Math.floor(b.t * 4 + u.id) % 3;
        g.fillStyle(0x555555, 0.7).fillRect(x - 2 + k, top - 5 - k * 2, 4, 4);
      }
    }
    label.setPosition(x, y + (W <= 5 ? 5 : H / 2 + 1)).setVisible(true).setAlpha(alive ? 1 : 0.5);
    if (alive && isActive(b, u)) this.hpBar(x, y - 9 - lift - (W <= 5 ? 0 : H / 2 - 2), Math.max(14, W), u);
  }

  private hpBar(cx: number, y: number, w: number, u: BUnit) {
    const f = u.hp / u.hpMax;
    const x = Math.round(cx - w / 2);
    this.g.fillStyle(0x15191e, 1).fillRect(x - 1, Math.round(y) - 1, w + 2, 4);
    const c = u.side === 'ally' ? (f > 0.5 ? 0x5bc46a : f > 0.25 ? 0xe8c547 : 0xe2553f) : 0xe2553f;
    this.g.fillStyle(c, 1).fillRect(x, Math.round(y), Math.round(w * f), 2);
  }
}
