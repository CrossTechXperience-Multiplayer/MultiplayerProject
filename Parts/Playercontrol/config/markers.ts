/**
 * Marker layout in map space.
 * Map space: x and y both 0..1 over the map area (x = width, y = height).
 * The display letterboxes the map at MAP_ASPECT, so markers stay square on screen.
 */

/**
 * Marker dictionary used by the display, SVG tool and detector: OpenCV DICT_4X4 codes 0-3 only
 * (registered in packages/shared/src/aruco.ts). 4x4 bits = 6x6 cells, so cells are big and survive motion blur.
 */
export const MARKER_DICTIONARY = 'DICT_4X4_0_3';
export const MARKER_CODES: readonly (readonly [number, number])[] = [[181, 50], [15, 154], [51, 45], [153, 70]];

/** Accept a marker only if fewer than this many of its 16 bits are wrong. Codes differ by >= 7 bits incl. rotations. */
export const MAX_HAMMING = 3;

/**
 * Adaptive-threshold window sizes tried in order until all markers are found.
 * Small = best for far/small markers; large = survives motion blur (measured: 16px blur at 640px width).
 */
export const THRESHOLD_KERNELS: readonly number[] = [3, 8];

/** Map width / height. */
export const MAP_ASPECT = 16 / 9;

/** Side of the black marker square, as a fraction of map height. */
export const MARKER_SIZE = 0.26;

/** White quiet zone around the black square, as a fraction of map height (fills up to the map edge). */
export const MARKER_QUIET = 0.04;

export type Point = { x: number; y: number };

export type MarkerDef = {
  id: number;
  /** Corners of the black square in map space: top-left, top-right, bottom-right, bottom-left. */
  corners: [Point, Point, Point, Point];
};

/** Build corners for a square marker whose top-left black corner is at (left, top), in map-height units. */
function square(id: number, left: number, top: number): MarkerDef {
  const s = MARKER_SIZE;
  const x = (h: number) => h / MAP_ASPECT; // height units -> normalized x
  return {
    id,
    corners: [
      { x: x(left), y: top },
      { x: x(left + s), y: top },
      { x: x(left + s), y: top + s },
      { x: x(left), y: top + s },
    ],
  };
}

const q = MARKER_QUIET;
const far = MAP_ASPECT - q - MARKER_SIZE; // left edge of right-hand markers, in height units
const low = 1 - q - MARKER_SIZE;

/** The 4 corner markers: IDs 0..3 = top-left, top-right, bottom-right, bottom-left. */
export const MARKERS: readonly MarkerDef[] = [
  square(0, q, q),
  square(1, far, q),
  square(2, far, low),
  square(3, q, low),
];
