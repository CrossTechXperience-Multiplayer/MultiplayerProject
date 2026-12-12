import Phaser from 'phaser';
import type { Vec } from '../game/PlayerMotion';
import { session } from '../game/session';
import { VIEW } from '../game/view';
import { BRAND, WORLDS } from '../game/worlds';
import { addParticles, drawFloor, drawSky, drawStars, HORIZON, WORLD_H, WORLD_W } from '../render/Environment';
import { PortalView } from '../render/PortalView';
import { addProp, lightPool, softGlow } from '../render/props';
import { PlayScene } from './PlayScene';
import { scoreboard } from '../game/scoreboard';
import { showHubBoard } from '../render/ScoreboardView';

const VOTE_SECONDS = 20; // timer runs while at least one player is voting
const UNANIMOUS_SECONDS = 3; // everyone on the same portal? open it fast

/**
 * The lobby ("Lumora hub"): walk around, vote for the next world by standing on a portal.
 */
export class HubScene extends PlayScene {
  private portals: PortalView[] = [];
  private timeLeft = VOTE_SECONDS;
  private countdown!: Phaser.GameObjects.Text;

  constructor() {
    super('hub');
  }

  protected spawnPoint(): Vec {
    return { x: WORLD_W / 2, y: WORLD_H - 130 };
  }

  protected buildEnvironment() {
    this.timeLeft = VOTE_SECONDS;
    showHubBoard(this, scoreboard.ranking()); // overall scores, once a round has been played

    // --- Sky: Lumora navy, stars, nebula, the big Lumora arch in the distance
    drawSky(this, 0x0b1830, 0x101a2e);
    drawStars(this, 170);
    for (const [x, y, r, c] of [
      [300, 110, 220, 0x6b3fd8],
      [1600, 120, 240, 0x1f6fd8],
      [960, 190, 180, 0xd8a84e],
    ] as const) {
      softGlow(this, x, y, r * 2.4, r * 2.4, c, 0.22, -995);
    }
    this.drawSkyArch();

    // --- Floor
    drawFloor(this, 0x121c30, 0x070b13, BRAND.gold, 0.07);
    this.add.rectangle(WORLD_W / 2, HORIZON, WORLD_W, 3, BRAND.gold, 0.5).setDepth(-996);
    this.drawFloorEmblem(WORLD_W / 2, 720);

    // --- Title
    this.add
      .text(WORLD_W / 2, 42, 'PORTAL TO THE MULTIVERSE', { fontFamily: 'Cormorant, serif', fontSize: '46px', fontStyle: '700', color: BRAND.goldCss })
      .setOrigin(0.5)
      .setDepth(-990);
    this.add
      .text(WORLD_W / 2, 84, 'Stand on a portal to vote for the next world', { fontFamily: 'Inter, sans-serif', fontSize: '20px', color: BRAND.creamCss })
      .setOrigin(0.5)
      .setDepth(-990);
    this.countdown = this.add
      .text(WORLD_W / 2, 122, '', { fontFamily: 'Inter, sans-serif', fontSize: '24px', fontStyle: '800', color: BRAND.goldCss, stroke: '#03070C', strokeThickness: 6 })
      .setOrigin(0.5)
      .setDepth(9000);

    // --- Portals: 4 random worlds each round
    const picks = Phaser.Utils.Array.Shuffle([...WORLDS]).slice(0, 4);
    this.portals = picks.map((w, i) => new PortalView(this, 330 + i * 420, 410, w));

    // --- Props: lanterns, the Lumora crystal, display cases (it's a shop too!)
    const ob = this.obstacles;
    for (const x of [540, 960, 1380]) push(ob, addProp(this, 'lantern', x, 380, { color: 0xffc861 }));
    for (const [x, y] of [
      [130, 480],
      [WORLD_W - 130, 480],
      [130, 980],
      [WORLD_W - 130, 980],
    ]) {
      push(ob, addProp(this, 'lantern', x, y, { color: 0xffc861, scale: 1.15 }));
    }
    push(ob, addProp(this, 'crystal', WORLD_W / 2, 710, { color: BRAND.gold, scale: 1.5 }));
    ob.push(this.displayCase(330, 760, 0x4cc9f0));
    ob.push(this.displayCase(WORLD_W - 330, 760, 0xff5a7a));
    ob.push(this.displayCase(560, 990, 0x8ae234));
    ob.push(this.displayCase(WORLD_W - 560, 990, 0xb084ff));

    addParticles(this, 'motes', 0xffd98a);

    const kb = this.input.keyboard!;
    kb.on('keydown-P', () => this.openWinner(true));
    kb.on('keydown-R', () => this.scene.restart());
    // Testing: number keys 1..0 jump straight into a world.
    const keys = ['ONE', 'TWO', 'THREE', 'FOUR', 'FIVE', 'SIX', 'SEVEN', 'EIGHT', 'NINE', 'ZERO'];
    keys.forEach((k, i) => kb.on(`keydown-${k}`, () => this.travelTo('world', { worldId: WORLDS[i].id }, { x: WORLD_W / 2, y: 500 }, WORLDS[i].color)));
  }

