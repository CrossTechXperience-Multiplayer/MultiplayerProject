import { MAP_ASPECT, MARKERS, MARKER_QUIET, MARKER_SIZE, markerBits, type PlayerState } from '@playercontrol/shared';

export type Rect = { x: number; y: number; w: number; h: number };

/** Largest MAP_ASPECT rectangle centred in W x H (letterboxed). */
export function mapRect(W: number, H: number): Rect {
  const w = Math.min(W, H * MAP_ASPECT), h = w / MAP_ASPECT;
  return { x: (W - w) / 2, y: (H - h) / 2, w, h };
}

const toPx = (r: Rect, x: number, y: number) => ({ x: r.x + x * r.w, y: r.y + y * r.h });

/** Draw the 4 markers with their white quiet zones, snapped to whole pixels for crisp edges. */
export function drawMarkers(ctx: CanvasRenderingContext2D, r: Rect): void {
  const q = MARKER_QUIET * r.h;
  for (const m of MARKERS) {
    const tl = toPx(r, m.corners[0].x, m.corners[0].y);
    const size = MARKER_SIZE * r.h;
    ctx.fillStyle = '#fff';
    ctx.fillRect(Math.floor(tl.x - q), Math.floor(tl.y - q), Math.ceil(size + 2 * q), Math.ceil(size + 2 * q));
    const bits = markerBits(m.id), n = bits.length;
    const edge = (i: number) => Math.round((i * size) / n);
    ctx.fillStyle = '#000';
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++)
        if (!bits[y]![x]) {
          const x0 = Math.round(tl.x) + edge(x), y0 = Math.round(tl.y) + edge(y);
          ctx.fillRect(x0, y0, Math.round(tl.x) + edge(x + 1) - x0, Math.round(tl.y) + edge(y + 1) - y0);
        }
  }
}

export function drawGrid(ctx: CanvasRenderingContext2D, r: Rect): void {
  ctx.strokeStyle = '#ffffff22';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let i = 1; i < 10; i++) {
    ctx.moveTo(r.x + (i / 10) * r.w, r.y); ctx.lineTo(r.x + (i / 10) * r.w, r.y + r.h);
    ctx.moveTo(r.x, r.y + (i / 10) * r.h); ctx.lineTo(r.x + r.w, r.y + (i / 10) * r.h);
  }
  ctx.stroke();
}

/** Accuracy targets (map space) for measuring aim error. */
export const TARGETS = [0.25, 0.5, 0.75].flatMap((y) => [0.25, 0.5, 0.75].map((x) => ({ x, y })));

export function drawTargets(ctx: CanvasRenderingContext2D, r: Rect): void {
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 2;
  for (const t of TARGETS) {
    const p = toPx(r, t.x, t.y), s = r.h * 0.03;
    ctx.beginPath();
    ctx.arc(p.x, p.y, s, 0, Math.PI * 2);
    ctx.moveTo(p.x - s * 1.5, p.y); ctx.lineTo(p.x + s * 1.5, p.y);
    ctx.moveTo(p.x, p.y - s * 1.5); ctx.lineTo(p.x, p.y + s * 1.5);
    ctx.stroke();
  }
}

/** Distance from p to the nearest target, in map heights. */
export function targetError(p: { x: number; y: number }): number {
  return Math.min(...TARGETS.map((t) => Math.hypot((p.x - t.x) * MAP_ASPECT, p.y - t.y)));
}

/** Dots with white outline and name. Faded when conf = 0 (no aim / disconnected). */
export function drawPlayers(ctx: CanvasRenderingContext2D, r: Rect, players: PlayerState[]): void {
  const rad = r.h * 0.022;
  ctx.font = `600 ${Math.round(r.h * 0.025)}px system-ui`;
  ctx.textAlign = 'center';
  for (const pl of players) {
    const p = toPx(r, pl.x, pl.y);
    ctx.globalAlpha = pl.conf > 0 ? 1 : 0.35;
    ctx.beginPath();
    ctx.arc(p.x, p.y, rad, 0, Math.PI * 2);
    ctx.fillStyle = pl.color;
    ctx.fill();
    ctx.lineWidth = rad * 0.25;
    ctx.strokeStyle = '#fff';
    ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.fillText(pl.name, p.x, p.y - rad * 1.5);
  }
  ctx.globalAlpha = 1;
}
