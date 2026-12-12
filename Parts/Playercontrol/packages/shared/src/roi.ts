import { MARKERS } from '../../../config/markers.ts';
import type { DetectedMarker, RgbaImage } from './aruco.ts';
import { createDetector, dedupeMarkers } from './aruco.ts';
import { invert, type Homography } from './homography.ts';

export type Rect = { x: number; y: number; w: number; h: number };

/** Bounding box of the map (0..1 square) in image pixels, via an image->map homography. Null if it doesn't project sanely. */
export function projectScreen(H: Homography, frameW: number, frameH: number): Rect | null {
  const inv = invert(H);
  if (!inv) return null;
  const pts = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([x, y]) => {
    const w = inv[6]! * x! + inv[7]! * y! + inv[8]!;
    return { w, x: (inv[0]! * x! + inv[1]! * y! + inv[2]!) / w, y: (inv[3]! * x! + inv[4]! * y! + inv[5]!) / w };
  });
  // All corners must be in front of the camera (same sign of w) and finite.
  if (!pts.every((p) => Math.sign(p.w) === Math.sign(pts[0]!.w) && Number.isFinite(p.x) && Number.isFinite(p.y))) return null;
  const x0 = Math.min(...pts.map((p) => p.x)), x1 = Math.max(...pts.map((p) => p.x));
  const y0 = Math.min(...pts.map((p) => p.y)), y1 = Math.max(...pts.map((p) => p.y));
  if (x1 - x0 > frameW * 20 || y1 - y0 > frameH * 20) return null;
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** How much of the frame the screen fills (0..1+): the larger of width and height fraction. */
export const screenFraction = (s: Rect, frameW: number, frameH: number) => Math.max(s.w / frameW, s.h / frameH);

/** Clamp a rect into the frame (shift first, then cut). */
function clampRect(r: Rect, W: number, H: number): Rect {
  const w = Math.min(r.w, W), h = Math.min(r.h, H);
  return { x: Math.min(Math.max(0, r.x), W - w), y: Math.min(Math.max(0, r.y), H - h), w, h };
}

/**
 * Region to analyse next frame: the screen box grown by `margin` on each side, at least minW x minH
 * (so we never upscale), clamped to the frame.
 */
export function roiFromScreen(screen: Rect, W: number, H: number, margin: number, minW: number, minH: number): Rect {
  const w = Math.max(minW, screen.w * (1 + 2 * margin)), h = Math.max(minH, screen.h * (1 + 2 * margin));
  const cx = screen.x + screen.w / 2, cy = screen.y + screen.h / 2;
  return clampRect({ x: cx - w / 2, y: cy - h / 2, w, h }, W, H);
}

/** Small regions are also tried enlarged up to this factor when a marker is missing. */
export const MAX_UPSCALE = 2;

/** Search regions while lost: full frame, then ever smaller centre crops (the user points at the screen). */
export function scanRegions(W: number, H: number, processWidth: number): Rect[] {
  const out: Rect[] = [{ x: 0, y: 0, w: W, h: H }];
  for (const cw of [processWidth * 2, processWidth, processWidth / MAX_UPSCALE]) {
    if (cw >= W * 0.9) continue;
    const ch = (cw * H) / W;
    out.push({ x: (W - cw) / 2, y: (H - ch) / 2, w: cw, h: ch });
  }
  return out;
}

/** Function that returns the pixels of `src` (frame coords) resampled to outW x outH. */
export type Grab = (src: Rect, outW: number, outH: number) => RgbaImage;

export type RoiDetection = { markers: DetectedMarker[]; region: Rect; scale: number; mode: 'full' | 'roi' | 'scan' };

/**
 * "Detection zoom": analyses only the area around the screen (found last frame) at up to full camera
 * resolution, within a fixed pixel budget (processWidth x processWidth*9/16); small regions are also
 * tried enlarged (MAX_UPSCALE) when a marker is missing. While lost, cycles through
 * scanRegions. Marker corners are returned in frame coordinates.
 */
export class RoiDetector {
  enabled = true;
  private roi: Rect | null = null;
  private scanIdx = 0;
  private readonly budget: number;

  constructor(private processWidth: number, private margin: number, private detectFn = createDetector()) {
    this.budget = processWidth * processWidth * (9 / 16);
  }

  detect(grab: Grab, W: number, H: number): RoiDetection {
    let region: Rect, mode: RoiDetection['mode'];
    if (!this.enabled) { region = { x: 0, y: 0, w: W, h: H }; mode = 'full'; }
    else if (this.roi) { region = this.roi; mode = 'roi'; }
    else { const scans = scanRegions(W, H, this.processWidth); region = scans[this.scanIdx++ % scans.length]!; mode = 'scan'; }

    // Native resolution first (within the pixel budget); if a marker is missing, try enlarged and merge.
    const fit = Math.sqrt(this.budget / (region.w * region.h));
    const first = Math.min(1, fit), second = Math.min(MAX_UPSCALE, fit);
    let markers: DetectedMarker[] = [];
    for (const scale of second > first * 1.2 ? [first, second] : [first]) {
      const outW = Math.max(1, Math.round(region.w * scale)), outH = Math.max(1, Math.round(region.h * scale));
      const sx = region.w / outW, sy = region.h / outH;
      const found = this.detectFn(grab(region, outW, outH)).map((m) => ({
        ...m, corners: m.corners.map((c) => ({ x: region.x + c.x * sx, y: region.y + c.y * sy })),
      }));
      markers = dedupeMarkers([...markers, ...found]);
      if (markers.length >= MARKERS.length) break;
    }
    return { markers, region, scale: first, mode };
  }

  /** Give the image->map homography of this frame (null if lost) to choose next frame's region. */
  update(H: Homography | null, W: number, Hh: number): void {
    const screen = this.enabled && H ? projectScreen(H, W, Hh) : null;
    if (!screen) { if (this.roi) this.scanIdx = 0; this.roi = null; return; }
    const minW = this.processWidth / MAX_UPSCALE, minH = minW * (Hh / W);
    const roi = roiFromScreen(screen, W, Hh, this.margin, minW, minH);
    this.roi = roi.w >= W * 0.95 && roi.h >= Hh * 0.95 ? { x: 0, y: 0, w: W, h: Hh } : roi;
  }
}
