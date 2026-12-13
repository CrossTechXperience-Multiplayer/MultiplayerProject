import Phaser from 'phaser';
import { WORLD_H, WORLD_W, type BalloonState, type MatchState, type PopMsg } from '@playercontrol/shared';
import { destroyBalloon, makeBalloon, playPop } from './balloonView.ts';
import { PortalView } from './portalView.ts';
import { WorldView } from './worldView.ts';

/**
 * PLACEHOLDER rendering of the match (portals, balloons, timer, scores). No layout on purpose:
 * replace this file with the real look. Everything it needs comes from `MatchState` (server, ~60/s)
 * and `PopMsg` (one per pop). World units: 1920x1080. Balloons are round, no rope; x, y = centre.
 */
const toPx = (x: number, y: number) => ({ x: x * WORLD_W, y: y * WORLD_H });
const hex = (c: string) => parseInt(c.slice(1), 16);
/** Balloon centre height above the feet of a character at it (server BALLOON.hover). */
const BALLOON_HOVER = 62;
/** Balloon body radius (server BALLOON.radius), for a pop whose balloon was already gone. */
const DEFAULT_BALLOON_R = 34;
const TEXT = { fontFamily: 'system-ui, sans-serif', fontSize: '22px', color: '#ffffff', stroke: '#000000', strokeThickness: 4 };

export class GameView {
  private portals: PortalView[] = [];
  private world: WorldView;
  private balloons = new Map<number, { view: Phaser.GameObjects.Container; r: number }>();
  private hud: Phaser.GameObjects.Text;
  private board: Phaser.GameObjects.Text;

  constructor(private scene: Phaser.Scene) {
    this.world = new WorldView(scene);
    this.hud = scene.add.text(WORLD_W / 2, 70, '', { ...TEXT, fontSize: '34px', align: 'center' }).setOrigin(0.5, 0).setDepth(10_000);
    this.board = scene.add.text(WORLD_W / 2, 460, '', { ...TEXT, fontSize: '20px', align: 'left', backgroundColor: '#000000aa', padding: { x: 12, y: 8 } })
      .setOrigin(0.5, 0).setDepth(10_000);
  }

  update(m: MatchState | null, dt: number): void {
    if (!m) return;
    this.world.update(m);
    this.syncPortals(m, dt);
    this.syncBalloons(m.phase === 'play' ? m.balloons : []);
    this.hud.setText(hudText(m));
    this.board.setText(boardText(m)).setVisible(m.phase === 'results');
  }

  /** A balloon was popped: play its pop animation (gold or in its colour) and float "+points". */
  pop(msg: PopMsg): void {
    const p = toPx(msg.x, msg.y);
    const live = this.balloons.get(msg.balloonId);
    if (live) { destroyBalloon(this.scene, live.view); this.balloons.delete(msg.balloonId); }
    playPop(this.scene, p.x, p.y, live?.r ?? DEFAULT_BALLOON_R, msg.kind === 'gold', msg.color, p.y + BALLOON_HOVER);
    const t = this.scene.add.text(p.x, p.y - 40, `+${msg.points}`, { ...TEXT, fontSize: '30px', color: msg.color }).setOrigin(0.5).setDepth(10_000);
    this.scene.tweens.add({ targets: t, y: t.y - 60, alpha: 0, duration: 900, onComplete: () => t.destroy() });
  }

  /** One PortalView per portal; rebuilt when a new lobby shows other worlds. */
  private syncPortals(m: MatchState, dt: number): void {
    const ids = m.portals.map((p) => p.world.id).join();
    if (ids !== this.portals.map((v) => v.worldId).join()) {
      this.portals.forEach((v) => v.destroy());
      this.portals = m.portals.map((p) => {
        const c = toPx(p.x, p.y);
        return new PortalView(this.scene, p, c.x, c.y, p.rx * WORLD_W, p.ry * WORLD_H);
      });
    }
    m.portals.forEach((p, i) => this.portals[i]!.update(p, dt));
  }

  private syncBalloons(list: readonly BalloonState[]): void {
    const live = new Set(list.map((b) => b.id));
    for (const [id, b] of this.balloons) if (!live.has(id)) { destroyBalloon(this.scene, b.view); this.balloons.delete(id); }
    for (const b of list) {
      if (this.balloons.has(b.id)) continue;
      const p = toPx(b.x, b.y), r = b.r * WORLD_H;
      // sprite (balloonView.ts): gold for the +3 balloon, else a tinted white shape. Body = the hitbox circle.
      const view = makeBalloon(this.scene, b.id, p.x, p.y, r, b.kind === 'gold', b.color);
      // depth = feet of a character standing at it, so it sorts like one (it pops on touch anyway)
      this.balloons.set(b.id, { view: view.setDepth(p.y + BALLOON_HOVER), r });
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
