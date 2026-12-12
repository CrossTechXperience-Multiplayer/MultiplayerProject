import { describe, expect, it } from 'vitest';
import { MAP_ASPECT, type Point } from '../../../config/markers.ts';
import { computeAim } from './aim.ts';
import { createDetector, dedupeMarkers } from './aruco.ts';
import { render } from './testFrames.ts';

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

  // Blur tolerance scales with marker size (about 1 cell): MARKER_SIZE 0.18 -> 8 px all 4, 12 px 3 of 4 (docs/REPORT.md).
  it.each([0, 4, 8])('detects all 4 markers with %ipx motion blur', (px) => {
    const { img } = render(640, 360, cases[0]![3], px);
    expect(computeAim(detect(img), 640, 360)?.conf).toBe(1);
  });

  it('still aims with 12px motion blur (at least 3 markers)', () => {
    const { img } = render(640, 360, cases[0]![3], 12);
    expect(computeAim(detect(img), 640, 360)?.conf).toBeGreaterThanOrEqual(0.75);
  });

  it('still finds small, far markers (slight blur, as from a real lens)', () => {
    const far = [{ x: 220, y: 130 }, { x: 420, y: 125 }, { x: 415, y: 235 }, { x: 225, y: 230 }];
    const { img } = render(640, 360, far, 4);
    expect(computeAim(detect(img), 640, 360)?.conf).toBe(1);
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
