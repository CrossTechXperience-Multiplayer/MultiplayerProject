import Phaser from 'phaser';
import { WORLD_H, WORLD_W, type BalloonState, type MatchState, type PopMsg } from '@playercontrol/shared';
import { PortalView } from './portalView.ts';
import { WorldView } from './worldView.ts';

/**
 * Shared-screen portals, balloons, timer and scores, driven by MatchState
 * and `PopMsg` (one per pop). World units: 1920x1080. Only the round balloon body counts for hits.
 */
const toPx = (x: number, y: number) => ({ x: x * WORLD_W, y: y * WORLD_H });
const hex = (c: string) => parseInt(c.slice(1), 16);
/** Balloon centre height above the feet of a character at it (server BALLOON.hover). */
const BALLOON_HOVER = 62;
const TEXT = { fontFamily: 'system-ui, sans-serif', fontSize: '22px', color: '#ffffff', stroke: '#000000', strokeThickness: 4 };

export class GameView {
  private portals: PortalView[] = [];
  private world: WorldView;
  private balloons = new Map<number, Phaser.GameObjects.Container>();
  private hud: Phaser.GameObjects.Text;
  private board: Phaser.GameObjects.Text;
  private lastPhase?: MatchState['phase'];

  constructor(private scene: Phaser.Scene) {
    this.world = new WorldView(scene);
    this.hud = scene.add.text(WORLD_W / 2, 70, '', { ...TEXT, fontSize: '34px', align: 'center' }).setOrigin(0.5, 0).setDepth(10_000);
    this.board = scene.add.text(WORLD_W / 2, 205, '', { ...TEXT, fontSize: '24px', color: '#ffe2a2', align: 'left', backgroundColor: '#10182def', padding: { x: 12, y: 8 } })
      .setOrigin(0.5, 0).setDepth(10_000);
  }

  update(m: MatchState | null, dt: number): void {
    if (!m) return;
    this.world.update(m);
    if (m.phase !== this.lastPhase) {
      this.lastPhase = m.phase;
      this.hud.setFontSize(m.phase === 'countdown' ? 100 : 34);
      this.hud.setColor(m.phase === 'countdown' ? '#ffe19a' : '#fff3d8');
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
        this.hud.setAlpha(0);
        this.scene.tweens.add({ targets: this.hud, alpha: 1, duration: 180 });
        if (m.phase === 'intro' || m.phase === 'lobby') this.scene.cameras.main.fadeIn(350, 10, 14, 28);
      }
    }
    this.syncPortals(m, dt);
    this.syncBalloons(m.phase === 'play' ? m.balloons : []);
    this.hud.setText(hudText(m));
    this.board.setText(boardText(m)).setVisible(m.phase === 'results');
  }

  /** A balloon was popped: flash a ring and float "+points" in the balloon's colour. */
  pop(msg: PopMsg): void {
    const p = toPx(msg.x, msg.y);
    const key = msg.points > 1 ? 'gold-pop' : 'pop';
    const burst = this.scene.add.sprite(p.x, p.y + 24, key).setScale(.31).setDepth(9999);
    if (key === 'pop') burst.setTint(hex(msg.color));
    burst.play(key).once('animationcomplete', () => burst.destroy());
    const ring = this.scene.add.circle(p.x, p.y, 34).setStrokeStyle(4, hex(msg.color)).setDepth(10_000);
    this.scene.tweens.add({ targets: ring, scale: 2.5, alpha: 0, duration: 400, onComplete: () => ring.destroy() });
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
    for (const [id, view] of this.balloons) if (!live.has(id)) { view.destroy(); this.balloons.delete(id); }
    for (const b of list) {
      if (this.balloons.has(b.id)) continue;
      const p = toPx(b.x, b.y), r = b.r * WORLD_H;
      const parts: Phaser.GameObjects.GameObject[] = [
        this.scene.add.sprite(0, r * .55, 'float').setScale(r / 146).setTint(hex(b.color)).play('float'),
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
  if (m.phase !== 'results') return '';
  const round = m.scores.map(s => {
    const rank = 1 + m.scores.filter(other => other.points > s.points).length;
    return `#${rank}   ${s.name}    ${s.points} pts`;
  });
  return ['Balloon Pop  ·  This round', ...round].join('\n');
}
