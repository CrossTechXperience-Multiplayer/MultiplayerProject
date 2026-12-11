import { computeAim, createDetector, OneEuro2D, type AimResult, type DetectedMarker, type OneEuroParams } from '@playercontrol/shared';

export type TrackResult = {
  /** Filtered aim, or null if no known marker is visible. */
  aim: AimResult | null;
  markers: DetectedMarker[];
  width: number;
  height: number;
  detectMs: number;
};

/** Reset the filter if markers were lost for longer than this, so the dot does not glide from an old point. */
const LOST_RESET_MS = 500;

/** Grabs frames from a video, detects markers and returns the smoothed aim point. */
export class AimTracker {
  private canvas = document.createElement('canvas');
  private ctx = this.canvas.getContext('2d', { willReadFrequently: true })!;
  private detect = createDetector();
  private filter: OneEuro2D;
  private lastSeen = 0;

  constructor(private processWidth: number, filter: OneEuroParams) {
    this.filter = new OneEuro2D(filter);
  }

  setFilter(params: OneEuroParams): void { this.filter.setParams(params); }

  process(video: HTMLVideoElement, nowMs: number): TrackResult | null {
    if (!video.videoWidth) return null;
    const w = Math.min(this.processWidth, video.videoWidth);
    const h = Math.round((video.videoHeight * w) / video.videoWidth);
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
    this.ctx.drawImage(video, 0, 0, w, h);

    const t0 = performance.now();
    const markers = this.detect(this.ctx.getImageData(0, 0, w, h));
    const raw = computeAim(markers, w, h);
    const detectMs = performance.now() - t0;

    if (!raw) return { aim: null, markers, width: w, height: h, detectMs };
    if (nowMs - this.lastSeen > LOST_RESET_MS) this.filter.reset();
    this.lastSeen = nowMs;
    const p = this.filter.filter(raw, nowMs / 1000);
    return { aim: { ...raw, x: p.x, y: p.y }, markers, width: w, height: h, detectMs };
  }
}
