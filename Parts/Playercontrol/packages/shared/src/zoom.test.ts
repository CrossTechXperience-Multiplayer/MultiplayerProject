import { describe, expect, it } from 'vitest';
import { AutoZoom, DEFAULT_AUTO_ZOOM } from './zoom.ts';

const mk = () => new AutoZoom({ ...DEFAULT_AUTO_ZOOM, target: 0.4, min: 1, max: 5 });

describe('AutoZoom', () => {
  it('zooms in when the screen is small, limited per step', () => {
    expect(mk().next(0, 1, 0.1)).toBeCloseTo(1.3, 6);
  });

  it('zooms out when the screen is too big, never below min', () => {
    expect(mk().next(0, 2, 1.0)).toBeCloseTo(2 / 1.3, 6);
    expect(mk().next(0, 2, 0.55)).toBeCloseTo(2 / 1.3, 6); // above high (0.5): zoom out, max one step
    expect(mk().next(0, 1, 1.0)).toBeNull();
  });

  it('holds inside the dead band and respects the interval', () => {
    const z = mk();
    expect(z.next(0, 2, 0.4)).toBeNull();
    expect(z.next(0, 2, 0.2)).not.toBeNull();
    expect(z.next(100, 2.6, 0.2)).toBeNull(); // too soon
    expect(z.next(500, 2.6, 0.2)).not.toBeNull();
  });

  it('zooms out gradually after the screen is lost for a while', () => {
    const z = mk();
    expect(z.next(0, 4, null)).toBeNull();
    expect(z.next(1000, 4, null)).toBeNull();
    expect(z.next(1600, 4, null)).toBeCloseTo(4 / 1.3, 6);
  });

  it('never zooms in when only some markers are seen (unreliable screen size)', () => {
    const z = mk();
    expect(z.next(0, 2, 0.1, 1)).toBeNull();
    expect(z.next(500, 2, 0.1, 3)).toBeNull();
  });

  it('zooms out step by step when markers stay missing (aiming at a corner)', () => {
    const z = mk();
    expect(z.next(0, 3, 0.4, 1)).toBeNull();
    expect(z.next(600, 3, 0.4, 1)).toBeNull();
    expect(z.next(800, 3, 0.4, 1)).toBeCloseTo(3 / 1.3, 6);
    expect(z.next(1300, 3 / 1.3, 0.3, 4)).toBeNull(); // all 4 back, inside the band: hold
  });

  it('a missing-marker streak restarts when all 4 are seen again', () => {
    const z = mk();
    z.next(0, 3, 0.4, 2);
    z.next(500, 3, 0.4, 4);
    expect(z.next(1000, 3, 0.4, 2)).toBeNull();
  });

  it('clamps to max', () => {
    expect(mk().next(0, 4.9, 0.1)).toBe(5);
  });
});
