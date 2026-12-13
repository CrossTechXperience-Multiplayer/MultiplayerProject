import Phaser from 'phaser';
import { VIEW } from '../game/view';
import { FIRE, runeState, type Coin, type Rune } from '../game/fireRunes';
import { softGlow } from './props';

/** Images in client/public/sprites/hazards/ (cut from the Meshy sheets). */
export function preloadFire(scene: Phaser.Scene) {
  const img = (key: string, file: string) => {
    if (!scene.textures.exists(key)) scene.load.image(key, `sprites/hazards/${file}.png`);
  };
  for (let i = 0; i < 3; i++) img(`rune-${i}`, `rune-${i}`);
  for (let i = 0; i < 4; i++) img(`fire-${i}`, `fire-${i}`);
  for (let i = 0; i < 4; i++) img(`stun-${i}`, `stun-${i}`);
}

const RUNE_DEPTH = -400; // on the floor: under characters, props and balloons
const RUNE_FRAME = { dark: 0, warn: 1, fire: 2 } as const;
/** fire pillar frames over the 1 s burn: burst, tall, tall, tall flicker, smoke */
const FIRE_SEQ = [0, 1, 2, 1, 2, 3];

/** One rune circle on the floor + its fire pillar while it burns. */
export class RuneView {
  private base: Phaser.GameObjects.Image;
  private glow: Phaser.GameObjects.Image;
  private pillar: Phaser.GameObjects.Image;
  private size: number;

  constructor(
    private scene: Phaser.Scene,
    private rune: Rune,
  ) {
    // the stone ring fills ~95% of the image, so this makes the drawn ring match the danger zone
    this.size = (FIRE.radius * 2) / 0.95;
    this.glow = softGlow(scene, rune.x, rune.y, this.size * 1.9, this.size * 1.9 * VIEW.squash, 0xff6a2a, 0, RUNE_DEPTH - 1);
    this.base = scene.add.image(rune.x, rune.y, 'rune-0').setDepth(RUNE_DEPTH);
    this.pillar = scene.add.image(rune.x, rune.y + 6, 'fire-0').setOrigin(0.5, 1).setVisible(false);
    this.setSize(0);
    scene.tweens.add({ targets: this, appear: 1, duration: 350, ease: 'Back.Out', onUpdate: () => this.setSize(this.appear) });
  }

  appear = 0;

  private setSize(k: number) {
    const w = this.size * k;
    this.base.setDisplaySize(w, w * VIEW.squash);
  }

  update(timeS: number) {
    const st = runeState(this.rune);
    this.base.setPosition(this.rune.x, this.rune.y).setTexture(`rune-${RUNE_FRAME[st]}`);
    this.glow.setPosition(this.rune.x, this.rune.y);

    if (st === 'warn') {
      // pulse faster as the fire gets close
      const into = (this.rune.t - FIRE.darkS) / FIRE.warnS;
      const pulse = 1 + Math.sin(timeS * (10 + into * 14)) * 0.05;
      this.setSize(this.appear * pulse);
      this.glow.setAlpha(0.25 + into * 0.35);
    } else {
      this.setSize(this.appear);
      this.glow.setAlpha(st === 'fire' ? 0.75 : 0);
    }

    if (st === 'fire') {
      const a = (this.rune.t - FIRE.darkS - FIRE.warnS) / FIRE.fireS; // 0..1 through the burn
      const f = FIRE_SEQ[Math.min(FIRE_SEQ.length - 1, Math.floor(a * FIRE_SEQ.length))]!;
      const h = this.size * 2.1;
      this.pillar
        .setVisible(true)
        .setTexture(`fire-${f}`)
        .setPosition(this.rune.x, this.rune.y + this.size * VIEW.squash * 0.12)
        .setDepth(this.rune.y + 1); // in front of characters standing behind the rune
      this.pillar.setDisplaySize((h * this.pillar.width) / this.pillar.height, h);
    } else {
      this.pillar.setVisible(false);
    }
  }

  /** Burst into place at its new spot. */
  moved() {
    this.appear = 0.2;
    this.scene.tweens.add({ targets: this, appear: 1, duration: 350, ease: 'Back.Out' });
  }

  destroy() {
    this.scene.tweens.add({
      targets: [this.base, this.glow, this.pillar],
      alpha: 0,
      duration: 300,
      onComplete: () => [this.base, this.glow, this.pillar].forEach((o) => o.destroy()),
    });
  }
}

/** Spinning stars-and-flames ring above a stunned player's head. */
export class StunView {
  private img: Phaser.GameObjects.Image;
  constructor(scene: Phaser.Scene) {
    this.img = scene.add.image(0, 0, 'stun-0').setDisplaySize(110, 86);
  }
  update(x: number, y: number, timeS: number) {
    this.img.setTexture(`stun-${Math.floor(timeS * 12) % 4}`).setPosition(x, y - 150).setDepth(y + 2);
  }
  destroy() {
    this.img.destroy();
  }
}

/** A dropped gold coin that flies out, bobs and spins, then blinks before it vanishes. */
export class CoinView {
  readonly root: Phaser.GameObjects.Container;
  private face: Phaser.GameObjects.Container;
  private t = Math.random() * 6;

  constructor(
    private scene: Phaser.Scene,
    readonly coin: Coin,
  ) {
    const shadow = scene.add.ellipse(0, 0, 26, 26 * VIEW.squash * 0.5, 0x000000, 0.35);
    const disc = scene.add.circle(0, 0, 13, 0xffc93c).setStrokeStyle(3, 0x8a5a00);
    const star = scene.add.star(0, 0, 5, 3.5, 7.5, 0xfff1b0);
    this.face = scene.add.container(0, -16, [disc, star]);
    this.root = scene.add.container(coin.from.x, coin.from.y, [shadow, this.face]).setDepth(coin.y);
    // arc out of the fire to where it lands
    scene.tweens.add({ targets: this.root, x: coin.x, y: coin.y, duration: 380, ease: 'Quad.Out' });
    scene.tweens.add({ targets: this.face, y: -70, duration: 190, yoyo: true, ease: 'Quad.Out', onComplete: () => this.face.setY(-16) });
  }

  update(dt: number, nowMs: number) {
    this.t += dt;
    this.root.setDepth(this.root.y);
    if (this.face.y > -20) this.face.y = -16 + Math.sin(this.t * 4) * 3;
    this.face.scaleX = Math.cos(this.t * 5); // fake 3D spin
    const left = FIRE.coinLifeS - (nowMs - this.coin.bornMs) / 1000;
    this.root.setAlpha(left < 1.5 && Math.floor(nowMs / 120) % 2 === 0 ? 0.3 : 1);
  }

  destroy() {
    this.root.destroy();
  }
}

/** Floating "+1" / "-2" text. */
export function floatText(scene: Phaser.Scene, x: number, y: number, text: string, color: string, size = 34) {
  const t = scene.add
    .text(x, y, text, { fontFamily: 'Inter, sans-serif', fontSize: `${size}px`, fontStyle: '800', color, stroke: '#03070C', strokeThickness: 6 })
    .setOrigin(0.5)
    .setDepth(9500)
    .setScale(0.4);
  scene.tweens.add({ targets: t, scale: 1, duration: 160, ease: 'Back.Out' });
  scene.tweens.add({ targets: t, y: y - 70, alpha: 0, duration: 800, delay: 250, ease: 'Sine.In', onComplete: () => t.destroy() });
}
