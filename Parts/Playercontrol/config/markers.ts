/**
 * Marker layout in map space.
 * Map space: x and y both 0..1 over the map area (x = width, y = height).
 * The display letterboxes the map at MAP_ASPECT, so markers stay square on screen.
 */

/** js-aruco2 dictionary; the display, SVG tool and detector all use this. */
export const MARKER_DICTIONARY = 'ARUCO_MIP_36h12';

/** Accept a marker only if fewer than this many of its 36 bits are wrong (library default 12 is too loose). */
export const MAX_HAMMING = 4;

/** Map width / height. */
export const MAP_ASPECT = 16 / 9;

/** Side of the black marker square, as a fraction of map height. */
export const MARKER_SIZE = 0.2;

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
