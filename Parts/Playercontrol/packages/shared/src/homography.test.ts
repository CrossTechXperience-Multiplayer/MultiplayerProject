import { describe, expect, it } from 'vitest';
import { apply, computeHomography, invert } from './homography.ts';

const H0 = [1.2, 0.1, 30, -0.05, 0.9, 12, 0.0004, -0.0003, 1];
const grid = [[0, 0], [100, 0], [100, 80], [0, 80], [50, 40], [20, 60], [80, 10], [30, 30]].map(([x, y]) => ({ x: x!, y: y! }));

describe('computeHomography', () => {
  it('recovers an exact homography from 4 pairs', () => {
    const src = grid.slice(0, 4), dst = src.map((p) => apply(H0, p));
    const H = computeHomography(src, dst)!;
    for (const p of grid) {
      const a = apply(H, p), b = apply(H0, p);
      expect(a.x).toBeCloseTo(b.x, 6);
      expect(a.y).toBeCloseTo(b.y, 6);
    }
  });

  it('least squares with noisy pairs stays close to the truth', () => {
    let seed = 1;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5);
    const dst = grid.map((p) => { const q = apply(H0, p); return { x: q.x + rnd(), y: q.y + rnd() }; });
    const H = computeHomography(grid, dst)!;
    const a = apply(H, { x: 50, y: 40 }), b = apply(H0, { x: 50, y: 40 });
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(0.5);
  });

  it('returns null for too few or collinear points', () => {
    expect(computeHomography(grid.slice(0, 3), grid.slice(0, 3))).toBeNull();
    const line = [0, 1, 2, 3].map((i) => ({ x: i, y: i }));
    expect(computeHomography(line, line)).toBeNull();
  });
});

describe('invert', () => {
  it('inverts a homography', () => {
    const p = { x: 12, y: 34 };
    const q = apply(invert(H0)!, apply(H0, p));
    expect(q.x).toBeCloseTo(p.x, 9);
    expect(q.y).toBeCloseTo(p.y, 9);
  });
});
