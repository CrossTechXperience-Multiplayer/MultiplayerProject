import { describe, expect, it } from 'vitest';
import { GYRO_FIRST, GyroFirstAim, type GyroFirstOptions } from './gyro.ts';

/**
 * Simulated phone: smooth hand rotation, gyro samples every 10 ms (optionally with a bias = drift),
 * camera frames every 33 ms that show the true aim `camLag` ms ago (+ noise).
 */
const W = [1.6, -0.2, 0.1, -2.4];
const toAim = (R: { x: number; y: number }) => ({ x: 0.5 + W[0]! * R.x + W[1]! * R.y, y: 0.5 + W[2]! * R.x + W[3]! * R.y });
const rotAt = (t: number) => ({ x: 0.08 * Math.sin(t / 700), y: 0.06 * Math.sin(t / 530 + 1) });

function run(o: { camLag: number; opts?: Partial<GyroFirstOptions>; ms: number; bias?: number; noise?: number; cameraUntil?: number; jumpAt?: number }) {
  const f = new GyroFirstAim({ ...GYRO_FIRST, latencyMs: 70, maxMs: 1000, ...o.opts });
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * (o.noise ?? 0.002);
  let prev = rotAt(0);
  const errs: number[] = [], camErrs: number[] = [];
  let last: ReturnType<GyroFirstAim['aim']> = null;
  for (let t = 10; t <= o.ms; t += 10) {
    const r = rotAt(t);
    f.gyro(t, { x: r.x - prev.x + (o.bias ?? 0) * 0.01, y: r.y - prev.y }); // bias in rad/s
    prev = r;
    if (t % 30 === 0 && t <= (o.cameraUntil ?? Infinity)) {
      const seen = toAim(rotAt(t - o.camLag));
      const shift = o.jumpAt !== undefined && t >= o.jumpAt ? 0.3 : 0;
      f.camera(t, { x: seen.x + shift + rnd(), y: seen.y + rnd(), conf: 1, markerIds: [0, 1, 2, 3] }, true);
      if (t > 3000) camErrs.push(Math.hypot(seen.x - toAim(r).x, seen.y - toAim(r).y));
    }
    last = f.aim(t);
    if (t > 3000 && last) errs.push(Math.hypot(last.x - toAim(r).x, last.y - toAim(r).y));
  }
  const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length;
  return { f, err: mean(errs), camErr: mean(camErrs), last, n: errs.length };
}

describe('GyroFirstAim', () => {
  it('follows the hand much closer than the delayed camera', () => {
    const r = run({ camLag: 70, ms: 8000 });
    expect(r.n).toBeGreaterThan(400);
    expect(r.err).toBeLessThan(r.camErr / 3);
  });

  it('learns the camera delay while playing', () => {
    const r = run({ camLag: 110, opts: { latencyMs: 30 }, ms: 20000 });
    expect(Math.abs(r.f.latencyMs - 110)).toBeLessThan(25);
  });

  it('keeps gyro drift in check with the camera', () => {
    const r = run({ camLag: 70, ms: 8000, bias: 0.05 });
    expect(r.err).toBeLessThan(0.02);
  });

  it('snaps to the camera on a large error', () => {
    const r = run({ camLag: 70, ms: 5000, jumpAt: 4500 });
    expect(Math.abs(r.last!.x - (toAim(rotAt(5000)).x + 0.3))).toBeLessThan(0.03);
  });

  it('continues from the gyro without markers, then stops after maxMs', () => {
    const r = run({ camLag: 70, ms: 4600, cameraUntil: 4000 });
    expect(r.last?.source).toBe('gyro');
    const late = run({ camLag: 70, ms: 5200, cameraUntil: 4000 });
    expect(late.last).toBeNull();
  });

  it('is plain camera aim without gyro', () => {
    const f = new GyroFirstAim({ ...GYRO_FIRST, latencyMs: 70, maxMs: 1000 });
    f.camera(100, { x: 0.3, y: 0.4, conf: 1, markerIds: [0] }, false);
    expect(f.aim(120)).toMatchObject({ x: 0.3, y: 0.4, source: 'camera' });
    expect(f.aim(300)).toBeNull();
  });
});
