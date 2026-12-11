import aruco from 'js-aruco2';
import { MARKER_DICTIONARY, MAX_HAMMING, type Point } from '../../../config/markers.ts';

export type DetectedMarker = { id: number; corners: Point[]; /** Wrong bits vs. the dictionary code (0 = perfect). */ hamming?: number };
export type RgbaImage = { width: number; height: number; data: Uint8ClampedArray | Uint8Array };

/** Create a detector for the project dictionary. Returns a function: RGBA image -> detected markers. */
export function createDetector(): (img: RgbaImage) => DetectedMarker[] {
  const d = new aruco.AR.Detector({ dictionaryName: MARKER_DICTIONARY, maxHammingDistance: MAX_HAMMING });
  return (img) => dedupeMarkers(d.detect(img).map((m) => ({ id: m.id, corners: m.corners, hamming: m.hammingDistance })));
}

/** Area of a quad (shoelace). */
const area = (c: Point[]) => Math.abs(c.reduce((s, p, i) => { const q = c[(i + 1) % c.length]!; return s + p.x * q.y - q.x * p.y; }, 0)) / 2;

/** One detection per id: fewest wrong bits first, then the largest outline. */
export function dedupeMarkers(markers: DetectedMarker[]): DetectedMarker[] {
  const best = new Map<number, DetectedMarker>();
  for (const m of markers) {
    const b = best.get(m.id);
    const better = !b || (m.hamming ?? 0) < (b.hamming ?? 0)
      || ((m.hamming ?? 0) === (b.hamming ?? 0) && area(m.corners) > area(b.corners));
    if (better) best.set(m.id, m);
  }
  return [...best.values()];
}

/**
 * Cell grid of a marker including its black border (8x8 for 36h12), row-major from the top-left.
 * true = white cell. Draw with a white quiet zone around it.
 */
const bitsCache = new Map<number, boolean[][]>();
let dict: InstanceType<typeof aruco.AR.Dictionary> | undefined;

export function markerBits(id: number): boolean[][] {
  const cached = bitsCache.get(id);
  if (cached) return cached;
  dict ??= new aruco.AR.Dictionary(MARKER_DICTIONARY);
  const code = dict.codeList[id];
  if (code === undefined) throw new Error(`Marker id ${id} not in ${MARKER_DICTIONARY}`);
  const n = dict.markSize, inner = n - 2;
  const bits = Array.from({ length: n }, (_, y) =>
    Array.from({ length: n }, (_, x) =>
      x > 0 && y > 0 && x <= inner && y <= inner && code[(y - 1) * inner + (x - 1)] === '1'));
  bitsCache.set(id, bits);
  return bits;
}
