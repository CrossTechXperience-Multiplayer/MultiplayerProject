import Phaser from 'phaser';
import { VIEW } from '../game/view';
import type { Obstacle } from '../game/obstacles';
import { BRAND } from '../game/worlds';

/**
 * Placeholder props drawn in code (no art files needed).
 * Every prop is drawn with its BASE at (x, y) and depth = y, so characters
 * walk behind it when they're above it and in front when below: 3/4 view.
 * Each returns its solid footprint (or null if you can walk through it).
 */

export type PropKind =
  | 'tree'
  | 'pine'
  | 'blossom'
  | 'deadtree'
  | 'rock'
  | 'crystal'
  | 'lantern'
  | 'mushroom'
  | 'pillar'
  | 'grave'
  | 'arcade'
  | 'spotlight'
  | 'cloud'
  | 'planetoid'
  | 'flower'
  | 'crate';

export interface PropOpts {
  color?: number; // main/accent colour
  scale?: number;
}

type PropFn = (scene: Phaser.Scene, x: number, y: number, o: Required<PropOpts>) => Obstacle | null;

const shade = (c: number, amt: number) =>
  amt >= 0 ? Phaser.Display.Color.IntegerToColor(c).lighten(amt).color : Phaser.Display.Color.IntegerToColor(c).darken(-amt).color;

const gfx = (scene: Phaser.Scene, x: number, y: number, s: number) => scene.add.graphics({ x, y }).setDepth(y).setScale(s);

/** Soft additive glow on the floor (light pool). */
/** Radial gradient texture (bright centre fading to nothing), created once. */
const ensureLightTexture = (scene: Phaser.Scene) => {
  if (scene.textures.exists('light')) return;
  const size = 128;
  const tex = scene.textures.createCanvas('light', size, size)!;
  const ctx = tex.getContext();
  const grd = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.4, 'rgba(255,255,255,0.45)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grd;
  ctx.fillRect(0, 0, size, size);
  tex.refresh();
};

/** Soft round glow, any size/shape. */
export const softGlow = (scene: Phaser.Scene, x: number, y: number, w: number, h: number, color: number, alpha: number, depth: number) => {
  ensureLightTexture(scene);
  return scene.add.image(x, y, 'light').setDisplaySize(w, h).setTint(color).setAlpha(alpha).setBlendMode(Phaser.BlendModes.ADD).setDepth(depth);
};

/** Glow on the floor under a light source. */
export const lightPool = (scene: Phaser.Scene, x: number, y: number, color: number, w = 160, alpha = 0.18) =>
  softGlow(scene, x, y, w, w * VIEW.squash, color, Math.min(1, alpha * 3), -500);

const groundShadow = (g: Phaser.GameObjects.Graphics, w: number) => {
  g.fillStyle(0x000000, 0.35).fillEllipse(0, 0, w, w * VIEW.squash * 0.75);
};

