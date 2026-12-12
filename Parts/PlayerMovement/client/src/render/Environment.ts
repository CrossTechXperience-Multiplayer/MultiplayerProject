import Phaser from 'phaser';
import type { Obstacle } from '../game/obstacles';
import type { Backdrop, ParticleKind, Theme } from '../game/themes';
import { VIEW } from '../game/view';
import { addProp, softGlow } from './props';

export const WORLD_W = 1920;
export const WORLD_H = 1080;
/** Where the back wall meets the floor (see game/view.ts). */
export const HORIZON = VIEW.horizon;

/**
 * Backdrops are designed for a horizon at y=430. We draw them in that "design space",
 * then shrink the whole thing (uniformly, so circles stay round) into the sky strip.
 * The design space is made wider so the shrunk backdrop still fills the screen width.
 */
const DESIGN_H = 430;
const K = HORIZON / DESIGN_H;
const BW = WORLD_W / K;
const X0 = WORLD_W / 2 - BW / 2;
const X1 = X0 + BW;

const BACK = -900; // depth of backdrop art

// ------------------------------------------------------------------ utils

/** Seeded random so each world always looks the same. */
export function seededRandom(seedText: string) {
  let a = 0;
  for (let i = 0; i < seedText.length; i++) a = (Math.imul(31, a) + seedText.charCodeAt(i)) | 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const shade = (c: number, amt: number) =>
  amt >= 0 ? Phaser.Display.Color.IntegerToColor(c).lighten(amt).color : Phaser.Display.Color.IntegerToColor(c).darken(-amt).color;

const pts = (arr: number[]) => {
  const out: Phaser.Geom.Point[] = [];
  for (let i = 0; i < arr.length; i += 2) out.push(new Phaser.Geom.Point(arr[i], arr[i + 1]));
  return out;
};

// ------------------------------------------------------------------ sky + floor

export function drawSky(scene: Phaser.Scene, top: number, bottom: number) {
  const g = scene.add.graphics().setDepth(-1000);
  g.fillGradientStyle(top, top, bottom, bottom, 1);
  g.fillRect(0, 0, WORLD_W, HORIZON);
}

export function drawFloor(scene: Phaser.Scene, back: number, front: number, gridColor: number, gridAlpha: number) {
  const g = scene.add.graphics().setDepth(-998);
  g.fillGradientStyle(back, back, front, front, 1);
  g.fillRect(0, HORIZON, WORLD_W, WORLD_H - HORIZON);
  // Perspective grid: lines converge to a vanishing point above the horizon.
  g.lineStyle(1.5, gridColor, gridAlpha);
  const vanishY = HORIZON - 1400; // far away = lines almost parallel = more top-down
  const t = (HORIZON - vanishY) / (WORLD_H - vanishY);
  for (let i = -14; i <= 14; i++) g.lineBetween(WORLD_W / 2 + i * 300 * t, HORIZON, WORLD_W / 2 + i * 300, WORLD_H);
  for (let y = HORIZON + 30; y < WORLD_H; y += 50 + (y - HORIZON) * 0.06) g.lineBetween(0, y, WORLD_W, y);
  // Soft horizon haze
  scene.add.rectangle(WORLD_W / 2, HORIZON + 10, WORLD_W, 40, 0xffffff, 0.035).setDepth(-997);
}

export function drawStars(scene: Phaser.Scene, count: number, maxY = HORIZON - 20, x0 = 0, width = WORLD_W) {
  for (let i = 0; i < count; i++) {
    const s = scene.add.circle(x0 + Math.random() * width, Math.random() * maxY, Math.random() * 1.6 + 0.4, 0xffffff, Math.random() * 0.6 + 0.2).setDepth(-999);
    scene.tweens.add({ targets: s, alpha: 0.1, duration: 1200 + Math.random() * 2500, yoyo: true, repeat: -1, delay: Math.random() * 2000 });
  }
}

const glowCircle = (scene: Phaser.Scene, x: number, y: number, r: number, color: number) => {
  softGlow(scene, x, y, r * 5, r * 5, color, 0.35, BACK - 5);
  return scene.add.circle(x, y, r, color, 1).setDepth(BACK - 4);
};

/** Mountain range silhouette across the whole width. */
const mountainRange = (g: Phaser.GameObjects.Graphics, rnd: () => number, baseY: number, height: number, color: number, snow?: number) => {
  const peaks: number[] = [X0, baseY];
  let x = X0 - 60;
  while (x < X1 + 120) {
    const w = 140 + rnd() * 220;
    peaks.push(x + w / 2, baseY - height * (0.5 + rnd() * 0.5), x + w, baseY - height * (0.15 + rnd() * 0.2));
    x += w;
  }
  peaks.push(X1, baseY);
  g.fillStyle(color).fillPoints(pts(peaks), true);
  if (snow !== undefined) {
    for (let i = 2; i < peaks.length - 2; i += 4) {
      const px = peaks[i];
      const py = peaks[i + 1];
      g.fillStyle(snow, 0.85).fillTriangle(px, py, px - 26, py + 30, px + 26, py + 30);
    }
  }
};

// ------------------------------------------------------------------ backdrops

export function drawBackdrop(scene: Phaser.Scene, kind: Backdrop, rnd: () => number) {
  const g = scene.add.graphics().setDepth(BACK);
  const H = DESIGN_H;
  const before = new Set(scene.children.list);

  switch (kind) {
    case 'castles': {
      drawStars(scene, 120, 300, X0, BW);
      glowCircle(scene, 1520, 140, 46, 0xfff4d6);
      mountainRange(g, rnd, H, 190, 0x2a2350);
      mountainRange(g, rnd, H, 120, 0x1f2a3e);
      // Castle on a hill, left of centre
      const cx = 560;
      // hill (upper half of an ellipse, so it doesn't spill onto the floor)
      const hill: number[] = [];
      for (let a = Math.PI; a <= Math.PI * 2 + 0.001; a += Math.PI / 24) hill.push(cx + Math.cos(a) * 320, H + Math.sin(a) * 70);
      g.fillStyle(0x1a2236).fillPoints(pts(hill), true);
      const tower = (x: number, w: number, h: number) => {
        g.fillStyle(0x10141f).fillRect(x - w / 2, H - 40 - h, w, h + 40);
        g.fillStyle(0x0b0e17).fillTriangle(x - w / 2 - 8, H - 40 - h, x + w / 2 + 8, H - 40 - h, x, H - 40 - h - w * 1.3);
        // flag
        g.lineStyle(2, 0x0b0e17).lineBetween(x, H - 40 - h - w * 1.3, x, H - 60 - h - w * 1.3);
        g.fillStyle(0xd8a84e).fillTriangle(x, H - 60 - h - w * 1.3, x + 18, H - 54 - h - w * 1.3, x, H - 48 - h - w * 1.3);
        // lit windows
        for (let wy = H - 30 - h + 16; wy < H - 50; wy += 30) {
          if (rnd() < 0.6) g.fillStyle(0xffc861, 0.9).fillRect(x - 4, wy, 8, 12);
        }
      };
      g.fillStyle(0x10141f).fillRect(cx - 170, H - 120, 340, 90);
      for (let bx = cx - 170; bx < cx + 170; bx += 24) g.fillRect(bx, H - 132, 14, 12); // battlements
      tower(cx - 180, 54, 130);
      tower(cx + 180, 54, 120);
      tower(cx - 60, 44, 190);
      tower(cx + 70, 64, 230);
      // A second, distant castle on the right
      g.fillStyle(0x1a2238).fillRect(1300, H - 90, 22, 90).fillRect(1340, H - 120, 26, 120).fillRect(1380, H - 80, 20, 80);
      g.fillTriangle(1336, H - 120, 1370, H - 120, 1353, H - 158);
      // Fog band
      for (let i = 0; i < 5; i++) {
        const fog = softGlow(scene, (X0 + rnd() * BW), H - 6, 700 + rnd() * 500, 90, 0xc9b8ff, 0.18, BACK + 1);
        scene.tweens.add({ targets: fog, x: fog.x + 120, duration: 9000 + rnd() * 5000, yoyo: true, repeat: -1, ease: 'Sine.InOut' });
      }
      break;
    }
    case 'mountains': {
      glowCircle(scene, 1400, 170, 54, 0xfff1b8);
      mountainRange(g, rnd, H, 260, 0x3f6f8a, 0xf2f6ff);
      mountainRange(g, rnd, H, 160, 0x2f5a5a);
      mountainRange(g, rnd, H, 80, 0x234a33);
      break;
    }
    case 'sunset': {
      const sun = glowCircle(scene, WORLD_W / 2, H - 70, 150, 0xffd27a);
      sun.setFillStyle(0xffc46b);
      // horizontal gaps through the sun
      for (let i = 0; i < 5; i++) g.fillStyle(0xff8a8a).fillRect(WORLD_W / 2 - 160, H - 80 + i * 16, 320, 4 + i);
      mountainRange(g, rnd, H, 150, 0x5a2e5e);
      mountainRange(g, rnd, H, 70, 0x3e2346);
      for (let i = 0; i < 6; i++) {
        const c = scene.add.ellipse((X0 + rnd() * BW), 80 + rnd() * 160, 260 + rnd() * 200, 18, 0xffd0e0, 0.25).setDepth(BACK - 3);
        scene.tweens.add({ targets: c, x: c.x + 80, duration: 12000, yoyo: true, repeat: -1, ease: 'Sine.InOut' });
      }
      break;
    }
    case 'spooky': {
      drawStars(scene, 90, 300, X0, BW);
      glowCircle(scene, 1420, 150, 80, 0xe8e4ff);
      mountainRange(g, rnd, H, 110, 0x1c1030);
      for (let i = 0; i < 9; i++) {
        const x = (X0 + rnd() * BW);
        const h = 80 + rnd() * 90;
        g.lineStyle(8, 0x0d0816).lineBetween(x, H, x, H - h);
        g.lineStyle(4, 0x0d0816).lineBetween(x, H - h * 0.6, x - 30, H - h * 0.9).lineBetween(x, H - h * 0.75, x + 26, H - h);
      }
      // Bats
      for (let i = 0; i < 5; i++) {
        const bat = scene.add.triangle((X0 + rnd() * BW), 80 + rnd() * 160, 0, 0, 10, 6, 20, 0, 0x0d0816).setDepth(BACK - 2);
        scene.tweens.add({ targets: bat, x: bat.x + 300 - rnd() * 600, y: bat.y + 40, duration: 4000 + rnd() * 3000, yoyo: true, repeat: -1, ease: 'Sine.InOut' });
        scene.tweens.add({ targets: bat, scaleY: 0.3, duration: 160, yoyo: true, repeat: -1 });
      }
      break;
    }
    case 'clouds': {
      for (let i = 0; i < 12; i++) {
        const x = (X0 + rnd() * BW);
        const y = 60 + rnd() * 300;
        const s = 0.6 + rnd() * 1.2;
        const c = scene.add.container(x, y).setDepth(BACK - 3 + (y / 1000));
        const col = [0xfff0fb, 0xe6d9ff, 0xffd6ef][i % 3];
        c.add([scene.add.circle(-40 * s, 0, 30 * s, col, 0.8), scene.add.circle(40 * s, 0, 30 * s, col, 0.8), scene.add.circle(0, -18 * s, 42 * s, col, 0.85)]);
        scene.tweens.add({ targets: c, x: x + 60, duration: 8000 + rnd() * 6000, yoyo: true, repeat: -1, ease: 'Sine.InOut' });
      }
      // Floating islands
      for (const [x, y, w] of [
        [380, 220, 160],
        [1540, 260, 200],
        [980, 160, 110],
      ]) {
        const isl = scene.add.graphics({ x, y }).setDepth(BACK);
        isl.fillStyle(0x8f7ad6).fillTriangle(-w / 2, 0, w / 2, 0, 0, w * 0.7);
        isl.fillStyle(0xbfa8ff).fillEllipse(0, 0, w, 26);
        isl.fillStyle(0xffd6ef).fillCircle(-w * 0.2, -16, 14).fillCircle(w * 0.15, -20, 18);
        scene.tweens.add({ targets: isl, y: y - 12, duration: 3000 + rnd() * 1500, yoyo: true, repeat: -1, ease: 'Sine.InOut' });
      }
      break;
    }
    case 'skyline': {
      drawStars(scene, 60, 220, X0, BW);
      const layer = (color: number, minH: number, maxH: number, lit: number) => {
        let x = X0;
        while (x < X1) {
          const w = 60 + rnd() * 90;
          const h = minH + rnd() * (maxH - minH);
          g.fillStyle(color).fillRect(x, H - h, w - 6, h);
          for (let wy = H - h + 12; wy < H - 12; wy += 18) {
            for (let wx = x + 8; wx < x + w - 16; wx += 14) if (rnd() < lit) g.fillStyle(0xffd98a, 0.8).fillRect(wx, wy, 6, 8);
          }
          x += w;
        }
      };
      layer(0x1c2236, 120, 300, 0.08);
      layer(0x12151f, 60, 180, 0.18);
      // Searchlight
      const beam = scene.add.graphics({ x: 1450, y: H - 120 }).setDepth(BACK - 1).setBlendMode(Phaser.BlendModes.ADD);
      beam.fillStyle(0xffffff, 0.07).fillTriangle(0, 0, -70, -460, 70, -460);
      scene.tweens.add({ targets: beam, angle: { from: -25, to: 25 }, duration: 5000, yoyo: true, repeat: -1, ease: 'Sine.InOut' });
      break;
    }
    case 'hills': {
      // Cartoon sun with rays
      const sun = scene.add.container(1560, 130).setDepth(BACK - 3);
      const rays = scene.add.graphics();
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        rays.fillStyle(0xffe066).fillTriangle(Math.cos(a) * 70, Math.sin(a) * 70, Math.cos(a + 0.15) * 105, Math.sin(a + 0.15) * 105, Math.cos(a - 0.15) * 105, Math.sin(a - 0.15) * 105);
      }
      sun.add([rays, scene.add.circle(0, 0, 62, 0xffd23f)]);
      scene.tweens.add({ targets: rays, angle: 360, duration: 30000, repeat: -1 });
      for (const [col, base, amp] of [
        [0x7fd36a, H, 140],
        [0x5cbf4f, H, 90],
      ] as const) {
        for (let x = X0 - 100; x < X1 + 200; x += 260 + rnd() * 120) g.fillStyle(col).fillEllipse(x, base, 380 + rnd() * 200, amp * 2);
      }
      for (let i = 0; i < 5; i++) {
        const c = scene.add.container((X0 + rnd() * BW), 70 + rnd() * 150).setDepth(BACK - 2);
        c.add([scene.add.circle(-30, 0, 24, 0xffffff), scene.add.circle(30, 0, 24, 0xffffff), scene.add.circle(0, -14, 32, 0xffffff)]);
        scene.tweens.add({ targets: c, x: c.x + 100, duration: 10000 + rnd() * 5000, yoyo: true, repeat: -1, ease: 'Sine.InOut' });
      }
      break;
    }
    case 'stage': {
      // Back screen
      g.fillStyle(0x1a1410).fillRect(X0, 0, BW, H);
      g.fillStyle(0x0e0b09).fillRect(420, 70, 1080, H - 110);
      const screen = scene.add.rectangle(960, 70 + (H - 110) / 2, 1040, H - 150, 0xf28c28, 0.08).setDepth(BACK + 1).setBlendMode(Phaser.BlendModes.ADD);
      scene.tweens.add({ targets: screen, alpha: 0.03, duration: 180, yoyo: true, repeat: -1, repeatDelay: 2200 });
      // Curtains
      for (const side of [0, 1]) {
        for (let i = 0; i < 8; i++) {
          const x = side === 0 ? X0 + i * 48 : X1 - (i + 1) * 48;
          g.fillStyle(i % 2 ? 0x8a1620 : 0xa81c28).fillRect(x, 0, 48, H);
        }
      }
      g.fillStyle(0x6e1018).fillRect(X0, 0, BW, 50);
      // Marquee bulbs
      for (let x = X0 + 30; x < X1; x += 40) {
        const b = scene.add.circle(x, 50, 6, 0xffe6a8).setDepth(BACK + 2);
        scene.tweens.add({ targets: b, alpha: 0.3, duration: 400, yoyo: true, repeat: -1, delay: (x / 40) % 2 ? 0 : 400 });
      }
      break;
    }
    case 'planets': {
      drawStars(scene, 220, H, X0, BW);
      // Nebula
      for (let i = 0; i < 6; i++) {
        const r = 320 + rnd() * 400;
        softGlow(scene, (X0 + rnd() * BW), rnd() * H, r, r, [0x6b3fd8, 0x1f6fd8, 0xd83f9b][i % 3], 0.3, BACK - 6);
      }
      // Big ringed planet
      const p = scene.add.graphics({ x: 1450, y: 210 }).setDepth(BACK - 3);
      p.lineStyle(10, 0xf0c48a, 0.5).strokeEllipse(0, 0, 360, 70);
      p.fillStyle(0xc77d3a).fillCircle(0, 0, 110);
      p.fillStyle(0xe0a060, 0.8).fillRect(-108, -30, 216, 16).fillRect(-100, 20, 200, 12);
      p.fillStyle(0x000000, 0.25).fillCircle(30, 20, 100);
      scene.tweens.add({ targets: p, y: 200, duration: 6000, yoyo: true, repeat: -1, ease: 'Sine.InOut' });
      glowCircle(scene, 380, 150, 36, 0x9ad8ff);
      scene.add.circle(560, 260, 16, 0xb084ff).setDepth(BACK - 3);
      break;
    }
    case 'synthwave': {
      const sun = glowCircle(scene, WORLD_W / 2, H - 60, 170, 0xff4fd8);
      sun.setFillStyle(0xff6ad5);
      for (let i = 0; i < 7; i++) g.fillStyle(0x4a1a6a).fillRect(WORLD_W / 2 - 180, H - 110 + i * 15, 360, 3 + i * 1.5);
      // Blocky (pixel) mountains
      for (const [col, h, step] of [
        [0x2a0f4a, 170, 40],
        [0x1a0a33, 100, 30],
      ] as const) {
        const arr: number[] = [X0, H];
        let y = H - 20;
        for (let x = X0; x <= X1; x += step) {
          y = Phaser.Math.Clamp(y + (rnd() < 0.5 ? -step : step), H - h, H - 10);
          arr.push(x, y, x + step, y);
        }
        arr.push(X1, H);
        g.fillStyle(col).fillPoints(pts(arr), true);
      }
      g.lineStyle(3, 0xff4fd8, 0.9).lineBetween(X0, H, X1, H);
      drawStars(scene, 80, 250, X0, BW);
      break;
    }
  }

  // Shrink everything we just drew into the sky strip.
  const drawn = scene.children.list.filter((o) => !before.has(o));
  drawn.sort((p, q) => (p as unknown as { depth: number }).depth - (q as unknown as { depth: number }).depth);
  scene.add.container(WORLD_W / 2 - (WORLD_W / 2) * K, 0, drawn).setScale(K).setDepth(BACK);
}

