// Test helpers: synthetic camera frames of the display (not a test file itself).
import { MAP_ASPECT, MARKERS, MARKER_QUIET, MARKER_SIZE, type Point } from '../../../config/markers.ts';
import { markerBits } from './aruco.ts';
import { apply, computeHomography, invert } from './homography.ts';
import type { Grab } from './roi.ts';

/** Grey value of the display at map point m (what the display draws). */
export function displayAt(m: Point): number {
  if (m.x < 0 || m.x > 1 || m.y < 0 || m.y > 1) return 20;
  const hx = m.x * MAP_ASPECT; // height units
  for (const mk of MARKERS) {
    const left = mk.corners[0].x * MAP_ASPECT, top = mk.corners[0].y;
    const u = (hx - left) / MARKER_SIZE, v = (m.y - top) / MARKER_SIZE;
    const q = MARKER_QUIET / MARKER_SIZE;
    if (u < -q || v < -q || u >= 1 + q || v >= 1 + q) continue;
    if (u < 0 || v < 0 || u >= 1 || v >= 1) return 255;
    const bits = markerBits(mk.id), n = bits.length;
    return bits[Math.floor(v * n)]![Math.floor(u * n)] ? 255 : 0;
  }
  return 60;
}

/** Render a synthetic camera frame where map corners land on the given image points. */
export function render(w: number, h: number, mapCornersInImage: Point[], blurPx = 0) {
  const unit = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }];
  const G = computeHomography(unit, mapCornersInImage)!; // map -> image
  const Gi = invert(G)!;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const g = displayAt(apply(Gi, { x: x + 0.5, y: y + 0.5 }));
      const i = (y * w + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = g; data[i + 3] = 255;
    }
  if (blurPx > 0) motionBlur(data, w, h, blurPx);
  return { img: { width: w, height: h, data }, truth: apply(Gi, { x: w / 2, y: h / 2 }) };
}

/** Horizontal box blur of `px` pixels, like a fast sideways swing of the phone. */
export function motionBlur(data: Uint8ClampedArray, w: number, h: number, px: number): void {
  const row = new Float32Array(w);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) row[x] = data[(y * w + x) * 4]!;
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let k = 0; k < px; k++) s += row[Math.min(w - 1, Math.max(0, x + k - (px >> 1)))]!;
      const i = (y * w + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = s / px;
    }
  }
}


/** Grab implementation for tests, like canvas drawImage: box average when shrinking, bilinear when enlarging. */
export function grabFrom(img: { width: number; height: number; data: Uint8ClampedArray }): Grab {
  const px = (x: number, y: number) =>
    img.data[(Math.min(img.height - 1, Math.max(0, y)) * img.width + Math.min(img.width - 1, Math.max(0, x))) * 4]!;
  return (src, outW, outH) => {
    const out = new Uint8ClampedArray(outW * outH * 4);
    const sx = src.w / outW, sy = src.h / outH;
    if (sx < 1 && sy < 1) {
      for (let oy = 0; oy < outH; oy++)
        for (let ox = 0; ox < outW; ox++) {
          const fx = src.x + (ox + 0.5) * sx - 0.5, fy = src.y + (oy + 0.5) * sy - 0.5;
          const x0 = Math.floor(fx), y0 = Math.floor(fy), ax = fx - x0, ay = fy - y0;
          const v = (px(x0, y0) * (1 - ax) + px(x0 + 1, y0) * ax) * (1 - ay) + (px(x0, y0 + 1) * (1 - ax) + px(x0 + 1, y0 + 1) * ax) * ay;
          const i = (oy * outW + ox) * 4;
          out[i] = out[i + 1] = out[i + 2] = v; out[i + 3] = 255;
        }
      return { width: outW, height: outH, data: out };
    }
    for (let oy = 0; oy < outH; oy++)
      for (let ox = 0; ox < outW; ox++) {
        const x0 = src.x + ox * sx, y0 = src.y + oy * sy;
        let s = 0, n = 0;
        for (let y = Math.floor(y0); y < Math.max(Math.floor(y0) + 1, Math.ceil(y0 + sy)); y++)
          for (let x = Math.floor(x0); x < Math.max(Math.floor(x0) + 1, Math.ceil(x0 + sx)); x++) {
            const cx = Math.min(img.width - 1, Math.max(0, x)), cy = Math.min(img.height - 1, Math.max(0, y));
            s += img.data[(cy * img.width + cx) * 4]!; n++;
          }
        const i = (oy * outW + ox) * 4;
        out[i] = out[i + 1] = out[i + 2] = s / n; out[i + 3] = 255;
      }
    return { width: outW, height: outH, data: out };
  };
}
