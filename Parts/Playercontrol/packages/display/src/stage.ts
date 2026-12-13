import Phaser from 'phaser';
import { WORLD_H, WORLD_W, type HighscoresMsg, type MatchState, type PlayerState, type PopMsg } from '@playercontrol/shared';
import { CharacterView } from './characters/CharacterView.ts';
import { preloadSkins, skinFor } from './characters/skins.ts';
import { GameView } from './gameView.ts';
import { HighscoreView } from './highscoreView.ts';
import { LeaveView } from './leaveView.ts';
import { PointerView } from './pointerView.ts';
import { preloadWorlds } from './worldView.ts';
import { preloadBalloons } from './balloonView.ts';

/** What the stage reads each frame (from main.ts). */
export type StageFeed = { players: () => PlayerState[]; match: () => MatchState | null; takePops: () => PopMsg[]; takeHighscores: () => HighscoresMsg | null };

/**
 * The play area: floor + one walking character per player, plus the match (GameView: portals, balloons, scores). Positions come from the server
 * (via `players()`, already interpolated); this scene only animates them. Markers, QR and info are HTML/2D overlays.
 */
export class StageScene extends Phaser.Scene {
  private views = new Map<string, CharacterView>();
  private matchView!: GameView;
  private highscores!: HighscoreView;
  private leave!: LeaveView;
  private pointers!: PointerView;

  constructor(private feed: StageFeed) {
    super('stage');
  }

  preload(): void {
    preloadSkins(this);
    preloadWorlds(this);
    preloadBalloons(this);
  }

  create(): void {
    const g = this.add.graphics().setDepth(-1);
    g.fillGradientStyle(0x0b1420, 0x0b1420, 0x1b2a3a, 0x1b2a3a, 1);
    g.fillRect(0, 0, WORLD_W, WORLD_H);
    g.lineStyle(1, 0xf2eee4, 0.05);
    for (let x = 0; x <= WORLD_W; x += 120) g.lineBetween(x, 0, x, WORLD_H);
    for (let y = 0; y <= WORLD_H; y += 90) g.lineBetween(0, y, WORLD_W, y);
    this.matchView = new GameView(this);
    this.highscores = new HighscoreView(this);
    this.leave = new LeaveView(this);
    this.pointers = new PointerView(this);
  }

  update(_time: number, deltaMs: number): void {
    const dt = Math.min(deltaMs / 1000, 0.05);
    const now = this.time.now;
    this.matchView.update(this.feed.match(), dt);
    for (const pop of this.feed.takePops()) this.matchView.pop(pop);
    const crowned = new Set(this.feed.match()?.crowned ?? []);
    const seen = new Set<string>();
    for (const p of this.feed.players()) {
      seen.add(p.id);
      let view = this.views.get(p.id);
      if (!view) {
        view = new CharacterView(this, parseInt(p.color.slice(1), 16), p.name, skinFor(p.id));
        view.root.setScale(0);
        this.tweens.add({ targets: view.root, scale: 1, duration: 450, ease: 'Back.Out' });
        this.views.set(p.id, view);
      }
      view.update(
        { pos: { x: p.x * WORLD_W, y: p.y * WORLD_H }, vel: { x: p.vx * WORLD_W, y: p.vy * WORLD_H }, lost: p.conf === 0 },
        dt,
        now,
      );
      view.setCrown(crowned.has(p.id));
    }
    const board = this.feed.takeHighscores();
    if (board) this.highscores.setBoard(board);
    this.highscores.update(this.feed.match(), this.feed.players(), this.views, now);
    this.leave.update(this.feed.match(), this.feed.players());
    this.pointers.update(this.feed.players(), dt);
    for (const [id, view] of this.views) {
      if (seen.has(id)) continue;
      this.views.delete(id);
      this.tweens.add({ targets: view.root, scale: 0, duration: 250, ease: 'Back.In', onComplete: () => view.destroy() });
    }
  }
}
