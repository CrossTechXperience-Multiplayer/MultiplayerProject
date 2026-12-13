import Phaser from 'phaser';

/**
 * Balloon sprites (public/sprites/balloons/, cut from the sheets the team supplied):
 *  - shape_0..3: plain white balloons in 4 shapes, tinted to the balloon's colour (white parts take the colour,
 *    the black outline and the shading stay);
 *  - gold_0..5: the gold (+3) balloon: idle, squish, crack, burst, pieces, string;
 *  - white_0..5: the same pop sequence in white, tinted for normal balloons.
 * Every frame's anchor is the centre of the balloon's round body; `r` = body radius in image px, so a sprite
 * is scaled to make its body as big as the server's hitbox circle. The string is decoration only.
 */
const DIR = 'sprites/balloons';
/** Pop frames: one canvas size and anchor for all 6. */
const POP = { w: 340, h: 480, ax: 170, ay: 150, r: 111, frames: 6 };
const SHAPES = [
  { w: 304, h: 498, ax: 152, ay: 152, r: 148 },
  { w: 252, h: 514, ax: 126, ay: 126, r: 122 },
  { w: 305, h: 499, ax: 152.5, ay: 152.5, r: 148.5 },
  { w: 317, h: 469, ax: 158.5, ay: 158.5, r: 154.5 },
];
/** ms per pop frame (squish, crack, burst, pieces); the last frame (string) then falls and fades. */
const POP_FRAME_MS = 65;

const key = (set: 'gold' | 'white' | 'shape', i: number) => `balloon-${set}-${i}`;
const hex = (c: string) => parseInt(c.slice(1), 16);

/** Call from the scene's preload(). */
export function preloadBalloons(scene: Phaser.Scene): void {
  for (let i = 0; i < POP.frames; i++) {
    scene.load.image(key('gold', i), `${DIR}/gold_${i}.webp`);
    scene.load.image(key('white', i), `${DIR}/white_${i}.webp`);
  }
  SHAPES.forEach((_, i) => scene.load.image(key('shape', i), `${DIR}/shape_${i}.webp`));
}

/** A floating balloon: body centre at (x, y), body radius r (world px). Bobs and sways gently. */
export function makeBalloon(scene: Phaser.Scene, id: number, x: number, y: number, r: number, gold: boolean, color: string): Phaser.GameObjects.Container {
  const inner = scene.add.container(0, 0);
  if (gold) {
    inner.add(scene.add.image(0, 0, key('gold', 0)).setOrigin(POP.ax / POP.w, POP.ay / POP.h).setScale(r / POP.r));
  } else {
    const s = SHAPES[id % SHAPES.length]!;
    inner.add(scene.add.image(0, 0, key('shape', id % SHAPES.length)).setOrigin(s.ax / s.w, s.ay / s.h).setScale(r / s.r).setTint(hex(color)));
    // tinting flattens the white highlight: add a small glossy shine back
    inner.add(scene.add.ellipse(-r * 0.38, -r * 0.42, r * 0.42, r * 0.26, 0xffffff, 0.55).setAngle(-35));
  }
  const root = scene.add.container(x, y, [inner]);
  // gentle bob + sway, out of phase per balloon
  inner.setScale(0);
  scene.tweens.add({ targets: inner, scale: 1, duration: 300, ease: 'Back.Out' });
  scene.tweens.add({ targets: inner, y: -5, duration: 1300 + (id % 5) * 90, yoyo: true, repeat: -1, ease: 'Sine.InOut', delay: (id % 7) * 110 });
  scene.tweens.add({ targets: inner, angle: { from: -4, to: 4 }, duration: 1900 + (id % 3) * 200, yoyo: true, repeat: -1, ease: 'Sine.InOut' });
  return root;
}

/** Remove a balloon made by makeBalloon (stops its endless bob tweens first). */
export function destroyBalloon(scene: Phaser.Scene, root: Phaser.GameObjects.Container): void {
  scene.tweens.killTweensOf(root.list);
  root.destroy();
}

/** Pop animation at the body centre (x, y): squish, crack, burst, pieces, then the string falls and fades. */
export function playPop(scene: Phaser.Scene, x: number, y: number, r: number, gold: boolean, color: string, depth: number): void {
  const set = gold ? 'gold' : 'white';
  const img = scene.add.image(x, y, key(set, 1)).setOrigin(POP.ax / POP.w, POP.ay / POP.h).setScale(r / POP.r).setDepth(depth);
  if (!gold) img.setTint(hex(color));
  // frame from elapsed time (a counter tween), so it takes the same time on a slow screen instead of one frame per redraw
  let shown = 1;
  scene.tweens.addCounter({
    from: 1,
    to: POP.frames - 1,
    duration: (POP.frames - 2) * POP_FRAME_MS,
    onUpdate: (tw) => {
      const f = Math.min(POP.frames - 1, Math.floor(tw.getValue() ?? 1));
      if (f === shown) return;
      shown = f;
      img.setTexture(key(set, f)).setScale((r / POP.r) * (f === 3 ? 1.1 : 1)); // the burst is a touch bigger
    },
    onComplete: () => {
      img.setTexture(key(set, POP.frames - 1)).setScale(r / POP.r);
      scene.tweens.add({ targets: img, y: y + r * 1.4, alpha: 0, duration: 450, ease: 'Quad.In', onComplete: () => img.destroy() });
    },
  });
}
