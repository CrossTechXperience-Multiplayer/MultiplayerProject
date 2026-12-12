import { describe, expect, it } from 'vitest';
import { MAP_ASPECT } from '../../../config/markers.ts';
import { computeAim } from './aim.ts';
import { RoiDetector, roiFromScreen, scanRegions } from './roi.ts';
import { grabFrom, render } from './testFrames.ts';

describe('roi helpers', () => {
  it('grows the screen box by the margin, keeps a minimum size, clamps to the frame', () => {
    expect(roiFromScreen({ x: 900, y: 500, w: 200, h: 100 }, 1920, 1080, 0.25, 320, 180))
      .toEqual({ x: 840, y: 460, w: 320, h: 180 });
    expect(roiFromScreen({ x: -100, y: 0, w: 1000, h: 500 }, 1920, 1080, 0.1, 640, 360).x).toBe(0);
  });

  it('scans the full frame, then centre crops', () => {
    expect(scanRegions(1920, 1080, 640).map((r) => r.w)).toEqual([1920, 1280, 640, 320]);
    expect(scanRegions(640, 360, 640).map((r) => r.w)).toEqual([640, 320]);
  });
});

describe('detection zoom on a far-away screen (1080p frame, screen 9% wide; limit at MARKER_SIZE 0.18 is about 7%)', () => {
  const W = 1920, H = 1080;
  const { img, truth } = render(W, H, [{ x: 887, y: 500 }, { x: 1059, y: 496 }, { x: 1058, y: 595 }, { x: 888, y: 594 }], 2);
  const grab = grabFrom(img);

  it('full frame at 640 px misses markers (the current problem)', () => {
    const d = new RoiDetector(640, 0.25);
    d.enabled = false;
    const r = d.detect(grab, W, H);
    expect(computeAim(r.markers, W, H)?.conf ?? 0).toBeLessThan(1);
  });

  it('finds all 4 via the centre scan, then tracks with a region around the screen', () => {
    const d = new RoiDetector(640, 0.25);
    let conf = 0, frames = 0;
    while (conf < 1 && frames < 6) {
      const r = d.detect(grab, W, H);
      const aim = computeAim(r.markers, W, H);
      d.update(aim?.homography ?? null, W, H);
      conf = aim?.conf ?? 0;
      frames++;
    }
    expect(conf).toBe(1);
    const r = d.detect(grab, W, H);
    expect(r.mode).toBe('roi');
    expect(r.region.w).toBeLessThan(W / 2);
    const aim = computeAim(r.markers, W, H)!;
    expect(aim.conf).toBe(1);
    expect(Math.hypot((aim.x - truth.x) * MAP_ASPECT, aim.y - truth.y)).toBeLessThan(0.02);
  });

  it('falls back to scanning when lost', () => {
    const d = new RoiDetector(640, 0.25);
    d.update(null, W, H);
    expect(d.detect(grab, W, H).mode).toBe('scan');
  });
});
