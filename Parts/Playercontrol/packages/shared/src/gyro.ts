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

export type GyroFirstOptions = {
  /** Starting guess: how old a camera frame's aim is when it is processed (exposure + pipeline + detection), ms. */
  latencyMs: number;
  /** Re-estimate `latencyMs` while playing (from which delay makes the gyro best explain the camera's moves). */
  autoLatency: boolean;
  /** Without camera aims, continue from the gyro for at most this long, ms. */
  maxMs: number;
  /** Camera corrections blend in over about this long (hides camera jitter), ms. */
  blendMs: number;
  /** Error above this (map units) = jump to the camera at once (bad gyro moment, re-found the screen). */
  snap: number;
};
export const GYRO_FIRST: Omit<GyroFirstOptions, 'latencyMs' | 'maxMs'> = { autoLatency: true, blendMs: 150, snap: 0.1 };

/** Delays tried by the latency estimate, ms. */
const LATENCIES = Array.from({ length: 16 }, (_, i) => i * 10); // 0..150
const HISTORY_MS = 600;
const GYRO_STALE_MS = 200;

/**
 * Gyro-first aim: the gyroscope moves the aim at once (each sample, ~5 ms old), the camera corrects drift.
 * A camera aim shows where the phone pointed `latencyMs` ago, so it is compared with the gyro aim *at that
 * moment* (kept in a short rotation history); the error is blended in over `blendMs`, or snapped when large.
 * The camera keeps teaching the rotation -> aim model (GyroAimModel) and, with `autoLatency`, the delay, while
 * people play. Without gyro, or until the model is ready, it is plain camera aim (`source` 'camera').
 */
export class GyroFirstAim {
  private hist: { t: number; R: Vec2 }[] = []; // cumulative rotation at gyro sample times
  private R: Vec2 = { x: 0, y: 0 };
  private lastGyroAt = -Infinity;
  /** Aim at time `anchor.t` (gyro moves it from there). */
  private anchor: { t: number; x: number; y: number; R: Vec2 } | null = null;
  private lastVisual: (AimResult & { at: number }) | null = null;
  private prevVisual: { at: number; x: number; y: number } | null = null;
  private err = LATENCIES.map(() => 0);
  private errSamples = 0;
  latencyMs: number;
  /** The last `aim()` came from the gyro + camera corrections (false = plain camera aim or none). */
  fused = false;

  constructor(public opts: GyroFirstOptions, readonly model = new GyroAimModel()) {
    this.latencyMs = opts.latencyMs;
  }

  /** One gyro sample: rotation (radians, screen axes) since the previous sample, at time t (ms). */
  gyro(t: number, rot: Vec2): void {
    if (t - this.lastGyroAt > 100) this.anchor = null; // gap: don't bridge over it, wait for the camera
    this.R = { x: this.R.x + rot.x, y: this.R.y + rot.y };
    this.hist.push({ t, R: this.R });
    while (this.hist.length > 2 && this.hist[0]!.t < t - HISTORY_MS) this.hist.shift();
    this.lastGyroAt = t;
  }

  /** Cumulative rotation at time t (interpolated); null if t is outside the history. */
  private rotAt(t: number): Vec2 | null {
    const h = this.hist;
    if (!h.length || t < h[0]!.t - 5) return null;
    if (t >= h[h.length - 1]!.t) return h[h.length - 1]!.R;
    let i = h.length - 1;
    while (i > 0 && h[i - 1]!.t > t) i--;
    const a = h[Math.max(0, i - 1)]!, b = h[i]!;
    const k = b.t === a.t ? 1 : (t - a.t) / (b.t - a.t);
    return { x: a.R.x + (b.R.x - a.R.x) * k, y: a.R.y + (b.R.y - a.R.y) * k };
  }

