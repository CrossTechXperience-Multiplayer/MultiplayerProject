import { describe, expect, it } from 'vitest';
import { toScreenAxes } from './motion.ts';
import { heldSideways } from './orientation.ts';

describe('heldSideways', () => {
  it('portrait / landscape from gravity', () => {
    expect(heldSideways(0.5, 9.7, false)).toBe(false);
    expect(heldSideways(9.7, 0.5, false)).toBe(true);
    expect(heldSideways(-9.7, 0.5, false)).toBe(true);
  });
  it('keeps the previous state when flat or without data', () => {
    expect(heldSideways(0.5, 0.3, true)).toBe(true);
    expect(heldSideways(null, 9.8, true)).toBe(true);
  });
  it('has hysteresis around 45°', () => {
    expect(heldSideways(7, 6.5, false)).toBe(false);
    expect(heldSideways(6.5, 7, true)).toBe(true);
  });
});

describe('toScreenAxes', () => {
  const close = (a: { x: number; y: number }, b: { x: number; y: number }) => {
    expect(a.x).toBeCloseTo(b.x); expect(a.y).toBeCloseTo(b.y);
  };
  it('is identity in portrait', () => close(toScreenAxes({ x: 1, y: 2 }, 0), { x: 1, y: 2 }));
  it('swaps axes when turned counter-clockwise (90°)', () => close(toScreenAxes({ x: 1, y: 2 }, 90), { x: -2, y: 1 }));
  it('turned clockwise (270°) is the opposite', () => close(toScreenAxes({ x: 1, y: 2 }, 270), { x: 2, y: -1 }));
});
