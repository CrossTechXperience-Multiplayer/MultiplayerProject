import type { PlayerMotion } from './PlayerMotion';

/** Solid footprint of a prop on the floor (ellipse, because of the 3/4 view). */
export interface Obstacle {
  x: number;
  y: number;
  rx: number;
  ry: number;
}

/**
 * Pushes a character out of any obstacle it walked into and makes it
 * slide around the edge towards its target instead of getting stuck.
 */
export function resolveObstacles(m: PlayerMotion, obstacles: Obstacle[]) {
  for (const o of obstacles) {
    const nx = (m.pos.x - o.x) / o.rx;
    const ny = (m.pos.y - o.y) / o.ry;
    const d = Math.hypot(nx, ny);
    if (d >= 1) continue;

    // Put the feet back on the edge of the ellipse.
    const safe = d > 1e-4 ? d : 1;
    const ex = d > 1e-4 ? nx : 0;
    const ey = d > 1e-4 ? ny : 1;
    m.pos.x = o.x + (ex / safe) * o.rx;
    m.pos.y = o.y + (ey / safe) * o.ry;

    // Surface normal of the ellipse at that point.
    let normX = ex / o.rx;
    let normY = ey / o.ry;
    const len = Math.hypot(normX, normY) || 1;
    normX /= len;
    normY /= len;

    // Cancel velocity going into the obstacle.
    const vn = m.vel.x * normX + m.vel.y * normY;
    if (vn < 0) {
      m.vel.x -= normX * vn;
      m.vel.y -= normY * vn;
    }

    // Nudge along the edge, on the side of the target, so we walk around it.
    let tx = -normY;
    let ty = normX;
    if (tx * (m.target.x - m.pos.x) + ty * (m.target.y - m.pos.y) < 0) {
      tx = -tx;
      ty = -ty;
    }
    m.vel.x += tx * 40;
    m.vel.y += ty * 40;
  }
}