// ------------------------------------------------------------------ particles

export function ensureParticleTextures(scene: Phaser.Scene) {
  if (scene.textures.exists('p-dot')) return;
  const g = scene.make.graphics({}, false);
  for (let r = 8; r > 0; r--) g.fillStyle(0xffffff, 0.12 + (8 - r) * 0.11).fillCircle(8, 8, r);
  g.generateTexture('p-dot', 16, 16);
  g.clear().fillStyle(0xffffff).fillRect(0, 0, 6, 6);
  g.generateTexture('p-square', 6, 6);
  g.clear().fillStyle(0xffffff).fillEllipse(6, 4, 12, 7);
  g.generateTexture('p-petal', 12, 8);
  g.clear().lineStyle(2, 0xffffff, 0.9).strokeCircle(10, 10, 8).fillStyle(0xffffff, 0.8).fillCircle(7, 7, 2);
  g.generateTexture('p-bubble', 20, 20);
  g.destroy();
}

export function addParticles(scene: Phaser.Scene, kind: ParticleKind, color: number) {
  ensureParticleTextures(scene);
  const W = { min: -50, max: WORLD_W + 50 };
  const ADD = Phaser.BlendModes.ADD;
  const configs: Record<ParticleKind, [string, Phaser.Types.GameObjects.Particles.ParticleEmitterConfig]> = {
    motes: ['p-dot', { x: W, y: { min: HORIZON, max: WORLD_H }, speedY: { min: -28, max: -10 }, speedX: { min: -8, max: 8 }, lifespan: { min: 4000, max: 8000 }, scale: { start: 0.55, end: 0 }, alpha: { start: 0.9, end: 0 }, tint: color, frequency: 70, blendMode: ADD }],
    petals: ['p-petal', { x: { min: -300, max: WORLD_W }, y: -20, speedY: { min: 40, max: 85 }, speedX: { min: 20, max: 70 }, rotate: { start: 0, end: 360 }, lifespan: 16000, scale: { min: 0.8, max: 1.4 }, alpha: 0.85, tint: [color, 0xffffff, 0xff8fb5], frequency: 160 }],
    fireflies: ['p-dot', { x: W, y: { min: 250, max: WORLD_H }, speed: { min: 4, max: 22 }, angle: { min: 0, max: 360 }, lifespan: { min: 2500, max: 5000 }, scale: { min: 0.25, max: 0.55 }, alpha: { start: 1, end: 0 }, tint: color, frequency: 110, blendMode: ADD }],
    bubbles: ['p-bubble', { x: W, y: WORLD_H + 20, speedY: { min: -60, max: -25 }, speedX: { min: -10, max: 10 }, lifespan: 16000, scale: { min: 0.5, max: 1.5 }, alpha: { start: 0.6, end: 0.1 }, tint: [0xffffff, 0xffd6ef, 0xd6e4ff], frequency: 240 }],
    embers: ['p-dot', { x: W, y: WORLD_H + 10, speedY: { min: -90, max: -40 }, speedX: { min: -20, max: 20 }, lifespan: { min: 5000, max: 9000 }, scale: { start: 0.45, end: 0 }, alpha: { start: 1, end: 0 }, tint: [color, 0xffc861], frequency: 80, blendMode: ADD }],
    confetti: ['p-square', { x: W, y: -10, speedY: { min: 60, max: 120 }, speedX: { min: -30, max: 30 }, rotate: { start: 0, end: 720 }, lifespan: 12000, scale: { min: 1, max: 1.8 }, tint: [0xff5a7a, 0xffd23f, 0x4cc9f0, 0x8ae234, 0xb084ff], frequency: 90 }],
    dust: ['p-dot', { x: W, y: { min: 0, max: WORLD_H }, speed: { min: 2, max: 10 }, angle: { min: 0, max: 360 }, lifespan: { min: 6000, max: 10000 }, scale: { min: 0.15, max: 0.4 }, alpha: { start: 0.5, end: 0 }, tint: color, frequency: 90, blendMode: ADD }],
    stars: ['p-dot', { x: W, y: { min: 0, max: WORLD_H }, speedX: { min: -14, max: -4 }, lifespan: { min: 3000, max: 6000 }, scale: { min: 0.1, max: 0.35 }, alpha: { start: 1, end: 0 }, tint: [color, 0x9ad8ff], frequency: 50, blendMode: ADD }],
    pixels: ['p-square', { x: W, y: -10, speedY: { min: 30, max: 70 }, lifespan: 18000, scale: { min: 0.8, max: 1.6 }, alpha: 0.8, tint: [color, 0xff4fd8, 0x4cc9f0], frequency: 140 }],
  };
  const [tex, cfg] = configs[kind];
  const emitter = scene.add.particles(0, 0, tex, cfg).setDepth(6000);
  emitter.fastForward(8000, 50); // screen starts already full of particles
  return emitter;
}

