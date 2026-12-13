import Phaser from 'phaser';
import { resolveObstacles, type Obstacle } from '../game/obstacles';
import { PlayerMotion, separation, type Vec } from '../game/PlayerMotion';
import { session, type Bounds, type PlayerState } from '../game/session';
import { BRAND, PLAYER_COLORS } from '../game/worlds';
import { MouseSource, SAMPLE_HZ, SIM, type TargetSource } from '../input/TargetSource';
import { CharacterView } from '../render/CharacterView';
import { SKINS, preloadSkins } from '../game/skins';
import { HORIZON, WORLD_H, WORLD_W } from '../render/Environment';

/**
 * Shared base for the lobby and every world:
 * players, input sampling, movement, obstacles, debug keys, travelling between scenes.
 */
export abstract class PlayScene extends Phaser.Scene {
  protected views = new Map<string, CharacterView>();
  protected obstacles: Obstacle[] = [];
  protected bounds: Bounds = { minX: 90, maxX: WORLD_W - 90, minY: HORIZON + 45, maxY: WORLD_H - 40 };
  protected traveling = false;
  private debugG!: Phaser.GameObjects.Graphics;
  private hud!: Phaser.GameObjects.Text;
  private showDebug = false;
  private sampleAccum = 0;

  /** Draw the place and fill `this.obstacles`. */
  protected abstract buildEnvironment(): void;
  /** Where players appear when this scene starts. */
  protected abstract spawnPoint(): Vec;
  /** Per-frame scene logic (votes, timers…). */
  protected onTick(_dt: number, _now: number) {}
  /** Extra HUD line. */
  protected hudStatus() {
    return '';
  }

  preload() {
    preloadSkins(this);
  }

  create() {
    this.views.clear();
    this.obstacles = [];
    this.traveling = false;
    this.sampleAccum = 0;

    this.buildEnvironment();
    session.bounds = { ...this.bounds };

    this.debugG = this.add.graphics().setDepth(10_000);
    this.hud = this.add
      .text(24, WORLD_H - 20, '', { fontFamily: 'Inter, sans-serif', fontSize: '15px', color: BRAND.creamCss, backgroundColor: '#03070Cbb', padding: { x: 10, y: 8 } })
      .setOrigin(0, 1)
      .setDepth(10_001);

    this.input.on('gameover', () => (session.pointer.inside = true));
    this.input.on('gameout', () => (session.pointer.inside = false));

    // Only real players: they join by scanning the QR code (input/PhoneSource.ts).
    const spawn = this.spawnPoint();
    session.players.forEach((p, i) => {
      const a = (i / session.players.length) * Math.PI * 2;
      p.motion.teleport(spawn.x + Math.cos(a) * 90, spawn.y + Math.sin(a) * 40);
      this.createView(p, i * 60);
    });

    const kb = this.input.keyboard!;
    kb.on('keydown-M', () => this.toggleMousePlayer());
    kb.on('keydown-SPACE', () => this.views.forEach((v) => v.jump('big'))); // test the jump
    kb.on('keydown-D', () => (this.showDebug = !this.showDebug));
    kb.on('keydown-J', () => (SIM.jitterPx = SIM.jitterPx ? 0 : 14));
    kb.on('keydown-K', () => (SIM.dropouts = !SIM.dropouts));
    kb.on('keydown-F', () => this.scale.toggleFullscreen());

    this.cameras.main.fadeIn(600, 3, 7, 12);
  }

  update(_time: number, deltaMs: number) {
    const dt = Math.min(deltaMs / 1000, 0.05);

    // phone players joining / leaving (see input/PhoneSource.ts)
    for (const j of session.joinQueue.splice(0)) this.addPlayer(j.name, j.source, j.id);
    for (const id of session.leaveQueue.splice(0)) this.removePlayer(id);

    const now = this.time.now;
    const ptr = this.input.activePointer;
    session.pointer.x = ptr.worldX;
    session.pointer.y = ptr.worldY;

    // Input arrives at ~20 Hz like a real phone.
    this.sampleAccum += dt;
    const step = 1 / SAMPLE_HZ;
    while (this.sampleAccum >= step) {
      this.sampleAccum -= step;
      if (this.traveling) continue; // freeze input during the portal transition
      for (const p of session.players) {
        if ((p.stunnedUntil ?? 0) > now) continue; // stunned: ignore the phone for now
        const t = p.source.sample(now);
        if (t) p.motion.setTarget(clamp(t.x, this.bounds.minX, this.bounds.maxX), clamp(t.y, this.bounds.minY, this.bounds.maxY), now);
      }
    }

    const motions = session.players.map((p) => p.motion);
    for (const p of session.players) {
      if ((p.stunnedUntil ?? 0) > now) p.motion.teleport(p.motion.pos.x, p.motion.pos.y); // frozen in place
      p.motion.update(dt, separation(p.motion, motions), this.bounds);
      resolveObstacles(p.motion, this.obstacles);
    }
    for (const p of session.players) this.views.get(p.id)?.update(p.motion, dt, now);

    this.onTick(dt, now);
    this.drawDebug();
    this.updateHud();
  }

