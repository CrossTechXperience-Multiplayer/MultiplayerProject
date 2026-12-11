import type { Point } from '../../../config/markers.ts';

/** 3x3 homography, row-major, h[8] = 1. */
export type Homography = number[];

/** Similarity transform that moves points to centroid 0 and mean distance sqrt(2) (Hartley normalization). */
function normalizer(pts: readonly Point[]): Homography {
  let cx = 0, cy = 0;
  for (const p of pts) { cx += p.x; cy += p.y; }
  cx /= pts.length; cy /= pts.length;
  let d = 0;
  for (const p of pts) d += Math.hypot(p.x - cx, p.y - cy);
  d /= pts.length;
  const s = d > 0 ? Math.SQRT2 / d : 1;
  return [s, 0, -s * cx, 0, s, -s * cy, 0, 0, 1];
}

function mul(a: Homography, b: Homography): Homography {
  const r = new Array<number>(9);
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 3; j++)
      r[i * 3 + j] = a[i * 3]! * b[j]! + a[i * 3 + 1]! * b[3 + j]! + a[i * 3 + 2]! * b[6 + j]!;
  return r;
}

/** Inverse of a 3x3 matrix, or null if singular. */
export function invert(m: Homography): Homography | null {
  const [a, b, c, d, e, f, g, h, i] = m as [number, number, number, number, number, number, number, number, number];
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-12) return null;
  const k = 1 / det;
  return [
    A * k, -(b * i - c * h) * k, (b * f - c * e) * k,
    B * k, (a * i - c * g) * k, -(a * f - c * d) * k,
    C * k, -(a * h - b * g) * k, (a * e - b * d) * k,
  ];
}

/** Solve A x = b (n x n) with Gaussian elimination and partial pivoting. Returns null if singular. */
function solve(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(A[r]![c]!) > Math.abs(A[p]![c]!)) p = r;
    if (Math.abs(A[p]![c]!) < 1e-12) return null;
    [A[c], A[p]] = [A[p]!, A[c]!];
    [b[c], b[p]] = [b[p]!, b[c]!];
    for (let r = c + 1; r < n; r++) {
      const f = A[r]![c]! / A[c]![c]!;
      for (let k = c; k < n; k++) A[r]![k]! -= f * A[c]![k]!;
      b[r]! -= f * b[c]!;
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = b[r]!;
    for (let k = r + 1; k < n; k++) s -= A[r]![k]! * x[k]!;
    x[r] = s / A[r]![r]!;
  }
  return x;
}

/**
 * Homography H with H * src ≈ dst, from >= 4 point pairs.
 * Normalized DLT with h33 = 1; least squares (normal equations) when more than 4 pairs.
 * Returns null for degenerate input (e.g. collinear points).
 */
export function computeHomography(src: readonly Point[], dst: readonly Point[]): Homography | null {
  if (src.length !== dst.length || src.length < 4) return null;
  const Ts = normalizer(src), Td = normalizer(dst);
  const ns = src.map((p) => apply(Ts, p));
  const nd = dst.map((p) => apply(Td, p));

  // Each pair gives 2 rows of A h = b, with h = [h0..h7].
  const AtA = Array.from({ length: 8 }, () => new Array<number>(8).fill(0));
  const Atb = new Array<number>(8).fill(0);
  const addRow = (row: number[], rhs: number) => {
    for (let i = 0; i < 8; i++) {
      Atb[i]! += row[i]! * rhs;
      for (let j = 0; j < 8; j++) AtA[i]![j]! += row[i]! * row[j]!;
    }
  };
  for (let k = 0; k < ns.length; k++) {
    const { x, y } = ns[k]!, { x: u, y: v } = nd[k]!;
    addRow([x, y, 1, 0, 0, 0, -u * x, -u * y], u);
    addRow([0, 0, 0, x, y, 1, -v * x, -v * y], v);
  }
  const h = solve(AtA, Atb);
  if (!h) return null;
  const Tdi = invert(Td);
  if (!Tdi) return null;
  const H = mul(Tdi, mul([...h, 1], Ts));
  const s = H[8]!;
  if (Math.abs(s) < 1e-12) return null;
  return H.map((v) => v / s);
}

/** Map a point through H. Returns NaN coordinates if the point maps to infinity. */
export function apply(H: Homography, p: Point): Point {
  const w = H[6]! * p.x + H[7]! * p.y + H[8]!;
  return {
    x: (H[0]! * p.x + H[1]! * p.y + H[2]!) / w,
    y: (H[3]! * p.x + H[4]! * p.y + H[5]!) / w,
  };
}
