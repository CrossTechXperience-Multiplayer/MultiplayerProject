import Phaser from 'phaser';
import { WORLD_H, WORLD_W, type HighscoresMsg, type MatchState, type PlayerState } from '@playercontrol/shared';
import type { CharacterView } from './characters/CharacterView.ts';

/**
 * Lobby highscore board lying on the floor right of the portal (world px). Characters walk over it:
 * the row under a character's feet glows in that player's colour, and standing on your own name
 * makes your character hop with a sparkle. Clear of the markers' keep-out zones and the QR code.
 */
export const BOARD = { x: 1190, y: 250, w: 400, head: 74, row: 54, rows: 10 };
const GOLD = 0xd8a84e;
const FONT = 'system-ui, sans-serif';
const CHEER_EVERY_MS = 1600;
const hex = (c: string) => parseInt(c.slice(1), 16);

/** Row index (0..rows-1) under a point in world px, or -1. */
export function rowAt(x: number, y: number): number {
  if (x < BOARD.x || x > BOARD.x + BOARD.w) return -1;
  const i = Math.floor((y - BOARD.y - BOARD.head) / BOARD.row);
  return i >= 0 && i < BOARD.rows ? i : -1;
}

export class HighscoreView {
  private root: Phaser.GameObjects.Container;
  private title: Phaser.GameObjects.Text;
  private glows: Phaser.GameObjects.Rectangle[] = [];
  private texts: { rank: Phaser.GameObjects.Text; name: Phaser.GameObjects.Text; pts: Phaser.GameObjects.Text }[] = [];
  private shown = '';
  private msg: HighscoresMsg | null = null;
  private lastCheer = new Map<string, number>();
  /** Name colour per row when nobody stands on it (connected players: their own colour). */
  private nameColor: string[] = [];

  constructor(private scene: Phaser.Scene) {
    const { x, y, w, head, row, rows } = BOARD;
    const h = head + row * rows;
    const g = scene.add.graphics();
    g.fillStyle(0x0d1626, 0.88).fillRoundedRect(0, 0, w, h, 18);
    g.fillStyle(GOLD, 0.16).fillRoundedRect(0, 0, w, head, { tl: 18, tr: 18, bl: 0, br: 0 });
    for (let i = 0; i < rows; i++) if (i % 2) g.fillStyle(0xffffff, 0.04).fillRect(6, head + i * row, w - 12, row);
    g.lineStyle(4, GOLD, 0.9).strokeRoundedRect(0, 0, w, h, 18);
    g.lineStyle(2, GOLD, 0.5).lineBetween(12, head, w - 12, head);
    const parts: Phaser.GameObjects.GameObject[] = [g];
    parts.push(scene.add.text(w / 2, 10, 'HIGHSCORES', { fontFamily: FONT, fontSize: '30px', fontStyle: 'bold', color: '#f3d48a' }).setOrigin(0.5, 0));
    this.title = scene.add.text(w / 2, 46, '', { fontFamily: FONT, fontSize: '18px', color: '#f2eee4' }).setOrigin(0.5, 0).setAlpha(0.8);
    parts.push(this.title);
    for (let i = 0; i < rows; i++) {
      const cy = head + i * row + row / 2;
      const glow = scene.add.rectangle(w / 2, cy, w - 12, row - 4, 0xffffff, 0).setStrokeStyle(0);
      const style = { fontFamily: FONT, fontSize: '24px', color: '#f2eee4', stroke: '#0d1626', strokeThickness: 4 };
      const t = {
        rank: scene.add.text(22, cy, '', { ...style, color: '#f3d48a', fontStyle: 'bold' }).setOrigin(0, 0.5),
        name: scene.add.text(70, cy, '', style).setOrigin(0, 0.5),
        pts: scene.add.text(w - 22, cy, '', { ...style, fontStyle: 'bold' }).setOrigin(1, 0.5),
      };
      this.glows.push(glow);
      this.texts.push(t);
      parts.push(glow, t.rank, t.name, t.pts);
    }
    // just above the floor art, below every character (their depth = feet y >= 150)
    this.root = scene.add.container(x, y, parts).setDepth(-0.3).setVisible(false);
  }

