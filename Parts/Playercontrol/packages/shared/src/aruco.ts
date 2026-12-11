import aruco from 'js-aruco2';
import cvmod from 'js-aruco2/src/cv.js';
import { MARKERS, MARKER_CODES, MARKER_DICTIONARY, MAX_HAMMING, THRESHOLD_KERNELS, type Point } from '../../../config/markers.ts';

// Register the project dictionary (only our 4 codes: fewer candidates, fewer false matches).
aruco.AR.DICTIONARIES[MARKER_DICTIONARY] = { nBits: 16, tau: MAX_HAMMING, codeList: MARKER_CODES.map((c) => [...c]) };

export type DetectedMarker = { id: number; corners: Point[]; /** Wrong bits vs. the dictionary code (0 = perfect). */ hamming?: number };
export type RgbaImage = { width: number; height: number; data: Uint8ClampedArray | Uint8Array };

/**
 * Create a detector for the project dictionary. Returns a function: RGBA image -> detected markers (one per id).
 * Same steps as js-aruco2's detect(), but retries with larger threshold windows (THRESHOLD_KERNELS)
 * while markers are missing, which makes it survive motion blur.
 */
export function createDetector(kernels: readonly number[] = THRESHOLD_KERNELS): (img: RgbaImage) => DetectedMarker[] {
  const { CV } = cvmod;
  const d = new aruco.AR.Detector({ dictionaryName: MARKER_DICTIONARY, maxHammingDistance: MAX_HAMMING });
  const pass = (img: RgbaImage, kernel: number): DetectedMarker[] => {
    CV.adaptiveThreshold(d.grey, d.thres, kernel, 7);
    d.contours = CV.findContours(d.thres, d.binary);
    let c = d.findCandidates(d.contours, img.width * 0.01, 0.05, 10);
    c = d.notTooNear(d.clockwiseCorners(c), 10);
    return d.findMarkers(d.grey, c, 49).map((m) => ({ id: m.id, corners: m.corners, hamming: m.hammingDistance }));
  };
  return (img) => {
    CV.grayscale(img, d.grey);
    let found: DetectedMarker[] = [];
    for (const k of kernels) {
      found = dedupeMarkers([...found, ...pass(img, k)]);
      if (found.length >= MARKERS.length) break;
    }
    return found;
  };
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
 * Cell grid of a marker including its black border (6x6 for 4x4 codes), row-major from the top-left.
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
