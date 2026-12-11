/** One Euro filter (Casiez et al. 2012): low lag when moving fast, low jitter when still. */
export type OneEuroParams = { minCutoff: number; beta: number; dCutoff: number };

const alpha = (cutoff: number, dt: number) => 1 / (1 + 1 / (2 * Math.PI * cutoff * dt));

export class OneEuroFilter {
  private x: number | null = null;
  private dx = 0;
  private lastT = 0;
  constructor(public params: OneEuroParams) {}

  /** Filter value v sampled at time t (seconds). */
  filter(v: number, t: number): number {
    if (this.x === null || t <= this.lastT) {
      if (this.x === null) { this.x = v; this.lastT = t; }
      return this.x;
    }
    const dt = t - this.lastT;
    this.lastT = t;
    const { minCutoff, beta, dCutoff } = this.params;
    const ad = alpha(dCutoff, dt);
    this.dx = ad * ((v - this.x) / dt) + (1 - ad) * this.dx;
    const a = alpha(minCutoff + beta * Math.abs(this.dx), dt);
    this.x = a * v + (1 - a) * this.x;
    return this.x;
  }

  reset(): void { this.x = null; this.dx = 0; }
}

/** Two independent One Euro filters for a 2D point. */
export class OneEuro2D {
  private fx: OneEuroFilter;
  private fy: OneEuroFilter;
  constructor(params: OneEuroParams) {
    this.fx = new OneEuroFilter({ ...params });
    this.fy = new OneEuroFilter({ ...params });
  }
  filter(p: { x: number; y: number }, t: number) { return { x: this.fx.filter(p.x, t), y: this.fy.filter(p.y, t) }; }
  setParams(params: OneEuroParams): void { this.fx.params = { ...params }; this.fy.params = { ...params }; }
  reset(): void { this.fx.reset(); this.fy.reset(); }
}