  setBoard(msg: HighscoresMsg): void { this.msg = msg; }

  update(m: MatchState | null, players: readonly PlayerState[], views: ReadonlyMap<string, CharacterView>, nowMs: number): void {
    const visible = !!this.msg && (!m || m.phase === 'lobby');
    this.root.setVisible(visible);
    if (!visible || !this.msg) return;
    const colors = new Map(players.map((p) => [p.id, p.color]));
    this.render(this.msg, colors);

    // who stands on which row (first one wins the glow)
    const on: (PlayerState | undefined)[] = [];
    for (const p of players) {
      const i = rowAt(p.x * WORLD_W, p.y * WORLD_H);
      if (i < 0) continue;
      on[i] ??= p;
      const own = this.msg.rows[i]?.playerId === p.id;
      if (own && nowMs - (this.lastCheer.get(p.id) ?? -Infinity) > CHEER_EVERY_MS) {
        this.lastCheer.set(p.id, nowMs);
        views.get(p.id)?.celebrate();
        this.sparkle(p.x * WORLD_W, p.y * WORLD_H, p.color);
      }
    }
    const pulse = 0.4 + 0.15 * Math.sin(nowMs / 180);
    this.glows.forEach((g, i) => {
      const p = on[i];
      g.setFillStyle(p ? hex(p.color) : 0xffffff, p ? pulse : 0).setStrokeStyle(p ? 3 : 0, 0xffffff, 0.8);
      this.texts[i]!.name.setColor(p ? '#ffffff' : this.nameColor[i] ?? '#f2eee4'); // own colour would vanish on its own glow
    });
  }

  /** Rewrite the texts only when the list or the online players changed. */
  private render(msg: HighscoresMsg, colors: ReadonlyMap<string, string>): void {
    const key = JSON.stringify([msg, msg.rows.map((r) => (r.playerId ? colors.get(r.playerId) : null))]);
    if (key === this.shown) return;
    this.shown = key;
    this.title.setText(msg.title);
    this.texts.forEach((t, i) => {
      const r = msg.rows[i];
      t.name.setScale(1).setX(70).setOrigin(0, 0.5);
      if (!r && i === 0) { // empty board: one short hint, centred
        t.rank.setText(''); t.pts.setText('');
        this.nameColor[i] = '#f2eee4';
        t.name.setText('No scores yet!').setAlpha(0.6).setX(BOARD.w / 2).setOrigin(0.5, 0.5);
        return;
      }
      t.rank.setText(r ? String(r.rank) : '');
      // players who are here right now show in their own colour
      this.nameColor[i] = (r?.playerId && colors.get(r.playerId)) || '#f2eee4';
      t.name.setText(r ? r.name : '').setAlpha(1);
      t.pts.setText(r ? String(r.points) : '');
      // long names shrink to fit between the rank and the points
      const room = BOARD.w - 22 - t.pts.width - 14 - 70;
      if (t.name.width > room) t.name.setScale(room / t.name.width);
    });
  }

  /** A few stars bursting up from the feet. */
  private sparkle(x: number, y: number, color: string): void {
    for (let i = 0; i < 8; i++) {
      const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.2;
      const s = this.scene.add.text(x, y - 60, '✦', { fontFamily: FONT, fontSize: `${18 + Math.random() * 14}px`, color: i % 2 ? '#fff6c8' : color })
        .setOrigin(0.5).setDepth(y + 1);
      const d = 70 + Math.random() * 60;
      this.scene.tweens.add({ targets: s, x: x + Math.cos(a) * d, y: y - 60 + Math.sin(a) * d, angle: 180, alpha: 0, scale: 0.4, duration: 700 + Math.random() * 300, ease: 'Quad.Out', onComplete: () => s.destroy() });
    }
  }
}
