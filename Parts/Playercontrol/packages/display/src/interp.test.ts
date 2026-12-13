import { describe, expect, it } from 'vitest';
import { Interpolator } from './interp.ts';

const match = { phase: 'lobby' as const, timeLeft: null, world: null, portals: [], balloons: [], props: [], runes: [], coins: [], scores: [], totals: [], crowned: [] };
const st = (t: number, x: number) => ({ t, match, players: [{ id: 'a', name: 'A', color: '#fff', skin: 'heroes', stunned: false, x, y: 0, vx: 0, vy: 0, conf: 1, leave: 0, ax: null, ay: null }] });

describe('Interpolator', () => {
  it('lerps between snapshots, delayed by delayMs', () => {
    const it = new Interpolator(50);
    it.push(st(1000, 0), 1010);
    it.push(st(1100, 1), 1110);
    // offset = 10, render time = 1110 - 10 - 50 = 1050 -> halfway
    expect(it.sample(1110)[0]!.x).toBeCloseTo(0.5, 5);
  });

  it('holds the newest snapshot instead of extrapolating', () => {
    const it = new Interpolator(0);
    it.push(st(1000, 0), 1000);
    it.push(st(1100, 1), 1100);
    expect(it.sample(5000)[0]!.x).toBe(1);
  });
});