  protected onTick(dt: number) {
    if (this.traveling) return;
    const counts = this.portals.map((portal) => session.players.filter((p) => portal.contains(p.motion.pos)).length);
    const max = Math.max(0, ...counts);
    this.portals.forEach((portal, i) => portal.update(dt, counts[i], max > 0 && counts[i] === max));

    if (max === 0) {
      this.countdown.setText(session.players.length ? '' : 'Scan the QR code to join!').setScale(1);
      return;
    }
    // Everyone agrees → don't make them wait.
    if (max === session.players.length) this.timeLeft = Math.min(this.timeLeft, UNANIMOUS_SECONDS);
    this.timeLeft -= dt;
    this.countdown.setText(`Portal opens in ${Math.ceil(Math.max(0, this.timeLeft))}`);
    this.countdown.setScale(this.timeLeft < 4 ? 1 + (this.timeLeft % 1) * 0.25 : 1);
    if (this.timeLeft <= 0) this.openWinner(false);
  }

  protected hudStatus() {
    return '[R] new portals  [1-0] jump to world';
  }

  /** Open the portal with the most votes (ties: random). */
  private openWinner(force: boolean) {
    if (this.traveling) return;
    const counts = this.portals.map((portal) => session.players.filter((p) => portal.contains(p.motion.pos)).length);
    const max = Math.max(...counts);
    if (max === 0 && !force) return;
    const leaders = this.portals.filter((_, i) => counts[i] === max);
    const winner = Phaser.Utils.Array.GetRandom(leaders);
    this.countdown.setText(`Opening ${winner.world.name.toUpperCase()}…`).setScale(1.2);
    winner.burst();
    this.travelTo('world', { worldId: winner.world.id }, { x: winner.pos.x, y: winner.pos.y - 110 }, winner.world.color);
  }

  // ---------------------------------------------------------------- decor

  /** Huge faint gold arch in the sky: echoes the Lumora logo. */
  private drawSkyArch() {
    const g = this.add.graphics().setDepth(-994);
    const cx = WORLD_W / 2;
    const base = HORIZON;
    for (const [w, a] of [
      [10, 0.06],
      [4, 0.18],
    ] as const) {
      g.lineStyle(w, BRAND.gold, a);
      g.beginPath();
      g.moveTo(cx - 105, base);
      g.lineTo(cx - 105, base - 120);
      g.arc(cx, base - 120, 105, Math.PI, 0, false);
      g.lineTo(cx + 105, base);
      g.strokePath();
    }
    const inner = this.add.ellipse(cx, base - 95, 180, 210, 0xd8a84e, 0.05).setBlendMode(Phaser.BlendModes.ADD).setDepth(-994);
    this.tweens.add({ targets: inner, alpha: 0.12, duration: 2600, yoyo: true, repeat: -1, ease: 'Sine.InOut' });
  }

  /** Gold compass-star mosaic on the plaza floor. */
  private drawFloorEmblem(x: number, y: number) {
    const g = this.add.graphics({ x, y }).setDepth(-600);
    for (const [rx, a] of [
      [420, 0.12],
      [330, 0.18],
      [230, 0.1],
    ] as const) {
      g.lineStyle(3, BRAND.gold, a).strokeEllipse(0, 0, rx * 2, rx * 2 * VIEW.squash);
    }
    g.fillStyle(BRAND.gold, 0.08);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const len = i % 2 ? 200 : 300;
      g.fillTriangle(Math.cos(a - 0.12) * 60, Math.sin(a - 0.12) * 60 * VIEW.squash, Math.cos(a + 0.12) * 60, Math.sin(a + 0.12) * 60 * VIEW.squash, Math.cos(a) * len, Math.sin(a) * len * VIEW.squash);
    }
    this.tweens.add({ targets: g, alpha: 0.7, duration: 3000, yoyo: true, repeat: -1, ease: 'Sine.InOut' });
  }

  /** Glass display case with a floating collectible inside. */
  private displayCase(x: number, y: number, color: number) {
    lightPool(this, x, y, color, 170, 0.15);
    const g = this.add.graphics({ x, y }).setDepth(y);
    g.fillStyle(0x000000, 0.35).fillEllipse(0, 0, 90, 26);
    g.fillStyle(0x1a2236).fillRect(-34, -44, 68, 44);
    g.fillStyle(0x26304a).fillRect(-34, -52, 68, 10);
    g.lineStyle(2, BRAND.gold, 0.8).strokeRect(-34, -52, 68, 52);
    // glass
    g.fillStyle(0xbfe6ff, 0.1).fillRect(-30, -132, 60, 80);
    g.lineStyle(2, 0xdff4ff, 0.35).strokeRect(-30, -132, 60, 80);
    g.lineStyle(2, 0xffffff, 0.25).lineBetween(-20, -126, -8, -64);
    // floating collectible: a little star gem
    const item = this.add.star(x, y - 92, 5, 8, 18, color).setDepth(y + 0.1);
    const glow = this.add.circle(x, y - 92, 22, color, 0.25).setBlendMode(Phaser.BlendModes.ADD).setDepth(y + 0.05);
    this.tweens.add({ targets: [item, glow], y: y - 102, duration: 1600, yoyo: true, repeat: -1, ease: 'Sine.InOut' });
    this.tweens.add({ targets: item, angle: 360, duration: 6000, repeat: -1 });
    return { x, y: y - 4, rx: 38, ry: 13 };
  }
}

const push = <T>(arr: T[], v: T | null) => {
  if (v) arr.push(v);
};
