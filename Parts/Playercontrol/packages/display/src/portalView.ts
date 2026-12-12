import Phaser from 'phaser';
import type { PortalState } from '@playercontrol/shared';

/**
 * One lobby portal, styled after the team's mockup: a gold-rimmed arch with a soft glow in the world's
 * colour, standing at the back of a coloured floor pad, with the world name and tagline above it.
 * Positions in world units (1920x1080); (x, y) = pad centre on the floor.
 */
const ARCH = { w: 150, h: 185, rim: 7, inset: 15, base: 12 }; // base: arch bottom sits this far behind the pad centre
const GOLD = 0xd8a84e, CREAM = '#f2e6c8';
const GLOW_KEY = 'portal-glow';
const SERIF = 'Cormorant, Georgia, "Times New Roman", serif';

const hex = (c: string) => parseInt(c.slice(1), 16);
const shade = (c: number, k: number) => Phaser.Display.Color.IntegerToColor(c).darken(k).color;

/** White radial gradient texture, tinted per portal. */
function ensureGlow(scene: Phaser.Scene): void {
  if (scene.textures.exists(GLOW_KEY)) return;
  const t = scene.textures.createCanvas(GLOW_KEY, 128, 128)!;
  const ctx = t.getContext();
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.55)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  t.refresh();
}

/** Arch outline (flat bottom, round top), centred on x = 0 with its bottom at y = 0. */
function archPath(g: Phaser.GameObjects.Graphics, w: number, h: number): void {
  const r = w / 2;
  g.beginPath();
  g.moveTo(-r, 0);
  g.lineTo(-r, -h + r);
  g.arc(0, -h + r, r, Math.PI, 0, false);
  g.lineTo(r, 0);
  g.closePath();
}

export class PortalView {
  readonly worldId: string;
  private pad: Phaser.GameObjects.Graphics;
  private arch: Phaser.GameObjects.Container;
  private glow: Phaser.GameObjects.Image;
  private halo: Phaser.GameObjects.Image;
  private votes: Phaser.GameObjects.Text;
  private labels: Phaser.GameObjects.Container;
  private color: number;
  private t = Math.random() * 10;
  private hi = 0; // eased highlight 0..1 (someone on the pad)

  constructor(private scene: Phaser.Scene, p: PortalState, private x: number, private y: number, private rx: number, private ry: number) {
    ensureGlow(scene);
    this.worldId = p.world.id;
    this.color = hex(p.world.color);
    const c = this.color;

    // Floor pad (under everyone)
    this.pad = scene.add.graphics().setDepth(1);

    // Arch: gold halo behind, gold rim, dark inside tinted by the world colour, inner line, coloured glow.
    const by = y - ARCH.base;
    this.halo = scene.add.image(0, -ARCH.h * 0.5, GLOW_KEY).setTint(GOLD).setAlpha(0.35)
      .setDisplaySize(ARCH.w * 1.7, ARCH.h * 1.5).setBlendMode(Phaser.BlendModes.ADD);
    const g = scene.add.graphics();
    g.fillStyle(GOLD, 1); archPath(g, ARCH.w, ARCH.h); g.fillPath();
    g.fillStyle(0xf6d58a, 1); archPath(g, ARCH.w - 3, ARCH.h - 1.5); g.fillPath(); // light bevel
    g.fillStyle(shade(c, 78), 1); archPath(g, ARCH.w - ARCH.rim * 2, ARCH.h - ARCH.rim); g.fillPath();
    g.lineStyle(1.5, c, 0.45); archPath(g, ARCH.w - ARCH.inset * 2, ARCH.h - ARCH.inset); g.strokePath();
    this.glow = scene.add.image(0, -ARCH.h * 0.52, GLOW_KEY).setTint(c)
      .setDisplaySize(ARCH.w * 0.95, ARCH.h * 0.95).setBlendMode(Phaser.BlendModes.ADD);
    const sill = scene.add.rectangle(0, -2, ARCH.w - ARCH.rim * 2, 4, shade(c, 40), 0.9);
    // Characters on the back half of the pad walk behind the arch, the rest in front of it.
    this.arch = scene.add.container(x, by, [this.halo, g, this.glow, sill]).setDepth(by);

    // Name + tagline above the arch
    const name = scene.add.text(0, 0, p.world.name.toUpperCase(), {
      fontFamily: SERIF, fontSize: '34px', fontStyle: '700', color: CREAM,
    }).setOrigin(0.5, 1).setShadow(0, 0, '#d8a84e', 12, false, true);
    const tag = scene.add.text(0, 4, p.world.tagline, {
      fontFamily: 'Inter, system-ui, sans-serif', fontSize: '15px', color: '#d8a84e',
    }).setOrigin(0.5, 0);
    this.labels = scene.add.container(x, by - ARCH.h - 30, [name, tag]).setDepth(9000);

    this.votes = scene.add.text(x, y + ry + 8, '', {
      fontFamily: 'Inter, system-ui, sans-serif', fontSize: '18px', fontStyle: '600', color: '#ffffff', stroke: '#000000', strokeThickness: 4,
    }).setOrigin(0.5, 0).setDepth(2);
  }

  update(p: PortalState, dt: number): void {
    this.t += dt;
    this.hi += ((p.votes > 0 ? 1 : 0) - this.hi) * (1 - Math.exp(-8 * dt));
    const pulse = 0.5 + 0.5 * Math.sin(this.t * 2.2);
    const lead = p.leading ? 1 : 0;

    this.glow.setAlpha(0.55 + 0.25 * pulse + 0.2 * this.hi);
    this.halo.setAlpha(0.25 + 0.2 * this.hi + 0.25 * lead * pulse);

    const c = this.color, g = this.pad.clear();
    g.fillStyle(c, 0.12 + 0.18 * this.hi).fillEllipse(this.x, this.y, this.rx * 2.3, this.ry * 2.3); // soft outer glow
    g.fillStyle(c, 0.5 + 0.25 * this.hi).fillEllipse(this.x, this.y, this.rx * 2, this.ry * 2);
    g.lineStyle(lead ? 5 : 3, Phaser.Display.Color.IntegerToColor(c).lighten(25).color, 1).strokeEllipse(this.x, this.y, this.rx * 2, this.ry * 2);

    this.votes.setText(p.votes ? `${p.votes} vote${p.votes === 1 ? '' : 's'}` : '');
  }

  destroy(): void {
    this.pad.destroy();
    this.arch.destroy();
    this.labels.destroy();
    this.votes.destroy();
  }
}