  /** A camera aim from a frame processed at `nowMs` (null = no markers this frame). */
  camera(nowMs: number, visual: AimResult | null, gyroAvailable: boolean): void {
    if (!visual) return;
    this.lastVisual = { ...visual, at: nowMs };
    if (!gyroAvailable) { this.anchor = null; this.prevVisual = null; return; }
    const tc = nowMs - this.latencyMs;
    const Rc = this.rotAt(tc);
    if (!Rc) { this.anchor = null; this.prevVisual = null; return; }
    const predicted = this.at(Rc);
    const ex = predicted ? visual.x - predicted.x : 0, ey = predicted ? visual.y - predicted.y : 0;
    const snap = !predicted || !this.model.ready || Math.hypot(ex, ey) > this.opts.snap;
    // learn only from ordinary frames: a snap (re-found the screen, bad gyro moment) would teach nonsense
    if (!snap || !this.model.ready) {
      if (this.opts.autoLatency) this.learnLatency(nowMs, visual);
      this.teach(nowMs, visual, Rc);
    }
    this.prevVisual = { at: nowMs, x: visual.x, y: visual.y };
    if (snap) { this.anchor = { t: tc, x: visual.x, y: visual.y, R: Rc }; return; }
    const k = 1 - Math.exp(-(tc - this.anchor!.t) / this.opts.blendMs);
    this.anchor = { t: tc, x: predicted!.x + k * ex, y: predicted!.y + k * ey, R: Rc };
  }

  /** Teach the model: camera move between two frames vs the rotation between their capture times. */
  private teach(nowMs: number, visual: AimResult, Rc: Vec2): void {
    const prev = this.prevVisual;
    if (!prev || nowMs - prev.at >= 200) return;
    const Rp = this.rotAt(prev.at - this.latencyMs);
    const d = { x: visual.x - prev.x, y: visual.y - prev.y };
    if (Rp && Math.hypot(d.x, d.y) < 0.5) this.model.update({ x: Rc.x - Rp.x, y: Rc.y - Rp.y }, d);
  }

  /** Gyro aim where the cumulative rotation is R, from the anchor. */
  private at(R: Vec2 | null): Vec2 | null {
    if (!this.anchor || !R) return null;
    const Ra = this.anchor.R;
    const d = this.model.predict({ x: R.x - Ra.x, y: R.y - Ra.y });
    return { x: this.anchor.x + d.x, y: this.anchor.y + d.y };
  }

  /**
   * Which delay makes the gyro explain the camera's frame-to-frame moves best? Running squared error per
   * candidate (forgetting old frames), the best one wins once there is enough data. Only frames with motion count.
   */
  private learnLatency(nowMs: number, visual: AimResult): void {
    const prev = this.prevVisual;
    if (!prev || nowMs - prev.at > 200 || !this.model.ready) return;
    const d = { x: visual.x - prev.x, y: visual.y - prev.y };
    if (Math.hypot(d.x, d.y) < 0.004 || Math.hypot(d.x, d.y) > 0.3) return;
    const errs = LATENCIES.map((L) => {
      const a = this.rotAt(nowMs - L), b = this.rotAt(prev.at - L);
      if (!a || !b) return null;
      const p = this.model.predict({ x: a.x - b.x, y: a.y - b.y });
      return (p.x - d.x) ** 2 + (p.y - d.y) ** 2;
    });
    if (errs.some((e) => e === null)) return;
    this.err = this.err.map((e, i) => e * 0.97 + errs[i]!);
    if (++this.errSamples < 30) return;
    let best = 0;
    for (let i = 1; i < LATENCIES.length; i++) if (this.err[i]! < this.err[best]!) best = i;
    this.latencyMs += (LATENCIES[best]! - this.latencyMs) * 0.1; // move slowly toward it
  }

  /** The aim now, or null. */
  aim(nowMs: number): FusedAim | null {
    const v = this.lastVisual;
    const recentCamera = v !== null && nowMs - v.at <= 250;
    if (this.anchor && this.model.ready && nowMs - this.lastGyroAt < GYRO_STALE_MS && v && nowMs - v.at <= this.opts.maxMs) {
      const p = this.at(this.R);
      this.fused = !!p;
      if (p) {
        return recentCamera
          ? { x: p.x, y: p.y, conf: v.conf, markerIds: v.markerIds, source: 'camera' }
          : { x: p.x, y: p.y, conf: GYRO_CONF, markerIds: [], source: 'gyro' };
      }
    }
    // no gyro (or not learned yet): plain camera aim while it is fresh
    this.fused = false;
    return v && nowMs - v.at <= 100 ? { ...v, source: 'camera' } : null;
  }
}
