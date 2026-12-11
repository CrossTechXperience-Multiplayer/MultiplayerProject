import { AimFusion, computeAim, createDetector, OneEuro2D, type DetectedMarker, type FusedAim, type OneEuroParams, type Vec2 } from '@playercontrol/shared';

export type TrackResult = {
  /** Filtered aim from the camera, or bridged from the gyro; null if neither is available. */
  aim: FusedAim | null;
  markers: DetectedMarker[];
  width: number;
  height: number;
  detectMs: number;
};

/** Reset the filter if markers were lost for longer than this, so the dot does not glide from an old point. */
const LOST_RESET_MS = 500;

/** Grabs frames from a video, detects markers, fuses with the gyro and returns the smoothed aim point. */
export class AimTracker {
  private canvas = document.createElement('canvas');
  private ctx = this.canvas.getContext('2d', { willReadFrequently: true })!;
  private detect = createDetector();
  private filter: OneEuro2D;
  private lastSeen = 0;
  readonly fusion: AimFusion;

  constructor(private processWidth: number, filter: OneEuroParams, gyroMaxMs: number) {
    this.filter = new OneEuro2D(filter);
    this.fusion = new AimFusion(gyroMaxMs);
  }

  setFilter(params: OneEuroParams): void { this.filter.setParams(params); }

  /** rot = gyro rotation since the previous frame (null = no gyro). */
  process(video: HTMLVideoElement, nowMs: number, rot: Vec2 | null): TrackResult | null {
    if (!video.videoWidth) return null;
    const w = Math.min(this.processWidth, video.videoWidth);
    const h = Math.round((video.videoHeight * w) / video.videoWidth);
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
    this.ctx.drawImage(video, 0, 0, w, h);

    const t0 = performance.now();
    const markers = this.detect(this.ctx.getImageData(0, 0, w, h));
    const raw = this.fusion.step(nowMs, computeAim(markers, w, h), rot);
    const detectMs = performance.now() - t0;

    if (!raw) return { aim: null, markers, width: w, height: h, detectMs };
    if (nowMs - this.lastSeen > LOST_RESET_MS) this.filter.reset();
    this.lastSeen = nowMs;
    const p = this.filter.filter(raw, nowMs / 1000);
    return { aim: { ...raw, x: p.x, y: p.y }, markers, width: w, height: h, detectMs };
  }
}
