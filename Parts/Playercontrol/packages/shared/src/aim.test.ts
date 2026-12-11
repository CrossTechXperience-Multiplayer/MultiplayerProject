import { describe, expect, it } from 'vitest';
import { MAP_ASPECT, MARKERS, MARKER_QUIET, MARKER_SIZE, type Point } from '../../../config/markers.ts';
import { computeAim } from './aim.ts';
import { createDetector, dedupeMarkers, markerBits } from './aruco.ts';
import { apply, computeHomography, invert } from './homography.ts';

/** Grey value of the display at map point m (what the display draws). */
function displayAt(m: Point): number {
  if (m.x < 0 || m.x > 1 || m.y < 0 || m.y > 1) return 20;
  const hx = m.x * MAP_ASPECT; // height units
  for (const mk of MARKERS) {
    const left = mk.corners[0].x * MAP_ASPECT, top = mk.corners[0].y;
    const u = (hx - left) / MARKER_SIZE, v = (m.y - top) / MARKER_SIZE;
    const q = MARKER_QUIET / MARKER_SIZE;
    if (u < -q || v < -q || u >= 1 + q || v >= 1 + q) continue;
    if (u < 0 || v < 0 || u >= 1 || v >= 1) return 255;
    const bits = markerBits(mk.id), n = bits.length;
    return bits[Math.floor(v * n)]![Math.floor(u * n)] ? 255 : 0;
  }
  return 60;
}

/** Render a synthetic camera frame where map corners land on the given image points. */
function render(w: number, h: number, mapCornersInImage: Point[]) {
  const unit = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }];
  const G = computeHomography(unit, mapCornersInImage)!; // map -> image
  const Gi = invert(G)!;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const g = displayAt(apply(Gi, { x: x + 0.5, y: y + 0.5 }));
      const i = (y * w + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = g; data[i + 3] = 255;
    }
  return { img: { width: w, height: h, data }, truth: apply(Gi, { x: w / 2, y: h / 2 }) };
}

const detect = createDetector();
const cases: [string, number, number, Point[], number][] = [
  ['all 4 markers, perspective', 640, 360, [{ x: 40, y: 30 }, { x: 610, y: 10 }, { x: 590, y: 350 }, { x: 60, y: 330 }], 1],
  ['zoomed in, 1 marker', 640, 360, [{ x: 0, y: 0 }, { x: 1280, y: 0 }, { x: 1280, y: 720 }, { x: 0, y: 720 }], 0.25],
  ['portrait phone, rotated 90°', 360, 640, [{ x: 340, y: 20 }, { x: 340, y: 620 }, { x: 20, y: 620 }, { x: 20, y: 20 }], 1],
];

describe('computeAim on synthetic frames (real detector)', () => {
  it.each(cases)('%s', (_name, w, h, corners, conf) => {
    const { img, truth } = render(w, h, corners);
    const aim = computeAim(detect(img), w, h)!;
    expect(aim).not.toBeNull();
    expect(aim.conf).toBe(conf);
    expect(Math.hypot((aim.x - truth.x) * MAP_ASPECT, aim.y - truth.y)).toBeLessThan(0.02);
  });

  it('returns null without known markers', () => {
    expect(computeAim([], 640, 360)).toBeNull();
    expect(computeAim([{ id: 99, corners: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }] }], 640, 360)).toBeNull();
  });
});

describe('dedupeMarkers', () => {
  const sq = (s: number) => [{ x: 0, y: 0 }, { x: s, y: 0 }, { x: s, y: s }, { x: 0, y: s }];
  it('keeps the fewest wrong bits, then the largest', () => {
    const out = dedupeMarkers([
      { id: 3, corners: sq(10), hamming: 1 }, { id: 3, corners: sq(5), hamming: 0 },
      { id: 1, corners: sq(5), hamming: 0 }, { id: 1, corners: sq(9), hamming: 0 },
    ]);
    expect(out.find((m) => m.id === 3)!.corners[1]!.x).toBe(5);
    expect(out.find((m) => m.id === 1)!.corners[1]!.x).toBe(9);
    expect(out).toHaveLength(2);
  });
});