// ------------------------------------------------------------------ props

/** Ellipse that must stay open for playing (no props scattered inside). */
export const PLAY_AREA = { x: WORLD_W / 2, y: (HORIZON + WORLD_H) / 2 + 40, rx: 480, ry: 480 * VIEW.squash * 0.85 };

export function scatterProps(scene: Phaser.Scene, theme: Theme, rnd: () => number): Obstacle[] {
  const obstacles: Obstacle[] = [];
  const placed: { x: number; y: number }[] = [];
  const totalWeight = theme.props.reduce((s, p) => s + p[2], 0);
  const pick = () => {
    let r = rnd() * totalWeight;
    for (const p of theme.props) if ((r -= p[2]) <= 0) return p;
    return theme.props[0];
  };

  let tries = 0;
  while (placed.length < theme.propCount && tries++ < 600) {
    const x = 70 + rnd() * (WORLD_W - 140);
    const y = HORIZON + 100 + rnd() * (WORLD_H - HORIZON - 120); // not too close to the back edge, so props don't cover the backdrop
    const nx = (x - PLAY_AREA.x) / PLAY_AREA.rx;
    const ny = (y - PLAY_AREA.y) / PLAY_AREA.ry;
    if (nx * nx + ny * ny < 1) continue;
    if (placed.some((p) => Math.hypot(p.x - x, (p.y - y) * 1.7) < 150)) continue;
    placed.push({ x, y });
    const [kind, color] = pick();
    const scale = 0.85 + rnd() * 0.35 + (y - HORIZON) / 4000; // slightly bigger closer to the viewer
    const ob = addProp(scene, kind, x, y, { color, scale });
    if (ob) obstacles.push(ob);
  }

  if (theme.centerpiece) {
    const [kind, color, scale] = theme.centerpiece;
    const ob = addProp(scene, kind, PLAY_AREA.x, PLAY_AREA.y - 20, { color, scale });
    if (ob) obstacles.push(ob);
  }
  if (theme.ring) {
    const [kind, color, count] = theme.ring;
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + Math.PI / count;
      const ob = addProp(scene, kind, PLAY_AREA.x + Math.cos(a) * 260, PLAY_AREA.y - 20 + Math.sin(a) * 260 * VIEW.squash, { color });
      if (ob) obstacles.push(ob);
    }
  }
  return obstacles;
}

/** Full environment for a world from its theme config. Returns solid obstacles. */
export function buildThemeEnvironment(scene: Phaser.Scene, theme: Theme, seed: string): Obstacle[] {
  const rnd = seededRandom(seed);
  drawSky(scene, theme.sky[0], theme.sky[1]);
  drawBackdrop(scene, theme.backdrop, rnd);
  drawFloor(scene, theme.floor[0], theme.floor[1], theme.gridColor, theme.gridAlpha);
  const obstacles = scatterProps(scene, theme, rnd);
  addParticles(scene, theme.particles.kind, theme.particles.color);
  // Vignette for depth
  const v = scene.add.graphics().setDepth(7000);
  v.fillGradientStyle(0x000000, 0x000000, 0x000000, 0x000000, 0, 0, 0.45, 0.45);
  v.fillRect(0, WORLD_H - 160, WORLD_W, 160);
  return obstacles;
}

void shade;
