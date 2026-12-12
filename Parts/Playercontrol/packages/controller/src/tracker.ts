import {
  AimFusion, computeAim, OneEuro2D, projectScreen, RoiDetector, screenFraction,
  type DetectedMarker, type FusedAim, type OneEuroParams, type Rect, type RoiDetection, type Vec2,
} from '@playercontrol/shared';

export type TrackResult = {
  /** Filtered aim from the camera, or bridged from the gyro; null if neither is available. */
  aim: FusedAim | null;
  /** Detected markers, corners in video pixels. */
  markers: DetectedMarker[];
  /** Video frame size. */
  width: number;
  height: number;
  /** Area analysed this frame and how. */
  detection: RoiDetection;
  /** How much of the frame the screen fills (0..1+) and how many markers were seen, or null if not seen by the camera this frame. */
  screen: { rect: Rect; fraction: number; markers: number } | null;
  /** Average marker side in analysed pixels (detection needs roughly 15+). */
  markerPx: number;
  detectMs: number;
};

/** Reset the filter if the aim was lost for longer than this, so the dot does not glide from an old point. */
const LOST_RESET_MS = 500;

const side = (m: DetectedMarker) => m.corners.reduce((s, c, i) => {
  const n = m.corners[(i + 1) % m.corners.length]!;
  return s + Math.hypot(n.x - c.x, n.y - c.y);
}, 0) / m.corners.length;

/** Grabs frames from a video, detects markers (with detection zoom), fuses with the gyro and smooths the aim. */
export class AimTracker {
  private canvas = document.createElement('canvas');
  private ctx = this.canvas.getContext('2d', { willReadFrequently: true })!;
  private filter: OneEuro2D;
  private lastSeen = 0;
  readonly fusion: AimFusion;
  readonly roi: RoiDetector;

  constructor(processWidth: number, filter: OneEuroParams, gyroMaxMs: number, roiMargin: number) {
    this.filter = new OneEuro2D(filter);
    this.fusion = new AimFusion(gyroMaxMs);
    this.roi = new RoiDetector(processWidth, roiMargin);
  }

  setFilter(params: OneEuroParams): void { this.filter.setParams(params); }

  /** rot = gyro rotation since the previous frame (null = no gyro). */
  process(video: HTMLVideoElement, nowMs: number, rot: Vec2 | null): TrackResult | null {
    const W = video.videoWidth, H = video.videoHeight;
    if (!W) return null;
    const grab = (src: Rect, outW: number, outH: number) => {
      if (this.canvas.width !== outW || this.canvas.height !== outH) { this.canvas.width = outW; this.canvas.height = outH; }
      this.ctx.drawImage(video, src.x, src.y, src.w, src.h, 0, 0, outW, outH);
      return this.ctx.getImageData(0, 0, outW, outH);
    };

    const t0 = performance.now();
    const detection = this.roi.detect(grab, W, H);
    const cameraAim = computeAim(detection.markers, W, H);
    this.roi.update(cameraAim?.homography ?? null, W, H);
    const raw = this.fusion.step(nowMs, cameraAim, rot);
    const detectMs = performance.now() - t0;

    const rect = cameraAim?.homography ? projectScreen(cameraAim.homography, W, H) : null;
    const screen = rect && cameraAim ? { rect, fraction: screenFraction(rect, W, H), markers: cameraAim.markerIds.length } : null;
    const markerPx = detection.markers.length
      ? (detection.markers.reduce((s, m) => s + side(m), 0) / detection.markers.length) * detection.scale : 0;
    const base = { markers: detection.markers, width: W, height: H, detection, screen, markerPx, detectMs };

    if (!raw) return { ...base, aim: null };
    if (nowMs - this.lastSeen > LOST_RESET_MS) this.filter.reset();
    this.lastSeen = nowMs;
    const p = this.filter.filter(raw, nowMs / 1000);
    return { ...base, aim: { ...raw, x: p.x, y: p.y } };
  }
}
