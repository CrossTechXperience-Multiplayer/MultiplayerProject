import type { TrackResult } from './tracker.ts';

/** Draw the analysed area and detected marker outlines/IDs over the video (video uses object-fit: cover). */
export function drawOverlay(canvas: HTMLCanvasElement, r: TrackResult | null): void {
  const dpr = window.devicePixelRatio || 1;
  const W = canvas.clientWidth * dpr, H = canvas.clientHeight * dpr;
  if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, W, H);
  if (!r) return;
  const s = Math.max(W / r.width, H / r.height);
  const ox = (W - r.width * s) / 2, oy = (H - r.height * s) / 2;
  ctx.lineWidth = 3 * dpr;
  ctx.font = `${16 * dpr}px system-ui`;
  const reg = r.detection.region;
  ctx.strokeStyle = r.detection.mode === 'roi' ? '#0ff' : '#888';
  ctx.setLineDash([8 * dpr, 6 * dpr]);
  ctx.strokeRect(ox + reg.x * s, oy + reg.y * s, reg.w * s, reg.h * s);
  ctx.setLineDash([]);
  for (const m of r.markers) {
    ctx.strokeStyle = '#0f0';
    ctx.beginPath();
    m.corners.forEach((c, i) => (i ? ctx.lineTo : ctx.moveTo).call(ctx, ox + c.x * s, oy + c.y * s));
    ctx.closePath();
    ctx.stroke();
    const c0 = m.corners[0]!;
    ctx.fillStyle = '#f0f'; // corner 0 = marker's top-left
    ctx.fillRect(ox + c0.x * s - 4 * dpr, oy + c0.y * s - 4 * dpr, 8 * dpr, 8 * dpr);
    ctx.fillStyle = '#0f0';
    ctx.fillText(`#${m.id}`, ox + c0.x * s + 6 * dpr, oy + c0.y * s - 6 * dpr);
  }
}
