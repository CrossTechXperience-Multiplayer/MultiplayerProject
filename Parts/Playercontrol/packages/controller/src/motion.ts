import type { Vec2 } from '@playercontrol/shared';

/** No gyro event for this long = treat the gyro as unavailable (bridging stops). */
const STALE_MS = 200;

/**
 * iOS needs explicit permission for motion events. Call synchronously inside the user gesture
 * (before any await), then await the result. Resolves true if motion events may be used.
 */
export function requestMotionPermission(): Promise<boolean> {
  const DME = (globalThis as { DeviceMotionEvent?: { requestPermission?: () => Promise<string> } }).DeviceMotionEvent;
  if (!DME) return Promise.resolve(false);
  if (typeof DME.requestPermission !== 'function') return Promise.resolve(true);
  return DME.requestPermission().then((r) => r === 'granted', () => false);
}

/** Integrates the gyroscope (devicemotion rotationRate, deg/s) into rotation since the last take(). */
export class GyroIntegrator {
  private acc: Vec2 = { x: 0, y: 0 };
  private lastT: number | null = null;
  private lastEventAt = -Infinity;

  start(): void { addEventListener('devicemotion', this.onMotion); }

  get available(): boolean { return performance.now() - this.lastEventAt < STALE_MS; }

  private onMotion = (e: DeviceMotionEvent): void => {
    const r = e.rotationRate;
    if (!r || r.beta == null || r.gamma == null) return;
    const t = e.timeStamp;
    if (this.lastT !== null) {
      const dt = Math.min(0.1, Math.max(0, (t - this.lastT) / 1000));
      this.acc.x += (r.beta * dt * Math.PI) / 180; // about device x axis
      this.acc.y += (r.gamma * dt * Math.PI) / 180; // about device y axis
    }
    this.lastT = t;
    this.lastEventAt = performance.now();
  };

  /** Rotation in radians since the previous call, or null if the gyro is not delivering events. */
  take(): Vec2 | null {
    if (!this.available) return null;
    const r = this.acc;
    this.acc = { x: 0, y: 0 };
    return r;
  }
}
