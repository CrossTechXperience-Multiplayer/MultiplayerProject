import Phaser from 'phaser';
import type { Vec } from '../game/PlayerMotion';
import { session } from '../game/session';
import { THEMES } from '../game/themes';
import { BRAND, WORLDS, type WorldDef } from '../game/worlds';
import { buildThemeEnvironment, PLAY_AREA, WORLD_H, WORLD_W } from '../render/Environment';
import { PlayScene } from './PlayScene';

/** Placeholder length of a visit. The mini-game will decide when the round ends. */
const VISIT_SECONDS = 40;

/**
 * A themed world, built entirely from its config in game/themes.ts.
 * This is where the mini-game for each world will live.
 */
export class WorldScene extends PlayScene {
  private world!: WorldDef;
  private timeLeft = VISIT_SECONDS;
  private timerText!: Phaser.GameObjects.Text;

  constructor() {
    super('world');
  }

  init(data: { worldId?: string }) {
    this.world = WORLDS.find((w) => w.id === data.worldId) ?? WORLDS[0];
    this.timeLeft = VISIT_SECONDS;
  }

  protected spawnPoint(): Vec {
    return { x: WORLD_W / 2, y: WORLD_H - 110 };
  }

  protected buildEnvironment() {
    const theme = THEMES[this.world.id] ?? THEMES.fantasy;
    this.obstacles = buildThemeEnvironment(this, theme, this.world.id);
    session.pois = [
      { x: PLAY_AREA.x - 300, y: PLAY_AREA.y },
      { x: PLAY_AREA.x + 300, y: PLAY_AREA.y },
      { x: PLAY_AREA.x, y: PLAY_AREA.y + 160 },
    ];

    this.showBanner();

    this.timerText = this.add
      .text(WORLD_W - 30, 26, '', { fontFamily: 'Inter, sans-serif', fontSize: '20px', fontStyle: '600', color: BRAND.creamCss, backgroundColor: '#03070Caa', padding: { x: 12, y: 8 } })
      .setOrigin(1, 0)
      .setDepth(10_001);

    this.input.keyboard!.on('keydown-P', () => this.goHome());
  }

  protected onTick(dt: number) {
    if (this.traveling) return;
    this.timeLeft -= dt;
    this.timerText.setText(`Back to the hub in ${Math.ceil(Math.max(0, this.timeLeft))}s`);
    if (this.timeLeft <= 0) this.goHome();
  }

  protected hudStatus() {
    return `world: ${this.world.name}`;
  }

  private goHome() {
    this.travelTo('hub', {}, { x: WORLD_W / 2, y: WORLD_H / 2 }, BRAND.bg);
  }

  /** "Welcome to FANTASY" card that slides in, then fades away. */
  private showBanner() {
    const c = this.add.container(WORLD_W / 2, 150).setDepth(10_002).setAlpha(0);
    const bg = this.add.rectangle(0, 0, 760, 150, 0x03070c, 0.72).setStrokeStyle(2, BRAND.gold, 0.8);
    const small = this.add.text(0, -44, 'WELCOME TO', { fontFamily: 'Inter, sans-serif', fontSize: '18px', fontStyle: '600', color: BRAND.goldCss }).setOrigin(0.5);
    const name = this.add
      .text(0, 2, this.world.name.toUpperCase(), { fontFamily: 'Cormorant, serif', fontSize: '64px', fontStyle: '700', color: BRAND.creamCss })
      .setOrigin(0.5);
    const tag = this.add.text(0, 48, this.world.tagline, { fontFamily: 'Inter, sans-serif', fontSize: '18px', color: BRAND.goldCss }).setOrigin(0.5);
    c.add([bg, small, name, tag]);
    c.y = 120;
    this.tweens.add({ targets: c, alpha: 1, y: 150, duration: 700, delay: 400, ease: 'Back.Out' });
    this.tweens.add({ targets: c, alpha: 0, y: 130, duration: 600, delay: 4200, ease: 'Sine.In' });
  }
}
