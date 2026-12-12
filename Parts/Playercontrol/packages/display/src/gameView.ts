import Phaser from 'phaser';
import { WORLD_H, WORLD_W, type BalloonState, type MatchState, type PopMsg } from '@playercontrol/shared';

/**
 * PLACEHOLDER rendering of the match (portals, balloons, timer, scores). No layout on purpose:
 * replace this file with the real look. Everything it needs comes from `MatchState` (server, ~60/s)
 * and `PopMsg` (one per pop). World units: 1920x1080. Balloons are round, no rope; x, y = centre.
 */
const toPx = (x: number, y: number) => ({ x: x * WORLD_W, y: y * WORLD_H });
const hex = (c: string) => parseInt(c.slice(1), 16);
/** Balloon centre height above the feet of a character at it (server BALLOON.hover). */
const BALLOON_HOVER = 62;
const TEXT = { fontFamily: 'system-ui, sans-serif', fontSize: '22px', color: '#ffffff', stroke: '#000000', strokeThickness: 4 };

export class GameView {
  private portals: Phaser.GameObjects.Graphics;
  private portalLabels: Phaser.GameObjects.Text[] = [];
  private balloons = new Map<number, Phaser.GameObjects.Container>();
  private hud: Phaser.GameObjects.Text;
  private board: Phaser.GameObjects.Text;

  constructor(private scene: Phaser.Scene) {
    this.portals = scene.add.graphics().setDepth(1); // on the floor, under the characters
    this.hud = scene.add.text(WORLD_W / 2, 70, '', { ...TEXT, fontSize: '34px', align: 'center' }).setOrigin(0.5, 0).setDepth(10_000);
    this.board = scene.add.text(WORLD_W / 2, 460, '', { ...TEXT, fontSize: '20px', align: 'left', backgroundColor: '#000000aa', padding: { x: 12, y: 8 } })
      .setOrigin(0.5, 0).setDepth(10_000);
  }

  update(m: MatchState | null): void {
    if (!m) return;
    this.drawPortals(m);
    this.syncBalloons(m.phase === 'play' ? m.balloons : []);
    this.hud.setText(hudText(m));
    this.board.setText(boardText(m)).setVisible(m.phase === 'results');
  }

  /** A balloon was popped: flash a ring and float "+points" in the balloon's colour. */
  pop(msg: PopMsg): void {
    const p = toPx(msg.x, msg.y);
    const ring = this.scene.add.circle(p.x, p.y, 34).setStrokeStyle(4, hex(msg.color)).setDepth(10_000);
    this.scene.tweens.add({ targets: ring, scale: 2.5, alpha: 0, duration: 400, onComplete: () => ring.destroy() });
    const t = this.scene.add.text(p.x, p.y - 40, `+${msg.points}`, { ...TEXT, fontSize: '30px', color: msg.color }).setOrigin(0.5).setDepth(10_000);
    this.scene.tweens.add({ targets: t, y: t.y - 60, alpha: 0, duration: 900, onComplete: () => t.destroy() });
  }

  private drawPortals(m: MatchState): void {
    const g = this.portals.clear();
    m.portals.forEach((p, i) => {
      const c = toPx(p.x, p.y), rx = p.rx * WORLD_W, ry = p.ry * WORLD_H;
      g.fillStyle(hex(p.world.color), p.leading ? 0.55 : p.votes ? 0.35 : 0.18).fillEllipse(c.x, c.y, rx * 2, ry * 2);
      g.lineStyle(p.leading ? 6 : 3, hex(p.world.color), 1).strokeEllipse(c.x, c.y, rx * 2, ry * 2);
      const label = (this.portalLabels[i] ??= this.scene.add.text(0, 0, '', { ...TEXT, align: 'center' }).setOrigin(0.5, 0).setDepth(2));
      label.setPosition(c.x, c.y + ry + 6).setText(`${p.world.name}\n${p.votes} vote${p.votes === 1 ? '' : 's'}`).setVisible(true);
    });
    for (let i = m.portals.length; i < this.portalLabels.length; i++) this.portalLabels[i]!.setVisible(false);
  }

  private syncBalloons(list: readonly BalloonState[]): void {
    const live = new Set(list.map((b) => b.id));
    for (const [id, view] of this.balloons) if (!live.has(id)) { view.destroy(); this.balloons.delete(id); }
    for (const b of list) {
      if (this.balloons.has(b.id)) continue;
      const p = toPx(b.x, b.y), r = b.r * WORLD_H;
      const parts: Phaser.GameObjects.GameObject[] = [
        this.scene.add.circle(0, 0, r, hex(b.color)).setStrokeStyle(3, 0xffffff, 0.8),
        this.scene.add.circle(-r * 0.35, -r * 0.35, r * 0.2, 0xffffff, 0.5), // shine
      ];
      if (b.points > 1) parts.push(this.scene.add.text(0, 0, String(b.points), { ...TEXT, fontSize: '24px' }).setOrigin(0.5));
      // depth = feet of a character standing at it, so it sorts like one (it pops on touch anyway)
      this.balloons.set(b.id, this.scene.add.container(p.x, p.y, parts).setDepth(p.y + BALLOON_HOVER));
    }
  }
}

const secs = (t: number | null) => (t === null ? '' : String(Math.ceil(t)));

function hudText(m: MatchState): string {
  switch (m.phase) {
    case 'lobby': return m.timeLeft === null ? 'Stand on a portal to vote' : `Stand on a portal to vote · opens in ${secs(m.timeLeft)}`;
    case 'intro': return `${m.world?.name ?? ''}\nWalk into the balloons to pop them!`;
    case 'countdown': return secs(m.timeLeft);
    case 'play': {
      const top = m.scores.slice(0, 3).map((s) => `${s.name} ${s.points}`).join('  ·  ');
      return `Balloon Pop · ${secs(m.timeLeft)} s${top ? `\n${top}` : ''}`;
    }
    case 'results': return `Results · back to the lobby in ${secs(m.timeLeft)}`;
  }
}

function boardText(m: MatchState): string {
  const round = m.scores.map((s, i) => `${i + 1}. ${s.name}  ${s.points}`);
  const totals = m.totals.map((t, i) => `${i + 1}. ${t.name}  ${t.total} pts · ${t.wins} wins · ${t.pops} pops (${t.gold} gold)`);
  return ['This round', ...(round.length ? round : ['(nobody)']), '', 'Overall', ...totals].join('\n');
}