const PROPS: Record<PropKind, PropFn> = {
  tree: (scene, x, y, { color, scale }) => {
    const g = gfx(scene, x, y, scale);
    groundShadow(g, 90);
    g.fillStyle(0x5a3b24).fillRect(-8, -60, 16, 60);
    const leaf = color;
    g.fillStyle(shade(leaf, -25)).fillCircle(-26, -78, 30).fillCircle(26, -78, 30);
    g.fillStyle(leaf).fillCircle(0, -100, 40).fillCircle(-22, -84, 28).fillCircle(22, -84, 28);
    g.fillStyle(shade(leaf, 25), 0.8).fillCircle(-12, -114, 14);
    return { x, y: y - 4 * scale, rx: 22 * scale, ry: 10 * scale };
  },

  pine: (scene, x, y, { color, scale }) => {
    const g = gfx(scene, x, y, scale);
    groundShadow(g, 70);
    g.fillStyle(0x4a3020).fillRect(-6, -26, 12, 26);
    const layers = [
      [-42, -24, 42, -24, 0, -80],
      [-34, -56, 34, -56, 0, -112],
      [-24, -88, 24, -88, 0, -140],
    ];
    layers.forEach(([x1, y1, x2, y2, x3, y3], i) => {
      g.fillStyle(shade(color, -15 + i * 10)).fillTriangle(x1, y1, x2, y2, x3, y3);
      g.fillStyle(shade(color, 30), 0.35).fillTriangle(x3, y3, x3 + 6, y3 + 20, x1 + 14, y1);
    });
    return { x, y: y - 4 * scale, rx: 20 * scale, ry: 9 * scale };
  },

  blossom: (scene, x, y, { color, scale }) => {
    const g = gfx(scene, x, y, scale);
    groundShadow(g, 100);
    g.fillStyle(0x4b2e2a).fillRect(-7, -64, 14, 64);
    g.lineStyle(6, 0x4b2e2a).lineBetween(0, -50, -24, -76).lineBetween(0, -56, 22, -84);
    for (const [cx, cy, r] of [
      [-30, -86, 26],
      [28, -92, 26],
      [0, -110, 34],
      [-14, -92, 24],
      [16, -100, 24],
    ]) {
      g.fillStyle(shade(color, -10)).fillCircle(cx, cy, r);
      g.fillStyle(shade(color, 20), 0.7).fillCircle(cx - r * 0.3, cy - r * 0.3, r * 0.45);
    }
    return { x, y: y - 4 * scale, rx: 20 * scale, ry: 9 * scale };
  },

  deadtree: (scene, x, y, { scale }) => {
    const g = gfx(scene, x, y, scale);
    groundShadow(g, 70);
    g.lineStyle(10, 0x2a2233).lineBetween(0, 0, 0, -90);
    g.lineStyle(6, 0x2a2233).lineBetween(0, -60, -30, -96).lineBetween(0, -74, 28, -110).lineBetween(-30, -96, -44, -100);
    g.lineStyle(4, 0x2a2233).lineBetween(28, -110, 40, -118).lineBetween(0, -90, -8, -124);
    return { x, y: y - 3 * scale, rx: 14 * scale, ry: 7 * scale };
  },

  rock: (scene, x, y, { color, scale }) => {
    const g = gfx(scene, x, y, scale);
    groundShadow(g, 80);
    g.fillStyle(shade(color, -20)).fillPoints(
      [
        { x: -36, y: 0 },
        { x: -30, y: -26 },
        { x: -6, y: -40 },
        { x: 22, y: -32 },
        { x: 38, y: -8 },
        { x: 30, y: 4 },
      ].map((p) => new Phaser.Geom.Point(p.x, p.y)),
      true,
    );
    g.fillStyle(shade(color, 10)).fillPoints(
      [
        { x: -26, y: -24 },
        { x: -6, y: -38 },
        { x: 18, y: -30 },
        { x: 4, y: -18 },
      ].map((p) => new Phaser.Geom.Point(p.x, p.y)),
      true,
    );
    return { x, y: y - 6 * scale, rx: 34 * scale, ry: 13 * scale };
  },

  crystal: (scene, x, y, { color, scale }) => {
    lightPool(scene, x, y, color, 170 * scale, 0.22);
    const g = gfx(scene, x, y, scale);
    groundShadow(g, 70);
    const shard = (ox: number, h: number, w: number, lean: number) => {
      g.fillStyle(shade(color, -20)).fillTriangle(ox - w, 0, ox + w, 0, ox + lean, -h);
      g.fillStyle(shade(color, 30), 0.8).fillTriangle(ox - w * 0.2, -2, ox + w, 0, ox + lean, -h);
    };
    shard(-20, 46, 12, -14);
    shard(18, 54, 12, 12);
    shard(0, 86, 16, 0);
    const glow = scene.add.circle(x, y - 50 * scale, 34 * scale, color, 0.18).setBlendMode(Phaser.BlendModes.ADD).setDepth(y + 0.1);
    scene.tweens.add({ targets: glow, alpha: 0.05, scale: 1.25, duration: 1600 + Math.random() * 800, yoyo: true, repeat: -1 });
    return { x, y: y - 4 * scale, rx: 30 * scale, ry: 12 * scale };
  },

  lantern: (scene, x, y, { color, scale }) => {
    lightPool(scene, x, y, color, 220 * scale, 0.16);
    const g = gfx(scene, x, y, scale);
    groundShadow(g, 34);
    g.fillStyle(0x1b1f2a).fillRect(-4, -96, 8, 96).fillRect(-12, -4, 24, 6);
    g.fillStyle(0x1b1f2a).fillRect(-12, -118, 24, 4);
    g.fillStyle(color).fillRoundedRect(-9, -114, 18, 20, 4);
    const glow = scene.add.circle(x, y - 104 * scale, 26 * scale, color, 0.3).setBlendMode(Phaser.BlendModes.ADD).setDepth(y + 0.1);
    scene.tweens.add({ targets: glow, alpha: 0.15, duration: 900 + Math.random() * 900, yoyo: true, repeat: -1 });
    return { x, y: y - 2 * scale, rx: 9 * scale, ry: 5 * scale };
  },

  mushroom: (scene, x, y, { color, scale }) => {
    const g = gfx(scene, x, y, scale);
    groundShadow(g, 64);
    g.fillStyle(0xefe3cf).fillRoundedRect(-10, -40, 20, 40, 8);
    g.fillStyle(color).fillEllipse(0, -44, 76, 46);
    g.fillStyle(shade(color, -25)).fillEllipse(0, -32, 70, 14);
    g.fillStyle(0xffffff, 0.85).fillCircle(-16, -52, 6).fillCircle(12, -58, 5).fillCircle(22, -44, 4);
    return { x, y: y - 3 * scale, rx: 16 * scale, ry: 8 * scale };
  },

  pillar: (scene, x, y, { color, scale }) => {
    const g = gfx(scene, x, y, scale);
    groundShadow(g, 70);
    g.fillStyle(shade(color, -30)).fillRect(-26, -12, 52, 12);
    g.fillStyle(shade(color, -10)).fillRect(-18, -110, 36, 100);
    g.fillStyle(shade(color, 15)).fillRect(-18, -110, 10, 100);
    g.fillStyle(shade(color, -10)).fillPoints(
      [
        { x: -22, y: -108 },
        { x: 22, y: -108 },
        { x: 22, y: -122 },
        { x: 8, y: -132 },
        { x: -4, y: -118 },
        { x: -22, y: -126 },
      ].map((p) => new Phaser.Geom.Point(p.x, p.y)),
      true,
    );
    return { x, y: y - 5 * scale, rx: 24 * scale, ry: 10 * scale };
  },

  grave: (scene, x, y, { color, scale }) => {
    const g = gfx(scene, x, y, scale);
    groundShadow(g, 60);
    g.fillStyle(shade(color, -20)).fillRoundedRect(-22, -58, 44, 58, { tl: 20, tr: 20, bl: 2, br: 2 });
    g.fillStyle(shade(color, 10)).fillRoundedRect(-22, -58, 12, 56, { tl: 20, tr: 0, bl: 2, br: 0 });
    g.lineStyle(3, shade(color, -45)).lineBetween(-8, -38, 8, -38).lineBetween(0, -46, 0, -24);
    return { x, y: y - 3 * scale, rx: 22 * scale, ry: 8 * scale };
  },

  arcade: (scene, x, y, { color, scale }) => {
    lightPool(scene, x, y + 10 * scale, color, 150 * scale, 0.2);
    const g = gfx(scene, x, y, scale);
    groundShadow(g, 70);
    g.fillStyle(0x15122a).fillRect(-26, -120, 52, 120);
    g.fillStyle(color).fillRect(-26, -120, 52, 14);
    g.fillStyle(0x0a0816).fillRect(-20, -100, 40, 34);
    g.fillStyle(color, 0.55).fillRect(-17, -97, 34, 28);
    g.fillStyle(0xffffff, 0.8).fillRect(-6, -88, 4, 4).fillRect(4, -80, 4, 4);
    g.fillStyle(0x221d3d).fillRect(-26, -62, 52, 16);
    g.fillStyle(0xff4d6d).fillCircle(-10, -54, 4);
    g.fillStyle(0x4cc9f0).fillCircle(8, -54, 3).fillCircle(16, -54, 3);
    return { x, y: y - 4 * scale, rx: 28 * scale, ry: 10 * scale };
  },

  spotlight: (scene, x, y, { color, scale }) => {
    // Beam pivots around the lamp (graphics rotate around their own 0,0).
    const beam = scene.add.graphics({ x, y: y - 62 * scale }).setDepth(-600).setBlendMode(Phaser.BlendModes.ADD);
    beam.fillStyle(color, 0.07).fillTriangle(0, 0, -150 * scale, -420 * scale, 150 * scale, -420 * scale);
    beam.fillStyle(color, 0.06).fillTriangle(0, 0, -70 * scale, -420 * scale, 70 * scale, -420 * scale);
    scene.tweens.add({ targets: beam, angle: { from: -14, to: 14 }, duration: 3000 + Math.random() * 2000, yoyo: true, repeat: -1, ease: 'Sine.InOut' });
    const g = gfx(scene, x, y, scale);
    groundShadow(g, 60);
    g.lineStyle(4, 0x2b2b33).lineBetween(-20, 0, 0, -50).lineBetween(20, 0, 0, -50).lineBetween(0, 0, 0, -50);
    g.fillStyle(0x2b2b33).fillRoundedRect(-18, -76, 36, 28, 6);
    g.fillStyle(color).fillCircle(0, -62, 9);
    return { x, y: y - 3 * scale, rx: 22 * scale, ry: 9 * scale };
  },

  cloud: (scene, x, y, { color, scale }) => {
    const g = gfx(scene, x, y, scale);
    g.fillStyle(0x000000, 0.18).fillEllipse(0, 0, 110, 26);
    g.fillStyle(shade(color, -8)).fillCircle(-34, -22, 24).fillCircle(34, -22, 24);
    g.fillStyle(color).fillCircle(0, -36, 34).fillCircle(-20, -26, 26).fillCircle(20, -26, 26);
    g.fillStyle(0xffffff, 0.5).fillCircle(-10, -48, 12);
    scene.tweens.add({ targets: g, y: y - 6, duration: 2200 + Math.random() * 1000, yoyo: true, repeat: -1, ease: 'Sine.InOut' });
    return { x, y: y - 4 * scale, rx: 40 * scale, ry: 12 * scale };
  },

  planetoid: (scene, x, y, { color, scale }) => {
    // Floats above the floor: you can walk under it.
    const shadow = scene.add.ellipse(x, y, 60 * scale, 16 * scale, 0x000000, 0.3).setDepth(-400);
    const g = scene.add.graphics({ x, y: y - 90 * scale }).setDepth(y).setScale(scale);
    g.fillStyle(shade(color, -20)).fillCircle(0, 0, 28);
    g.fillStyle(color).fillCircle(-6, -6, 22);
    g.fillStyle(shade(color, -35), 0.6).fillCircle(8, 8, 6).fillCircle(-10, 6, 4);
    g.lineStyle(3, 0xffffff, 0.5).strokeEllipse(0, 0, 86, 18);
    scene.tweens.add({ targets: g, y: g.y - 14, duration: 2400 + Math.random() * 1200, yoyo: true, repeat: -1, ease: 'Sine.InOut' });
    scene.tweens.add({ targets: shadow, scaleX: 0.8, duration: 2400, yoyo: true, repeat: -1, ease: 'Sine.InOut' });
    return null;
  },

  flower: (scene, x, y, { color, scale }) => {
    const g = gfx(scene, x, y, scale);
    groundShadow(g, 50);
    g.lineStyle(6, 0x3f9b3a).lineBetween(0, 0, 0, -64);
    g.fillStyle(0x3f9b3a).fillEllipse(-12, -26, 22, 10).fillEllipse(12, -38, 22, 10);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      g.fillStyle(color).fillCircle(Math.cos(a) * 16, -80 + Math.sin(a) * 16, 11);
    }
    g.fillStyle(0xffd23f).fillCircle(0, -80, 12);
    g.fillStyle(0x222222).fillCircle(-4, -82, 2).fillCircle(4, -82, 2);
    g.lineStyle(2, 0x222222).beginPath().arc(0, -79, 5, 0.2, Math.PI - 0.2).strokePath();
    return { x, y: y - 2 * scale, rx: 10 * scale, ry: 5 * scale };
  },

  crate: (scene, x, y, { color, scale }) => {
    const g = gfx(scene, x, y, scale);
    groundShadow(g, 70);
    g.fillStyle(shade(color, -25)).fillRect(-30, -50, 60, 50);
    g.fillStyle(color).fillRect(-30, -62, 60, 14);
    g.lineStyle(3, shade(color, -45)).strokeRect(-30, -50, 60, 50).lineBetween(-30, -50, 30, 0).lineBetween(30, -50, -30, 0);
    return { x, y: y - 5 * scale, rx: 32 * scale, ry: 11 * scale };
  },
};

export function addProp(scene: Phaser.Scene, kind: PropKind, x: number, y: number, opts: PropOpts = {}): Obstacle | null {
  const ob = PROPS[kind](scene, x, y, { color: opts.color ?? BRAND.gold, scale: opts.scale ?? 1 });
  // Footprints above were drawn for a low camera (squash ~0.42): adapt to the current angle.
  if (ob) ob.ry *= VIEW.squash / 0.42;
  return ob;
}
