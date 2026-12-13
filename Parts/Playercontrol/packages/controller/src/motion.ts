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

/**
 * Turn a rotation about the device's x/y axes into one about the screen's x/y axes. The camera image
 * rotates with the page, so this keeps the learned gyro->aim mapping valid when the phone is turned.
 * angleDeg = screen.orientation.angle (90 = phone turned counter-clockwise).
 */
export function toScreenAxes(rot: Vec2, angleDeg: number): Vec2 {
  const a = (angleDeg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return { x: c * rot.x - s * rot.y, y: s * rot.x + c * rot.y };
}

const screenAngle = (): number =>
  globalThis.screen?.orientation?.angle ?? Number((globalThis as { orientation?: number }).orientation ?? 0);

/** Integrates the gyroscope (devicemotion rotationRate, deg/s) into rotation (screen axes) since the last take(). */
export class GyroIntegrator {
  private acc: Vec2 = { x: 0, y: 0 };
  private lastT: number | null = null;
  private lastEventAt = -Infinity;
  /** Called with every sample: event time (ms, performance.now clock) and its rotation (screen axes). For gyro-first aim. */
  onSample: ((t: number, rot: Vec2) => void) | null = null;

  start(): void { addEventListener('devicemotion', this.onMotion); }

  get available(): boolean { return performance.now() - this.lastEventAt < STALE_MS; }

  private onMotion = (e: DeviceMotionEvent): void => {
    const r = e.rotationRate;
    if (!r || r.beta == null || r.gamma == null) return;
    const t = e.timeStamp;
    if (this.lastT !== null) {
      const dt = Math.min(0.1, Math.max(0, (t - this.lastT) / 1000));
      const k = (dt * Math.PI) / 180;
      const d = toScreenAxes({ x: r.beta * k, y: r.gamma * k }, screenAngle()); // device x/y axes -> screen axes
      this.acc.x += d.x;
      this.acc.y += d.y;
      this.onSample?.(t, d);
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
