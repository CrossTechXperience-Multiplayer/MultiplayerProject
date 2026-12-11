import { describe, expect, it } from 'vitest';
import { AimFusion, GYRO_CONF, GyroAimModel } from './gyro.ts';

const W = [1.6, -0.2, 0.1, -2.4]; // "true" map units per radian
const truth = (r: { x: number; y: number }) => ({ x: W[0]! * r.x + W[1]! * r.y, y: W[2]! * r.x + W[3]! * r.y });
let seed = 3;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5;

describe('GyroAimModel', () => {
  it('learns the rotation -> aim mapping from noisy samples', () => {
    const m = new GyroAimModel();
    for (let i = 0; i < 60; i++) {
      const r = { x: rnd() * 0.05, y: rnd() * 0.05 };
      const t = truth(r);
      m.update(r, { x: t.x + rnd() * 0.002, y: t.y + rnd() * 0.002 });
    }
    const p = m.predict({ x: 0.1, y: -0.05 }), t = truth({ x: 0.1, y: -0.05 });
    expect(Math.hypot(p.x - t.x, p.y - t.y)).toBeLessThan(0.01);
  });

  it('ignores tiny rotations and is not ready without data', () => {
    const m = new GyroAimModel();
    expect(m.update({ x: 0.0001, y: 0 }, { x: 0.5, y: 0 })).toBe(false);
    expect(m.ready).toBe(false);
  });
});

describe('AimFusion', () => {
  const aim = (x: number, y: number) => ({ x, y, conf: 1, markerIds: [0, 1, 2, 3] });

  /** Move the phone at a steady turn rate, camera visible: the model learns. Returns last aim + time. */
  function train(f: AimFusion) {
    let x = 0.5, y = 0.5, t = 0;
    for (let i = 0; i < 40; i++) {
      const r = { x: Math.sin(i / 3) * 0.02, y: Math.cos(i / 4) * 0.02 };
      const d = truth(r); x += d.x; y += d.y; t += 33;
      f.step(t, aim(x, y), r);
    }
    return { x, y, t };
  }

  it('passes camera aim through', () => {
    const f = new AimFusion(1000);
    expect(f.step(0, aim(0.3, 0.4), { x: 0, y: 0 })).toMatchObject({ x: 0.3, y: 0.4, source: 'camera' });
  });

  it('continues from the gyro when markers are lost, then stops after maxMs', () => {
    const f = new AimFusion(1000);
    const s = train(f);
    const r = { x: 0.03, y: -0.02 };
    const out = f.step(s.t + 33, null, r)!;
    const exp = truth(r);
    expect(out.source).toBe('gyro');
    expect(out.conf).toBe(GYRO_CONF);
    expect(Math.hypot(out.x - (s.x + exp.x), out.y - (s.y + exp.y))).toBeLessThan(0.005);
    expect(f.step(s.t + 1100, null, { x: 0, y: 0 })).toBeNull();
  });

  it('does not bridge before the model has learned, or without gyro data', () => {
    const f = new AimFusion(1000);
    f.step(0, aim(0.5, 0.5), { x: 0, y: 0 });
    expect(f.step(33, null, { x: 0.05, y: 0 })).toBeNull();
    const g = new AimFusion(1000);
    const s = train(g);
    expect(g.step(s.t + 33, null, null)).toBeNull();
  });
});
