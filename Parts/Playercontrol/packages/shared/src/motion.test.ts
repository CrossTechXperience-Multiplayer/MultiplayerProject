import { describe, expect, it } from 'vitest';
import { MOTION, PlayerMotion, WALK_BOUNDS, separation } from './motion.ts';

const run = (m: PlayerMotion, seconds: number, all: PlayerMotion[] = [m]) => {
  for (let t = 0; t < seconds; t += 1 / 60) for (const x of all) x.update(1 / 60, separation(x, all), WALK_BOUNDS);
};

describe('PlayerMotion', () => {
  it('walks to the target, never faster than maxSpeed, and stops there', () => {
    const m = new PlayerMotion(500, 500);
    m.setTarget(1300, 700);
    let max = 0;
    for (let t = 0; t < 5; t += 1 / 60) { m.update(1 / 60, { x: 0, y: 0 }, WALK_BOUNDS); max = Math.max(max, m.speed); }
    expect(max).toBeLessThanOrEqual(MOTION.maxSpeed + 1e-6);
    expect(Math.hypot(m.pos.x - 1300, m.pos.y - 700)).toBeLessThan(MOTION.arriveRadius + 1);
    expect(m.speed).toBeLessThan(1);
  });

  it('ignores small target changes near the stop point (no twitching)', () => {
    const m = new PlayerMotion(500, 500);
    m.setTarget(500 + MOTION.restartRadius - 2, 500);
    run(m, 1);
    expect(m.pos.x).toBe(500);
  });

  it('halt() stops the character where it is', () => {
    const m = new PlayerMotion(500, 500);
    m.setTarget(1500, 500);
    run(m, 0.5);
    m.halt();
    const x = m.pos.x;
    run(m, 2);
    expect(m.pos.x - x).toBeLessThan(80); // only the brake distance
    expect(m.speed).toBeLessThan(1);
  });

  it('stays inside the bounds and pushes overlapping characters apart', () => {
    const a = new PlayerMotion(800, 600), b = new PlayerMotion(800, 600);
    run(a, 2, [a, b]);
    expect(Math.hypot(a.pos.x - b.pos.x, a.pos.y - b.pos.y)).toBeGreaterThan(MOTION.separationRadius * 0.5);
    const c = new PlayerMotion(100, 300);
    c.setTarget(-500, -500);
    run(c, 3);
    expect(c.pos).toEqual({ x: WALK_BOUNDS.minX, y: WALK_BOUNDS.minY });
  });
});
