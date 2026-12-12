import { MARKERS, type MarkerDef, type Point } from '../../../config/markers.ts';
import type { DetectedMarker } from './aruco.ts';
import { apply, computeHomography, type Homography } from './homography.ts';

export type AimResult = Point & { conf: number; markerIds: number[]; /** image -> map, when from the camera. */ homography?: Homography };

/**
 * Aim point in map space from detected markers: homography from all corners of all known
 * visible markers (image -> map), applied to the image centre (the crosshair).
 * conf = visible known markers / total markers. Returns null if no known marker or degenerate.
 */
export function computeAim(
  detected: readonly DetectedMarker[],
  width: number,
  height: number,
  markers: readonly MarkerDef[] = MARKERS,
): AimResult | null {
  const src: Point[] = [], dst: Point[] = [], ids: number[] = [];
  for (const m of detected) {
    const def = markers.find((d) => d.id === m.id);
    if (!def || ids.includes(m.id) || m.corners.length !== 4) continue;
    ids.push(m.id);
    src.push(...m.corners);
    dst.push(...def.corners);
  }
  if (ids.length === 0) return null;
  const H = computeHomography(src, dst);
  if (!H) return null;
  const p = apply(H, { x: width / 2, y: height / 2 });
  if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) return null;
  return { x: p.x, y: p.y, conf: ids.length / markers.length, markerIds: ids.sort(), homography: H };
}
