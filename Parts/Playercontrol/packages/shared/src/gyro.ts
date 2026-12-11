import type { AimResult } from './aim.ts';

export type Vec2 = { x: number; y: number };

/**
 * Learns, online, how the aim point moves when the phone rotates:
 * aim delta (map units) ≈ W · rotation delta (radians, device x/y axes).
 * Recursive least squares with forgetting, so it adapts to distance, phone orientation and camera FOV
 * without calibration. Only learns from real motion (|rotation| >= minRad) to avoid covariance wind-up.
 */
export class GyroAimModel {
  private w = [0, 0, 0, 0]; // [wxx, wxy, wyx, wyy]
  private P = [1e6, 0, 0, 1e6]; // shared 2x2 covariance; large = weak prior (inputs are small, rad per frame)
  samples = 0;

  constructor(private lambda = 0.97, private minRad = 0.003, private minSamples = 8) {}

  get ready(): boolean { return this.samples >= this.minSamples; }

  /** Feed one observation. Returns false if the rotation was too small to learn from. */
  update(rot: Vec2, aimDelta: Vec2): boolean {
    if (Math.hypot(rot.x, rot.y) < this.minRad) return false;
    const [p00, p01, p10, p11] = this.P as [number, number, number, number];
    const Pu = [p00 * rot.x + p01 * rot.y, p10 * rot.x + p11 * rot.y] as const;
    const den = this.lambda + rot.x * Pu[0] + rot.y * Pu[1];
    const k = [Pu[0] / den, Pu[1] / den] as const;
    const pred = this.predict(rot);
    const ex = aimDelta.x - pred.x, ey = aimDelta.y - pred.y;
    this.w = [this.w[0]! + k[0] * ex, this.w[1]! + k[1] * ex, this.w[2]! + k[0] * ey, this.w[3]! + k[1] * ey];
    // P = (P - k uᵀP) / λ ; uᵀP = Puᵀ because P is symmetric
    this.P = [(p00 - k[0] * Pu[0]) / this.lambda, (p01 - k[0] * Pu[1]) / this.lambda,
      (p10 - k[1] * Pu[0]) / this.lambda, (p11 - k[1] * Pu[1]) / this.lambda];
    this.samples++;
    return true;
  }

  predict(rot: Vec2): Vec2 {
    return { x: this.w[0]! * rot.x + this.w[1]! * rot.y, y: this.w[2]! * rot.x + this.w[3]! * rot.y };
  }

  /** Learned matrix, for the debug panel. */
  get gains(): readonly number[] { return this.w; }
}

/** conf sent while aiming from the gyroscope only (below 1 marker = 0.25). */
export const GYRO_CONF = 0.1;

export type FusedAim = AimResult & { source: 'camera' | 'gyro' };

/**
 * Combines camera aim with the gyroscope. Camera frames are the truth and teach the model;
 * when markers are lost, the aim continues from the last camera aim + predicted motion, for at most maxMs.
 */
export class AimFusion {
  private anchor: AimResult | null = null;
  private anchorAt = -Infinity;
  private rot: Vec2 = { x: 0, y: 0 };
  private gyroComplete = true; // every frame since the anchor had gyro data

  constructor(public maxMs: number, readonly model = new GyroAimModel()) {}

  /** Call once per frame with the camera aim (or null) and the rotation since the previous frame (null = no gyro). */
  step(nowMs: number, visual: AimResult | null, rot: Vec2 | null): FusedAim | null {
    if (rot) { this.rot.x += rot.x; this.rot.y += rot.y; } else this.gyroComplete = false;
    const recent = nowMs - this.anchorAt <= this.maxMs;

    if (visual) {
      if (this.anchor && recent && this.gyroComplete) {
        const d = { x: visual.x - this.anchor.x, y: visual.y - this.anchor.y };
        if (Math.hypot(d.x, d.y) < 0.5) this.model.update(this.rot, d); // skip outliers (wrong detection)
      }
      this.anchor = visual; this.anchorAt = nowMs; this.rot = { x: 0, y: 0 }; this.gyroComplete = true;
      return { ...visual, source: 'camera' };
    }

    if (!this.anchor || !recent || !this.gyroComplete || !this.model.ready || this.maxMs <= 0) return null;
    const d = this.model.predict(this.rot);
    return { x: this.anchor.x + d.x, y: this.anchor.y + d.y, conf: GYRO_CONF, markerIds: [], source: 'gyro' };
  }
}
