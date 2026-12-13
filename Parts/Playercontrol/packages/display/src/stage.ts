import Phaser from 'phaser';
import { POWER_LOCK_MS, WORLD_H, WORLD_W, type HighscoresMsg, type MatchState, type PlayerState, type PopMsg } from '@playercontrol/shared';
import { CharacterView } from './characters/CharacterView.ts';
import { preloadSkins, skinFor } from './characters/skins.ts';
import { GameView } from './gameView.ts';
import { HighscoreView } from './highscoreView.ts';
import { LeaveView } from './leaveView.ts';
import { preloadWorlds } from './worldView.ts';
import { PowerView, preloadPowers } from './powerView.ts';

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
  private powers!: PowerView;

  constructor(private feed: StageFeed) {
    super('stage');
  }

  preload(): void {
    preloadPowers(this);
    for (const key of ['float','pop','gold-pop']) {
      this.load.spritesheet(key, '/display/balloons/balloon-' + key + '-sheet.png', {
        frameWidth: key === 'float' ? 384 : 256, frameHeight: 864,
      });
    }
    preloadSkins(this);
    preloadWorlds(this);
  }

  create(): void {
    const g = this.add.graphics().setDepth(-1);
    g.fillGradientStyle(0x0a1021, 0x141328, 0x172b43, 0x201c39, 1);
    g.fillRect(0, 0, WORLD_W, WORLD_H);
    for (let i = 0; i < 180; i++) {
      g.fillStyle(i % 3 ? 0xb9cafa : 0xf8d598, .18 + .1 * (i % 5));
      g.fillCircle((i * 733) % WORLD_W, (i * i * 31 + 91 * i) % WORLD_H, 1 + i % 2);
    }
    for (let i = 12; i > 0; i--) {
      g.fillStyle(0xa486da, .017);
      g.fillEllipse(WORLD_W / 2, 482, i * 61, i * 54);
    }
    g.lineStyle(2, 0xe7bd74, .22);
    for (const width of [445, 474, 770]) g.strokeEllipse(WORLD_W / 2, 560, width, width * .46);
    this.add.text(WORLD_W / 2, 170, 'L U M O R A', {
      fontFamily: 'Georgia, serif', fontSize: '56px', color: '#f5d399',
    }).setOrigin(.5).setDepth(-.8);
    for (const key of ['float','pop','gold-pop']) {
      this.anims.create({ key, frames: this.anims.generateFrameNumbers(key), frameRate: key === 'float' ? 5 : 20, repeat: key === 'float' ? -1 : 0 });
    }
    this.matchView = new GameView(this);
    this.highscores = new HighscoreView(this);
    this.leave = new LeaveView(this);
    this.powers = new PowerView(this);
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
      const powers = this.feed.match()?.powers;
      const lock = powers?.locks[p.id];
      view.update(
        { pos: { x: p.x * WORLD_W, y: p.y * WORLD_H }, vel: lock ? { x:0,y:0 } : { x: p.vx * WORLD_W, y: p.vy * WORLD_H }, lost: p.conf === 0 },
        dt,
        now,
      );
      view.powerPose(lock?.kind, lock && powers ? POWER_LOCK_MS + powers.now - lock.until : 0, lock?.direction);
      view.setCrown(crowned.has(p.id));
    }
    this.powers.update(this.feed.match(),this.views,dt);
    const board = this.feed.takeHighscores();
    if (board) this.highscores.setBoard(board);
    this.highscores.update(this.feed.match(), this.feed.players(), this.views, now);
    this.leave.update(this.feed.match(), this.feed.players());
    for (const [id, view] of this.views) {
      if (seen.has(id)) continue;
      this.views.delete(id);
      this.tweens.add({ targets: view.root, scale: 0, duration: 250, ease: 'Back.In', onComplete: () => view.destroy() });
    }
  }
}