  // ---------------------------------------------------------------- players

  protected addPlayer(name: string, source: TargetSource, id = `${name}-${Math.random().toString(36).slice(2, 8)}`) {
    if (session.players.length >= 16) return;
    const color = PLAYER_COLORS[session.players.length % PLAYER_COLORS.length];
    const spawn = this.spawnPoint();
    const motion = new PlayerMotion(spawn.x + (Math.random() - 0.5) * 300, spawn.y + (Math.random() - 0.5) * 80);
    const skin = SKINS.length ? SKINS[session.players.length % SKINS.length].id : undefined;
    const p: PlayerState = { id, name, color, skin, motion, source };
    session.players.push(p);
    this.createView(p);
  }

  private createView(p: PlayerState, delay = 0) {
    const view = new CharacterView(this, p.color, p.name, p.skin);
    view.root.setScale(0);
    this.tweens.add({ targets: view.root, scale: 1, duration: 450, delay, ease: 'Back.Out' });
    this.views.set(p.id, view);
  }

  /** PC testing without a phone: [M] adds/removes a player that follows the mouse. */
  private toggleMousePlayer() {
    const mouse = session.players.find((p) => p.source instanceof MouseSource);
    if (mouse) this.removePlayer(mouse.id);
    else this.addPlayer('Mouse', new MouseSource());
  }

  protected removePlayer(id: string) {
    const idx = session.players.findIndex((p) => p.id === id);
    if (idx < 0) return;
    const [p] = session.players.splice(idx, 1);
    const view = this.views.get(p.id);
    this.views.delete(p.id);
    if (view) this.tweens.add({ targets: view.root, scale: 0, duration: 250, ease: 'Back.In', onComplete: () => view.destroy() });
  }

  // ---------------------------------------------------------------- travel

  /** Zoom into a point, flash in a colour, then start another scene. */
  protected travelTo(sceneKey: string, data: object, focus: Vec, color: number) {
    if (this.traveling) return;
    this.traveling = true;
    const cam = this.cameras.main;
    const c = Phaser.Display.Color.IntegerToColor(color);
    cam.pan(focus.x, focus.y, 1100, 'Sine.easeIn');
    cam.zoomTo(2.6, 1100, 'Cubic.easeIn');
    this.time.delayedCall(500, () => cam.fadeOut(600, c.red, c.green, c.blue));
    cam.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () => this.scene.start(sceneKey, data));
  }

  // ---------------------------------------------------------------- debug

  private drawDebug() {
    this.debugG.clear();
    if (!this.showDebug) return;
    for (const o of this.obstacles) this.debugG.lineStyle(1.5, 0xff4dff, 0.7).strokeEllipse(o.x, o.y, o.rx * 2, o.ry * 2);
    for (const p of session.players) {
      const m = p.motion;
      if (m.rawTarget) this.debugG.fillStyle(0xff4d4d, 0.9).fillCircle(m.rawTarget.x, m.rawTarget.y, 4);
      this.debugG.lineStyle(2, BRAND.gold, 0.9).strokeCircle(m.target.x, m.target.y, 9);
      this.debugG.lineStyle(1, 0xffffff, 0.25).lineBetween(m.pos.x, m.pos.y, m.target.x, m.target.y);
    }
  }

  private updateHud() {
    const on = (b: boolean) => (b ? 'ON' : 'off');
    const status = this.hudStatus();
    this.hud.setText(
      [
        `players: ${session.players.length}   ·   ${Math.round(this.game.loop.actualFps)} fps${status ? '   ·   ' + status : ''}`,
        `[M] mouse test player  [Space] jump  [P] skip/open portal  [F] fullscreen`,
        `[J] jitter: ${on(SIM.jitterPx > 0)}  [K] dropouts: ${on(SIM.dropouts)}  [D] debug: ${on(this.showDebug)}`,
      ].join('\n'),
    );
  }
}

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));
