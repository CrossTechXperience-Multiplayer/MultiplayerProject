/**
 * One Euro Filter — smooths noisy pointer input.
 * Slow movement → heavy smoothing (kills hand jitter).
 * Fast movement → light smoothing (no lag when you swing the phone).
 * Paper: Casiez et al., "1€ Filter", CHI 2012.
 */
class LowPass {
  value: number | undefined;
  filter(x: number, alpha: number): number {
    this.value = this.value === undefined ? x : alpha * x + (1 - alpha) * this.value;
    return this.value;
  }
}

const alpha = (cutoffHz: number, dt: number) => {
  const tau = 1 / (2 * Math.PI * cutoffHz);
  return 1 / (1 + tau / dt);
};

export class OneEuro1D {
  private x = new LowPass();
  private dx = new LowPass();
  private lastT: number | undefined;

  constructor(
    public minCutoff = 1.0, // lower = smoother when still
    public beta = 0.006, // higher = less lag when moving fast
    public dCutoff = 1.0,
  ) {}

  /** @param t time in seconds */
  filter(v: number, t: number): number {
    if (this.lastT === undefined || this.x.value === undefined) {
      this.lastT = t;
      return this.x.filter(v, 1);
    }
    const dt = Math.max(1e-3, t - this.lastT);
    this.lastT = t;
    const speed = (v - this.x.value) / dt;
    const smoothedSpeed = this.dx.filter(speed, alpha(this.dCutoff, dt));
    const cutoff = this.minCutoff + this.beta * Math.abs(smoothedSpeed);
    return this.x.filter(v, alpha(cutoff, dt));
  }

  reset() {
    this.x = new LowPass();
    this.dx = new LowPass();
    this.lastT = undefined;
  }
}

export class OneEuro2D {
  private fx: OneEuro1D;
  private fy: OneEuro1D;
  constructor(minCutoff?: number, beta?: number) {
    this.fx = new OneEuro1D(minCutoff, beta);
    this.fy = new OneEuro1D(minCutoff, beta);
  }
  filter(x: number, y: number, tSec: number) {
    return { x: this.fx.filter(x, tSec), y: this.fy.filter(y, tSec) };
  }
  reset() {
    this.fx.reset();
    this.fy.reset();
  }
}
