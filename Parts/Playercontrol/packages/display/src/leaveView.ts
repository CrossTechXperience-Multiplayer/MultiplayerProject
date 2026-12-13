import Phaser from 'phaser';
import { LEAVE, VIEW, WORLD_H, WORLD_W, type MatchState, type PlayerState } from '@playercontrol/shared';

/**
 * The red leave field on the lobby floor (`LEAVE` in shared/leave.ts). While a character stands on it,
 * a ring around its feet fills up and the seconds left count down above its head. Lobby only.
 */
const FONT = 'system-ui, sans-serif';
const RED = 0xd8343c;

export class LeaveView {
  private root: Phaser.GameObjects.Container;
  private rings: Phaser.GameObjects.Graphics;
  private counts = new Map<string, Phaser.GameObjects.Text>();

  constructor(private scene: Phaser.Scene) {
    const { w, h } = LEAVE;
    const g = scene.add.graphics();
    g.fillStyle(RED, 0.28).fillRoundedRect(0, 0, w, h, 22);
    g.lineStyle(5, RED, 0.95).strokeRoundedRect(0, 0, w, h, 22);
    // hazard stripes along the edges
    g.lineStyle(3, RED, 0.5);
    for (let x = 24; x < w - 10; x += 26) { g.lineBetween(x, 6, x - 12, 18); g.lineBetween(x, h - 18, x - 12, h - 6); }
    // exit door with an arrow walking out of it
    const dx = 30, dy = h / 2 - 34; // door + arrow on the left, word on the right
    g.lineStyle(5, 0xffffff, 0.95).strokeRect(dx, dy, 36, 56);
    g.fillStyle(0xffffff, 0.95).fillCircle(dx + 28, dy + 30, 3.5);
    g.lineStyle(6, 0xffffff, 0.95).lineBetween(dx + 46, dy + 28, dx + 80, dy + 28);
    g.fillTriangle(dx + 92, dy + 28, dx + 76, dy + 16, dx + 76, dy + 40);
    const label = scene.add.text(dx + 102 + (w - dx - 102) / 2, h / 2 - 6, 'LEAVE', { fontFamily: FONT, fontSize: '40px', fontStyle: 'bold', color: '#ffffff', stroke: '#5a0f14', strokeThickness: 6 }).setOrigin(0.5);
    const hint = scene.add.text(w / 2, h - 34, `stand here ${LEAVE.seconds} s`, { fontFamily: FONT, fontSize: '20px', color: '#ffe3e3' }).setOrigin(0.5).setAlpha(0.85);
    this.root = scene.add.container(LEAVE.x, LEAVE.y, [g, label, hint]).setDepth(-0.3).setVisible(false);
    this.rings = scene.add.graphics().setDepth(-0.2);
  }

  update(m: MatchState | null, players: readonly PlayerState[]): void {
    const lobby = !m || m.phase === 'lobby';
    this.root.setVisible(lobby);
    this.rings.clear();
    const seen = new Set<string>();
    for (const p of lobby ? players : []) {
      if (p.leave <= 0) continue;
      seen.add(p.id);
      const x = p.x * WORLD_W, y = p.y * WORLD_H;
      // ring on the floor around the feet: grey track, red part = time spent
      const rx = 58, ry = rx * VIEW.squash * 0.7;
      this.rings.lineStyle(7, 0x000000, 0.35).strokeEllipse(x, y, rx * 2, ry * 2);
      this.rings.lineStyle(7, RED, 1).beginPath();
      const steps = Math.max(2, Math.ceil(48 * p.leave));
      for (let i = 0; i <= steps; i++) {
        const a = -Math.PI / 2 + (i / steps) * p.leave * Math.PI * 2;
        const px = x + Math.cos(a) * rx, py = y + Math.sin(a) * ry;
        if (i === 0) this.rings.moveTo(px, py); else this.rings.lineTo(px, py);
      }
      this.rings.strokePath();
      let t = this.counts.get(p.id);
      if (!t) {
        t = this.scene.add.text(0, 0, '', { fontFamily: FONT, fontSize: '44px', fontStyle: 'bold', color: '#ffffff', stroke: '#b0202a', strokeThickness: 8 }).setOrigin(0.5, 1);
        this.counts.set(p.id, t);
      }
      const left = Math.ceil(LEAVE.seconds * (1 - p.leave));
      t.setText(String(Math.max(1, left))).setPosition(x, y - 190).setDepth(y + 1).setScale(1 + 0.12 * Math.sin(p.leave * LEAVE.seconds * Math.PI * 2));
    }
    for (const [id, t] of this.counts) if (!seen.has(id)) { t.destroy(); this.counts.delete(id); }
  }
}
