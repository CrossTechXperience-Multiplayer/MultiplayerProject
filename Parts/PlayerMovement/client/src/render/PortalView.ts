import Phaser from 'phaser';
import { VIEW } from '../game/view';
import type { Vec } from '../game/PlayerMotion';
import { BRAND, type WorldDef } from '../game/worlds';

/** A portal on the floor. Players vote by standing on its pad. */
export class PortalView {
  readonly pos: Vec;
  /** Floor pad half-size (ellipse because of the 3/4 view). */
  readonly padRx = 95;
  readonly padRy = 95 * VIEW.squash;

  private pad: Phaser.GameObjects.Ellipse;
  private padRing: Phaser.GameObjects.Ellipse;
  private arch: Phaser.GameObjects.Graphics;
  private inner: Phaser.GameObjects.Ellipse;
  private countText: Phaser.GameObjects.Text;
  private t = Math.random() * 10;
  private highlight = 0;
  private parts: Phaser.GameObjects.GameObject[] = [];

  constructor(scene: Phaser.Scene, x: number, y: number, readonly world: WorldDef) {
    this.pos = { x, y };

    this.pad = scene.add.ellipse(x, y, this.padRx * 2, this.padRy * 2, world.color, 0.12).setDepth(-1);
    this.padRing = scene.add.ellipse(x, y, this.padRx * 2, this.padRy * 2).setStrokeStyle(3, world.color, 0.8).setDepth(-1);

    // Arch standing behind the pad (drawn at the pad's back edge so characters walk in front of it).
    const archDepth = y - this.padRy;
    const backing = scene.add.ellipse(x, y - 110, 120, 170, 0x060b14, 1).setDepth(archDepth - 0.1); // hides the floor line behind the portal
    this.inner = scene.add.ellipse(x, y - 110, 120, 170, world.color, 0.35).setDepth(archDepth);
    this.arch = scene.add.graphics().setDepth(archDepth + 0.1);
    this.arch.lineStyle(6, BRAND.gold, 1);
    this.arch.beginPath();
    this.arch.moveTo(x - 66, y - 22);
    this.arch.lineTo(x - 66, y - 120);
    this.arch.arc(x, y - 120, 66, Math.PI, 0, false);
    this.arch.lineTo(x + 66, y - 22);
    this.arch.strokePath();

    const title = scene.add
      .text(x, y - 225, world.name.toUpperCase(), { fontFamily: 'Cormorant, serif', fontSize: '34px', fontStyle: '700', color: BRAND.creamCss })
      .setOrigin(0.5)
      .setDepth(archDepth);
    const tagline = scene.add
      .text(x, y - 195, world.tagline, { fontFamily: 'Inter, sans-serif', fontSize: '15px', color: BRAND.goldCss })
      .setOrigin(0.5)
      .setDepth(archDepth);

    this.countText = scene.add
      .text(x, y - 150, '', { fontFamily: 'Inter, sans-serif', fontSize: '38px', fontStyle: '800', color: '#ffffff', stroke: '#03070C', strokeThickness: 6 })
      .setOrigin(0.5)
      .setDepth(archDepth + 0.2);

    this.parts = [backing, this.pad, this.padRing, this.inner, this.arch, title, tagline, this.countText];
  }

  destroy() {
    this.parts.forEach((o) => o.destroy());
  }

  /** Winner effect: the portal flares open. */
  burst() {
    const scene = this.inner.scene;
    scene.tweens.add({ targets: this.inner, scale: 2.2, alpha: 1, duration: 900, ease: 'Cubic.In' });
    const ring = scene.add.ellipse(this.pos.x, this.pos.y, this.padRx * 2, this.padRy * 2).setStrokeStyle(6, this.world.color, 1).setDepth(this.pos.y);
    scene.tweens.add({ targets: ring, scale: 3, alpha: 0, duration: 900, ease: 'Cubic.Out' });
  }

  /** True if a point (character feet) is on the pad. */
  contains(p: Vec) {
    const nx = (p.x - this.pos.x) / this.padRx;
    const ny = (p.y - this.pos.y) / this.padRy;
    return nx * nx + ny * ny <= 1;
  }

  update(dt: number, occupants: number, leading: boolean) {
    this.t += dt;
    const targetHi = occupants > 0 ? 1 : 0;
    this.highlight += (targetHi - this.highlight) * (1 - Math.exp(-8 * dt));

    this.inner.setScale(1 + Math.sin(this.t * 2) * 0.04 + this.highlight * 0.08);
    this.inner.setAlpha(0.45 + this.highlight * 0.35 + Math.sin(this.t * 3) * 0.05);
    this.pad.setFillStyle(this.world.color, 0.1 + this.highlight * 0.25);
    this.padRing.setStrokeStyle(leading ? 5 : 3, leading ? BRAND.gold : this.world.color, 0.8 + this.highlight * 0.2);
    this.countText.setText(occupants > 0 ? String(occupants) : '');
  }
}
