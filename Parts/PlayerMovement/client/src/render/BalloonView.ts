import Phaser from 'phaser';
import { VIEW } from '../game/view';
import type { Balloon, PopEvent } from '../game/balloons';
import { softGlow } from './props';

const FLOAT_H = 92; // how high the balloon floats above its weight

/**
 * A balloon on a string, tied to a little weight on the floor.
 * Its position is the weight, so it depth-sorts like a character's feet.
 */
export class BalloonView {
  readonly root: Phaser.GameObjects.Container;
  private balloon: Phaser.GameObjects.Container;
  private string: Phaser.GameObjects.Graphics;
  private glow?: Phaser.GameObjects.Image;
  private t = Math.random() * 10;

  constructor(
    private scene: Phaser.Scene,
    readonly data: Balloon,
  ) {
    const { x, y, color, kind } = data;
    const dark = Phaser.Display.Color.IntegerToColor(color).darken(28).color;
    const gold = kind === 'gold';

    const shadow = scene.add.ellipse(0, 0, 40, 40 * VIEW.squash * 0.5, 0x000000, 0.35);
    const weight = scene.add.ellipse(0, -3, 14, 9, 0x2a2f38).setStrokeStyle(1.5, 0x101418);
    this.string = scene.add.graphics();

    const w = gold ? 54 : 48;
    const h = gold ? 64 : 58;
    const body = scene.add.ellipse(0, 0, w, h, color).setStrokeStyle(3, dark);
    const shine = scene.add.ellipse(-w * 0.2, -h * 0.2, w * 0.28, h * 0.32, 0xffffff, 0.55);
    const knot = scene.add.triangle(0, h / 2 + 3, -5, 0, 5, 0, 0, -7, dark);
    const parts: Phaser.GameObjects.GameObject[] = [body, shine, knot];
    if (gold) {
      // sparkle + "x3" so players know it is worth more
      const star = scene.add.star(w * 0.22, -h * 0.3, 4, 3, 9, 0xffffff, 0.95);
      scene.tweens.add({ targets: star, angle: 90, scale: { from: 0.7, to: 1.2 }, yoyo: true, repeat: -1, duration: 500 });
      const label = scene.add
        .text(0, 2, 'x3', { fontFamily: 'Inter, sans-serif', fontSize: '20px', fontStyle: '800', color: '#03070C' })
        .setOrigin(0.5);
      parts.push(star, label);
    }
    this.balloon = scene.add.container(0, -FLOAT_H, parts);

    const children: Phaser.GameObjects.GameObject[] = [shadow];
    if (gold) {
      this.glow = softGlow(scene, 0, -FLOAT_H, 150, 150, 0xffd98a, 0.45, 0);
      children.push(this.glow);
    }
    children.push(this.string, weight, this.balloon);
    this.root = scene.add.container(x, y, children).setDepth(y);

    // pop in: balloon inflates from the weight
    this.balloon.setScale(0.1);
    this.balloon.y = -10;
    scene.tweens.add({ targets: this.balloon, scale: 1, y: -FLOAT_H, duration: 420, ease: 'Back.Out' });
  }

  update(dt: number) {
    this.t += dt;
    const bob = Math.sin(this.t * 2.2) * 5;
    const sway = Math.sin(this.t * 1.3) * 7;
    this.balloon.x = sway;
    this.balloon.rotation = sway * 0.012;
    if (this.balloon.scale > 0.95) this.balloon.y = -FLOAT_H + bob;
    this.glow?.setPosition(this.balloon.x, this.balloon.y);

    // string from the weight to the knot, with a slight curve
    const kx = this.balloon.x;
    const ky = this.balloon.y + 34 * this.balloon.scale;
    this.string.clear().lineStyle(2, 0xf2eee4, 0.75);
    const curve = new Phaser.Curves.QuadraticBezier(new Phaser.Math.Vector2(0, -4), new Phaser.Math.Vector2(kx * 0.2 - 8, ky * 0.5), new Phaser.Math.Vector2(kx, ky));
    curve.draw(this.string, 12);
  }

  /** Burst into shards, show "+N" in the popper's colour, then remove. */
  pop(ev: PopEvent, playerColor: number) {
    const s = this.scene;
    const bx = this.root.x + this.balloon.x;
    const by = this.root.y + this.balloon.y;
    const depth = 9000;

    // flash ring
    const ring = s.add.circle(bx, by, 26).setStrokeStyle(6, 0xffffff, 0.9).setDepth(depth);
    s.tweens.add({ targets: ring, scale: 2.4, alpha: 0, duration: 260, ease: 'Quad.Out', onComplete: () => ring.destroy() });

    // rubber shards
    const n = ev.kind === 'gold' ? 16 : 10;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + Math.random() * 0.4;
      const d = 50 + Math.random() * 50;
      const shard = s.add
        .rectangle(bx, by, 6 + Math.random() * 8, 4 + Math.random() * 4, i % 3 === 0 ? 0xffffff : ev.color)
        .setRotation(a)
        .setDepth(depth);
      s.tweens.add({
        targets: shard,
        x: bx + Math.cos(a) * d,
        y: by + Math.sin(a) * d * 0.8 + 30,
        angle: shard.angle + (Math.random() - 0.5) * 400,
        alpha: 0,
        duration: 450 + Math.random() * 200,
        ease: 'Quad.Out',
        onComplete: () => shard.destroy(),
      });
    }

    // "+1" / "+3" in the popper's colour
    const css = '#' + playerColor.toString(16).padStart(6, '0');
    const txt = s.add
      .text(bx, by - 10, `+${ev.points}`, { fontFamily: 'Inter, sans-serif', fontSize: ev.kind === 'gold' ? '44px' : '34px', fontStyle: '800', color: css, stroke: '#03070C', strokeThickness: 6 })
      .setOrigin(0.5)
      .setDepth(depth + 1)
      .setScale(0.4);
    s.tweens.add({ targets: txt, scale: 1, duration: 180, ease: 'Back.Out' });
    s.tweens.add({ targets: txt, y: by - 80, alpha: 0, duration: 800, delay: 250, ease: 'Sine.In', onComplete: () => txt.destroy() });

    if (ev.kind === 'gold') s.cameras.main.shake(140, 0.004);
    this.root.destroy();
  }

  destroy() {
    this.root.destroy();
  }
}
