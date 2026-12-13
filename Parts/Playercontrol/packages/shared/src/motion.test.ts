import { describe, expect, it } from 'vitest';
import { MARKERS, MARKER_QUIET } from '../../../config/markers.ts';
import { CHARACTER_BOX, MARKER_KEEPOUT, MOTION, PlayerMotion, VIEW, WALK_BOUNDS, WORLD_H, WORLD_W, separation } from './motion.ts';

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
    expect(c.target).toEqual({ x: WALK_BOUNDS.minX, y: WALK_BOUNDS.minY }); // aim clamped into bounds
    expect(Math.hypot(c.pos.x - c.target.x, c.pos.y - c.target.y)).toBeLessThan(MOTION.arriveRadius);
  });

  describe('marker keep-out', () => {
    const inAny = (p: { x: number; y: number }) =>
      MARKER_KEEPOUT.some((r) => p.x > r.minX && p.x < r.maxX && p.y > r.minY && p.y < r.maxY);
    // Character's on-screen box (ring + sprite + name) overlaps a marker incl. quiet zone?
    const hidden = (p: { x: number; y: number }) => MARKERS.some((m) => {
      const q = MARKER_QUIET * WORLD_H;
      const x0 = m.corners[0].x * WORLD_W - q, x1 = m.corners[1].x * WORLD_W + q;
      const y0 = m.corners[0].y * WORLD_H - q, y1 = m.corners[2].y * WORLD_H + q;
      return p.x + CHARACTER_BOX.halfW > x0 && p.x - CHARACTER_BOX.halfW < x1
        && p.y + CHARACTER_BOX.below > y0 && p.y - CHARACTER_BOX.above < y1;
    });
    const walker = (x: number, y: number) => Object.assign(new PlayerMotion(x, y), { keepout: MARKER_KEEPOUT });

    it('moves a target aimed at a marker out of its keep-out area', () => {
      for (const m of MARKERS) {
        const c = { x: ((m.corners[0].x + m.corners[2].x) / 2) * WORLD_W, y: ((m.corners[0].y + m.corners[2].y) / 2) * WORLD_H };
        const w = walker(WORLD_W / 2, WORLD_H / 2);
        w.setTarget(c.x, c.y);
        expect(inAny(w.target)).toBe(false);
        run(w, 6);
        expect(hidden(w.pos)).toBe(false);
      }
    });

    it('never lets a character be hidden while walking at or along the markers', () => {
      const w = walker(WORLD_W / 2, WORLD_H / 2);
      const targets = [[0, 0], [WORLD_W, 0], [WORLD_W, WORLD_H], [0, WORLD_H], [0, WORLD_H / 2], [WORLD_W / 2, 0]];
      for (const [x, y] of targets) {
        w.setTarget(x!, y!);
        for (let t = 0; t < 4; t += 1 / 60) {
          w.update(1 / 60, { x: 0, y: 0 }, WALK_BOUNDS);
          expect(hidden(w.pos)).toBe(false);
        }
      }
    });

    it('stops at the keep-out edge when aiming into it', () => {
      const r = MARKER_KEEPOUT[0]!;
      const w = walker(r.maxX + 200, r.maxY - 100); // right of the top-left zone, aiming just inside its right edge
      w.setTarget(r.maxX - 20, r.maxY - 100); // nearest way out is the right edge
      expect(w.target.x).toBe(r.maxX);
      run(w, 3);
      expect(w.pos.x).toBeGreaterThanOrEqual(r.maxX);
      expect(w.pos.x - r.maxX).toBeLessThan(MOTION.arriveRadius);
    });

    it('slides along a keep-out edge when walking diagonally past it', () => {
      const r = MARKER_KEEPOUT[0]!;
      const w = walker(r.maxX + 10, r.maxY + 150); // below-right of the zone, aiming up-left through it
      w.keepout = [r];
      w.target = { x: r.minX + 60, y: WALK_BOUNDS.minY }; // set directly: inside the zone
      run(w, 3);
      expect(w.pos.y).toBeCloseTo(r.maxY, 3); // held at the bottom edge…
      expect(w.pos.x).toBeLessThan(r.maxX - 100); // …but kept moving left along it
    });
  });

  describe('round obstacles (bushes)', () => {
    const bush = { x: 900, y: 600, r: 70 };
    const insideBush = (p: { x: number; y: number }) => Math.hypot(p.x - bush.x, (p.y - bush.y) / VIEW.squash) < bush.r - 0.01;

    it('walks around a bush instead of through it, and still gets past', () => {
      const m = Object.assign(new PlayerMotion(600, 605), { obstacles: [bush] });
      m.setTarget(1200, 600);
      for (let t = 0; t < 5; t += 1 / 60) {
        m.update(1 / 60, { x: 0, y: 0 }, WALK_BOUNDS);
        expect(insideBush(m.pos)).toBe(false);
      }
      expect(m.pos.x).toBeGreaterThan(1150); // slid round it to the other side
    });

    it('gets round a bush when the target is straight behind it (head-on)', () => {
      const m = Object.assign(new PlayerMotion(600, bush.y), { obstacles: [bush] });
      m.setTarget(1200, bush.y);
      run(m, 5);
      expect(Math.hypot(m.pos.x - 1200, m.pos.y - bush.y)).toBeLessThan(MOTION.arriveRadius + 1);
    });

    it('moves a target aimed into a bush to its edge', () => {
      const m = Object.assign(new PlayerMotion(600, 600), { obstacles: [bush] });
      m.setTarget(bush.x + 10, bush.y);
      expect(insideBush(m.target)).toBe(false);
      run(m, 4);
      expect(insideBush(m.pos)).toBe(false);
      expect(Math.hypot(m.pos.x - m.target.x, m.pos.y - m.target.y)).toBeLessThan(MOTION.arriveRadius + 1);
    });
  });
});
