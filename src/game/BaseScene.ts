import * as Phaser from 'phaser';
import { SLOT_OFFSET } from '../core/defense';
import { expansionSlots, findPlatform, platformLimit } from '../core/game';
import { HEX_H, hexCorners, hexToPixel, pixelToHex, type Hex } from '../core/hex';
import { FACILITY, type GameState } from '../core/types';
import { store } from '../store';

// 地図が見える領域の中心（内部640×360のうち、右パネルと上下バーを除いた場所）
const PANEL_W = 184;
const mapCenter = (w: number) => ({ x: Math.round((w - PANEL_W) / 2), y: 178 });
const FONT = '"DotGothic16", monospace';
const hex2int = (c: string) => parseInt(c.replace('#', ''), 16);

type V = Phaser.Math.Vector2[];

export class BaseScene extends Phaser.Scene {
  private g!: Phaser.GameObjects.Graphics;
  private labels: Phaser.GameObjects.Text[] = [];
  private lastGame: GameState | null = null;
  private lastSel: Hex | null | undefined = undefined;
  private lastNowBucket = -1;
  private down: { x: number; y: number; sx: number; sy: number } | null = null;
  private dragging = false;

  constructor() {
    super('base');
  }

  create() {
    const cam = this.cameras.main;
    let center = mapCenter(this.scale.width);
    cam.setScroll(-center.x, -center.y);
    this.scale.on('resize', (size: Phaser.Structs.Size) => {
      const next = mapCenter(size.width);
      cam.setSize(size.width, size.height);
      cam.setScroll(cam.scrollX - (next.x - center.x), cam.scrollY);
      center = next;
    });
    this.drawSea();
    this.g = this.add.graphics();

    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      this.down = { x: p.x, y: p.y, sx: cam.scrollX, sy: cam.scrollY };
      this.dragging = false;
    });
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      if (!this.down || !p.isDown) return;
      const dx = p.x - this.down.x;
      const dy = p.y - this.down.y;
      if (!this.dragging && Math.hypot(dx, dy) > 6) this.dragging = true;
      if (this.dragging) {
        cam.setScroll(
          Phaser.Math.Clamp(this.down.sx - dx, -center.x - 360, -center.x + 360),
          Phaser.Math.Clamp(this.down.sy - dy, -center.y - 260, -center.y + 260),
        );
      }
    });
    this.input.on('pointerup', (p: Phaser.Input.Pointer) => {
      if (this.down && !this.dragging) this.handleTap(p.worldX, p.worldY);
      this.down = null;
      this.dragging = false;
    });
  }

  private handleTap(wx: number, wy: number) {
    const { game } = store.get();
    const h = pixelToHex(wx, wy);
    const isPlatform = !!findPlatform(game, h);
    const isSlot = game.platforms.length < platformLimit(game) && expansionSlots(game).some((e) => e.q === h.q && e.r === h.r);
    store.select(isPlatform || isSlot ? h : null);
  }

  private drawSea() {
    // 波のドット（固定シード）
    const sea = this.add.graphics();
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 420; i++) {
      const x = Math.floor(rnd() * 1440) - 720;
      const y = Math.floor(rnd() * 960) - 480;
      sea.fillStyle(0x1b5672, 1).fillRect(x, y, 6, 1);
      sea.fillStyle(0x2a6f8f, 1).fillRect(x + 2, y - 1, 2, 1);
    }
  }

  update() {
    const { game, ui, now } = store.get();
    if (ui.mode === 'battle') {
      this.scene.switch('battle');
      return;
    }
    const bucket = Math.floor(now / 250);
    const hasJobs = game.platforms.some((p) => p.job);
    if (game === this.lastGame && ui.selected === this.lastSel && (!hasJobs || bucket === this.lastNowBucket)) return;
    this.lastGame = game;
    this.lastSel = ui.selected;
    this.lastNowBucket = bucket;
    this.redraw(game, ui.selected, Date.now());
  }

  private label(x: number, y: number, text: string, size = 16, color = '#F2EEE4') {
    const t = this.add.text(x, y, text, { fontFamily: FONT, fontSize: `${size}px`, color }).setOrigin(0.5, 0.5);
    t.setShadow(1, 1, '#000000', 0, false, true);
    this.labels.push(t);
  }

  private poly(cx: number, cy: number, scale: number, color: number, alpha = 1) {
    this.g.fillStyle(color, alpha).fillPoints(hexCorners(cx, cy, scale) as unknown as V, true);
  }

  private progress(cx: number, cy: number, startAt: number, endAt: number, now: number) {
    const f = Phaser.Math.Clamp((now - startAt) / (endAt - startAt), 0, 1);
    const w = 40;
    const x = Math.round(cx - w / 2);
    const y = Math.round(cy + HEX_H / 2 - 12);
    this.g.fillStyle(0x0b1e2d, 1).fillRect(x - 1, y - 1, w + 2, 6);
    this.g.fillStyle(0xe8a04a, 1).fillRect(x, y, Math.round(w * f), 4);
  }

  private redraw(game: GameState, sel: Hex | null, now: number) {
    this.g.clear();
    for (const t of this.labels) t.destroy();
    this.labels = [];

    // 増設できるマス
    if (game.platforms.length < platformLimit(game)) {
      for (const h of expansionSlots(game)) {
        const { x, y } = hexToPixel(h);
        const isSel = sel && sel.q === h.q && sel.r === h.r;
        if (isSel) this.poly(x, y, 1.0, 0xe8a04a);
        this.poly(x, y, 0.9, 0x8fc1dc, isSel ? 0.35 : 0.12);
        this.g.lineStyle(1, 0x8fc1dc, 0.6).strokePoints(hexCorners(x, y, 0.9) as unknown as V, true);
        this.label(x, y, '+', 16, '#8FC1DC');
      }
    }

    for (const p of game.platforms) {
      const { x, y } = hexToPixel(p);
      const isSel = sel && sel.q === p.q && sel.r === p.r;
      this.poly(x, y + 3, 0.94, 0x15191e); // 影
      if (isSel) this.poly(x, y, 1.02, 0xe8a04a);

      const building = p.job && p.job.kind !== 'upgrade';
      const base = p.facility && !building ? hex2int(FACILITY[p.facility.type].color) : building ? 0x3a3f47 : 0x56606b;
      this.poly(x, y, 0.94, base);
      // 甲板の縁取りとボルト
      this.g.lineStyle(1, 0x000000, 0.35).strokePoints(hexCorners(x, y, 0.78) as unknown as V, true);
      this.g.fillStyle(0xd8dee4, 0.5);
      for (const c of hexCorners(x, y, 0.84)) this.g.fillRect(Math.round(c.x) - 1, Math.round(c.y) - 1, 2, 2);

      if (building) {
        const title = p.job!.kind === 'build' ? FACILITY[p.job!.facility].short : '甲板';
        this.label(x, y - 6, title, 16, '#E8C547');
        this.label(x, y + 9, '建設中', 12, '#D8DEE4');
        this.progress(x, y, p.job!.startAt, p.job!.endAt, now);
      } else if (p.facility) {
        const def = FACILITY[p.facility.type];
        this.label(x, y - 7, def.short);
        const lv = p.job?.kind === 'upgrade' ? `Lv${p.facility.level}→${p.job.targetLevel}` : `Lv${p.facility.level}`;
        this.label(x, y + 9, lv, 12, '#D8DEE4');
        if (p.job?.kind === 'upgrade') this.progress(x, y, p.job.startAt, p.job.endAt, now);
      } else {
        this.label(x, y, '空き', 12, '#C9CED4');
      }
      // 砲座の防衛設備
      (p.defenses ?? []).forEach((d, i) => {
        if (!d) return;
        const o = SLOT_OFFSET[i];
        const dx = Math.round(x + o.x * 1.15);
        const dy = Math.round(y + o.y * 1.25);
        this.g.fillStyle(0x15191e, 1).fillRect(dx - 5, dy - 3, 10, 9);
        this.g.fillStyle(d.id === 'def_radar' ? 0x3b5560 : 0x8a8f96, 1).fillRect(dx - 5, dy - 5, 10, 9);
        this.g.fillStyle(d.id === 'def_radar' ? 0x9fe8ff : 0xe8a04a, 1).fillRect(dx - 1, dy - 2, 2, 2);
        for (let k = 1; k < d.level; k++) this.g.fillStyle(0xe8c547, 1).fillRect(dx - 5 + k * 3, dy + 5, 2, 2);
      });
    }
  }
}
