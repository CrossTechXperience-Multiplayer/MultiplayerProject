/** Settings for the automatic camera zoom. Fractions = how much of the frame the screen fills. */
export type AutoZoomOptions = {
  target: number; low: number; high: number;
  min: number; max: number;
  /** Minimum time between zoom changes (camera needs time to settle). */
  intervalMs: number;
  /** Max zoom factor change per step. */
  maxStep: number;
  /** Zoom out step by step after the screen has been lost this long. */
  lostMs: number;
  /** Zoom out step by step after fewer than all markers have been seen this long (e.g. aiming at a corner). */
  partialMs: number;
};

export const DEFAULT_AUTO_ZOOM: Omit<AutoZoomOptions, 'target' | 'min' | 'max'> = {
  low: 0.28, high: 0.5, intervalMs: 400, maxStep: 1.3, lostMs: 1500, partialMs: 700,
};

/**
 * Real camera zoom controller: zooms so the screen fills about `target` of the frame, with a dead band
 * (low..high) so it doesn't pump. Zooms in only while all markers are seen (a screen size extrapolated
 * from fewer markers is unreliable, and zooming in would push more markers out of view). Zooms out step by
 * step when markers have been missing for `partialMs`, or the screen has been lost for `lostMs`.
 * Zoom is centred, so the crosshair and the aim math are unaffected.
 * target/high stay below ~0.45 so all 4 markers remain in the frame when aiming at a screen corner.
 */
export class AutoZoom {
  private lastChange = -Infinity;
  private lostSince: number | null = null;
  private partialSince: number | null = null;

  constructor(public opts: AutoZoomOptions) {}

  /**
   * Returns the new zoom to apply, or null to keep the current one.
   * fraction = null when the screen is not visible; markers = how many of the 4 markers were seen.
   */
  next(nowMs: number, zoom: number, fraction: number | null, markers = 4): number | null {
    const o = this.opts;
    const all = fraction !== null && markers >= 4;
    if (fraction === null) this.lostSince ??= nowMs;
    else this.lostSince = null;
    if (fraction !== null && !all) this.partialSince ??= nowMs;
    else this.partialSince = null;
    if (nowMs - this.lastChange < o.intervalMs) return null;

    let z: number | null = null;
    if (fraction === null) {
      if (nowMs - this.lostSince! > o.lostMs && zoom > o.min) z = zoom / o.maxStep;
    } else if (!all) {
      if (nowMs - this.partialSince! > o.partialMs && zoom > o.min) z = zoom / o.maxStep;
    } else if (fraction > 0 && (fraction < o.low || fraction > o.high)) {
      z = Math.min(zoom * o.maxStep, Math.max(zoom / o.maxStep, (zoom * o.target) / fraction));
    }
    if (z === null) return null;
    z = Math.min(o.max, Math.max(o.min, z));
    if (Math.abs(z - zoom) / zoom < 0.02) return null;
    this.lastChange = nowMs;
    return z;
  }
}
