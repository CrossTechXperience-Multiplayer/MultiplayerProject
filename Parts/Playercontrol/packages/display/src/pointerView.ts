import Phaser from 'phaser';
import { VIEW, WORLD_H, WORLD_W, type PlayerState } from '@playercontrol/shared';

/**
 * Where each phone points, like a Wii pointer: a glowing ring with a dot in the player's colour at the raw aim
 * point (`ax, ay`), with a small name tag, on top of the game (the markers' overlay canvas stays above it).
 * Plus a flat arrow on the floor at the character's feet, pointing toward the pointer; it fades out close to it.
 * Pointers fade out while a phone has no fresh aim. Shown in every phase.
 */
const FONT = 'system-ui, sans-serif';
const DEPTH = 20_000;
const FOLLOW = 22; // 1/s: how fast the drawn pointer catches up (smooths jitter, still feels direct)
const FADE = 6; // 1/s
/** Arrow (world px, on the floor): starts `dist` in front of the feet; length grows with the distance to the pointer. */
const ARROW = { dist: 58, minLen: 22, maxLen: 90, perPx: 0.1, fadeNear: 70, fadeFar: 160 };
/** Dashed line from the arrow tip to the pointer ring; dashes flow toward the pointer. */
const LINE = { dash: 14, gap: 10, speed: 60, ringGap: 28 }; // px, px/s

type View = { ring: Phaser.GameObjects.Container; arrow: Phaser.GameObjects.Graphics; x: number; y: number; alpha: number };
const hex = (c: string) => parseInt(c.slice(1), 16);

export class PointerView {
  private views = new Map<string, View>();

  constructor(private scene: Phaser.Scene) {}

  update(players: readonly PlayerState[], dt: number): void {
    const seen = new Set<string>();
    for (const p of players) {
      seen.add(p.id);
      const v = this.views.get(p.id) ?? this.create(p);
      const aiming = p.ax !== null && p.ay !== null;
      if (aiming) {
        const tx = p.ax! * WORLD_W, ty = p.ay! * WORLD_H;
        if (v.alpha <= 0.01) { v.x = tx; v.y = ty; } // reappear where it points, no slide in
        const k = 1 - Math.exp(-FOLLOW * dt);
        v.x += (tx - v.x) * k;
        v.y += (ty - v.y) * k;
      }
      v.alpha = Phaser.Math.Clamp(v.alpha + (aiming ? 1 : -1) * FADE * dt, 0, 1);
      v.ring.setPosition(v.x, v.y).setAlpha(v.alpha).setVisible(v.alpha > 0.01);
      this.drawArrow(v, p);
    }
    for (const [id, v] of this.views) if (!seen.has(id)) { v.ring.destroy(); v.arrow.destroy(); this.views.delete(id); }
  }

  private create(p: PlayerState): View {
    const c = hex(p.color);
    const ring = this.scene.add.container(0, 0, [
      this.scene.add.circle(0, 0, 30, c, 0.18), // soft glow
      this.scene.add.circle(0, 0, 22).setStrokeStyle(6, 0x000000, 0.45),
      this.scene.add.circle(0, 0, 22).setStrokeStyle(4, c, 1),
      this.scene.add.circle(0, 0, 5, 0xffffff, 1).setStrokeStyle(2, c, 1),
      this.scene.add.text(0, 30, p.name, { fontFamily: FONT, fontSize: '16px', fontStyle: '600', color: '#ffffff', stroke: '#03070c', strokeThickness: 4 }).setOrigin(0.5, 0),
    ]).setDepth(DEPTH).setAlpha(0);
    const v: View = { ring, arrow: this.scene.add.graphics(), x: p.x * WORLD_W, y: p.y * WORLD_H, alpha: 0 };
    this.views.set(p.id, v);
    return v;
  }

  /** Flat arrow on the floor in front of the feet, toward the pointer (direction measured on the floor, drawn squashed). */
  private drawArrow(v: View, p: PlayerState): void {
    const g = v.arrow.clear();
    const fx = p.x * WORLD_W, fy = p.y * WORLD_H;
    const dx = v.x - fx, dy = (v.y - fy) / VIEW.squash; // floor space
    const d = Math.hypot(dx, dy);
    const a = v.alpha * Phaser.Math.Clamp((d - ARROW.fadeNear) / (ARROW.fadeFar - ARROW.fadeNear), 0, 1);
    if (a <= 0.01) return;
    const ux = dx / d, uy = dy / d, nx = -uy, ny = ux;
    const floor = (u: number, w: number) => ({ x: fx + ux * u + nx * w, y: fy + (uy * u + ny * w) * VIEW.squash });
    const len = Phaser.Math.Clamp(ARROW.minLen + d * ARROW.perPx, ARROW.minLen, ARROW.maxLen); // further = longer
    const half = Phaser.Math.Clamp(10 + len * 0.25, 12, 26);
    const tip = floor(ARROW.dist + len, 0), l = floor(ARROW.dist, -half), r = floor(ARROW.dist, half);
    const notch = floor(ARROW.dist + len * 0.3, 0);
    const pts = [tip, l, notch, r].map((q) => new Phaser.Math.Vector2(q.x, q.y));
    g.setDepth(fy - 0.5); // on the floor, just under this character
    this.drawLine(g, tip.x, tip.y, v.x, v.y, hex(p.color), a);
    g.fillStyle(hex(p.color), 0.9 * a).fillPoints(pts, true);
    g.lineStyle(3, 0x03070c, 0.55 * a).strokePoints(pts, true);
  }

  /** Dashed line from (x0, y0) to just before the ring at (x1, y1), dashes moving toward the ring. */
  private drawLine(g: Phaser.GameObjects.Graphics, x0: number, y0: number, x1: number, y1: number, color: number, a: number): void {
    const dx = x1 - x0, dy = y1 - y0, total = Math.hypot(dx, dy) - LINE.ringGap;
    if (total <= LINE.dash) return;
    const ux = dx / (total + LINE.ringGap), uy = dy / (total + LINE.ringGap);
    const step = LINE.dash + LINE.gap;
    const offset = ((this.scene.time.now / 1000) * LINE.speed) % step;
    for (let s = offset - step; s < total; s += step) {
      const from = Math.max(0, s), to = Math.min(total, s + LINE.dash);
      if (to <= from) continue;
      const ax = x0 + ux * from, ay = y0 + uy * from, bx = x0 + ux * to, by = y0 + uy * to;
      g.lineStyle(7, 0x03070c, 0.35 * a).lineBetween(ax, ay, bx, by); // dark edge so it reads on any floor
      g.lineStyle(4, color, 0.85 * a).lineBetween(ax, ay, bx, by);
    }
  }
}
