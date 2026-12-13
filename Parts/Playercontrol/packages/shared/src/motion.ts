/**
 * Character movement (from Parts/PlayerMovement `game/PlayerMotion.ts`). Pure logic, no Phaser.
 * Works in world units: 1 unit = 1 px of the WORLD_W x WORLD_H map (map space x * WORLD_W, y * WORLD_H).
 * The server runs this; the display only renders the result.
 * Change from the original: no One Euro filter here, the phone already smooths the aim.
 */
import { MAP_ASPECT, MARKERS, MARKER_QUIET } from '../../../config/markers.ts';

export const WORLD_H = 1080;
export const WORLD_W = Math.round(WORLD_H * MAP_ASPECT);

/** Camera angle of the 3/4 view. squash: how round a floor circle looks (1 = from above). */
export const VIEW = { squash: 0.62 };

export type Vec = { x: number; y: number };
export type Bounds = { minX: number; maxX: number; minY: number; maxY: number };

/** Tuning knobs (world units, seconds). maxSpeed and acceleration can be set from .env. */
export type MotionParams = {
  maxSpeed: number; // units per second
  acceleration: number; // how fast velocity catches up to desired velocity (higher = snappier)
  slowRadius: number; // start slowing down this far from the target
  arriveRadius: number; // close enough: stop
  restartRadius: number; // must be this far away to start walking again (prevents twitching)
  separationRadius: number; // characters closer than this push each other apart
  separationForce: number;
};

export const MOTION: MotionParams = {
  maxSpeed: 380,
  acceleration: 9,
  slowRadius: 170,
  arriveRadius: 12,
  restartRadius: 28,
  separationRadius: 64,
  separationForce: 520,
};

/** Speed (units/s) above which a character counts as walking (for the animation). */
export const WALK_THRESHOLD = 25;

/** Feet stay inside this area: room above for the sprite and name, a small margin elsewhere. */
export const WALK_BOUNDS: Bounds = { minX: 40, maxX: WORLD_W - 40, minY: 150, maxY: WORLD_H - 20 };

/**
 * Space a character takes on screen around its feet (world units), matching the display's CharacterView:
 * colour ring half-width / below the feet, and sprite + name tag above the feet.
 */
export const CHARACTER_BOX = { halfW: 48, below: 16, above: 160 };

/**
 * Areas the feet may not enter, so no part of a character is ever hidden under a marker
 * (marker + white quiet zone, grown by CHARACTER_BOX).
 */
export const MARKER_KEEPOUT: readonly Bounds[] = MARKERS.map((m) => {
  const q = MARKER_QUIET * WORLD_H;
  const xs = m.corners.map((c) => c.x * WORLD_W), ys = m.corners.map((c) => c.y * WORLD_H);
  return {
    minX: Math.min(...xs) - q - CHARACTER_BOX.halfW,
    maxX: Math.max(...xs) + q + CHARACTER_BOX.halfW,
    minY: Math.min(...ys) - q - CHARACTER_BOX.below,
    maxY: Math.max(...ys) + q + CHARACTER_BOX.above,
  };
});

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));
const inside = (p: Vec, r: Bounds) => p.x > r.minX && p.x < r.maxX && p.y > r.minY && p.y < r.maxY;

/**
 * Move p to the nearest point outside every keep-out area that is still inside bounds.
 * Returns which axis was pushed ('x' | 'y'), or null when p was already free.
 */
export function pushOutside(p: Vec, keepout: readonly Bounds[], bounds: Bounds): 'x' | 'y' | null {
  let axis: 'x' | 'y' | null = null;
  for (const r of keepout) {
    if (!inside(p, r)) continue;
    const exits = [
      { axis: 'x' as const, v: r.minX, d: p.x - r.minX, ok: r.minX >= bounds.minX },
      { axis: 'x' as const, v: r.maxX, d: r.maxX - p.x, ok: r.maxX <= bounds.maxX },
      { axis: 'y' as const, v: r.minY, d: p.y - r.minY, ok: r.minY >= bounds.minY },
      { axis: 'y' as const, v: r.maxY, d: r.maxY - p.y, ok: r.maxY <= bounds.maxY },
    ].filter((e) => e.ok);
    const best = exits.sort((a, b) => a.d - b.d)[0];
    if (!best) continue;
    p[best.axis] = best.v;
    axis = best.axis;
  }
  return axis;
}

/**
 * A round obstacle on the floor (bush, tree). Feet stay outside its footprint: an ellipse r wide and
 * r * VIEW.squash tall on screen (a circle of radius r on the floor).
 */
export type FloorCircle = { x: number; y: number; r: number };

/**
 * Move p out of every circle it is inside, to the nearest edge (measured on the floor).
 * Returns the outward normal (floor space, unit) of the last push, or null when p was already free.
 */
export function pushOutOfCircles(p: Vec, circles: readonly FloorCircle[]): Vec | null {
  let normal: Vec | null = null;
  for (const c of circles) {
    let nx = p.x - c.x, ny = (p.y - c.y) / VIEW.squash;
    const d = Math.hypot(nx, ny);
    if (d >= c.r) continue;
    if (d < 1e-6) { nx = 0; ny = 1; } else { nx /= d; ny /= d; } // dead centre: step out towards the viewer
    p.x = c.x + nx * c.r;
    p.y = c.y + ny * c.r * VIEW.squash;
    normal = { x: nx, y: ny };
  }
  return normal;
}

export class PlayerMotion {
  pos: Vec;
  vel: Vec = { x: 0, y: 0 };
  /** Point the character walks towards. */
  target: Vec;
  private arrived = true;
  /** Outward normal (floor space) of the bush we touched last step, to steer round it. */
  private contact: Vec | null = null;

  constructor(x: number, y: number, public params: MotionParams = MOTION) {
    this.pos = { x, y };
    this.target = { x, y };
  }

  /** Areas the character cannot enter (it slides along their edges). The target is moved out of them too. */
  keepout: readonly Bounds[] = [];
  /** Round obstacles (bushes) the character walks around. The target is moved out of them too. */
  obstacles: readonly FloorCircle[] = [];

  setTarget(x: number, y: number, bounds: Bounds = WALK_BOUNDS): void {
    this.target = { x: clamp(x, bounds.minX, bounds.maxX), y: clamp(y, bounds.minY, bounds.maxY) };
    pushOutside(this.target, this.keepout, bounds);
    pushOutOfCircles(this.target, this.obstacles);
  }

  /** Jump somewhere instantly (phase change), standing still. */
  teleport(x: number, y: number): void {
    this.pos = { x, y };
    this.target = { x, y };
    this.vel = { x: 0, y: 0 };
    this.arrived = true;
  }

  /** Stop where we are (e.g. the aim went stale). */
  halt(): void {
    this.target = { ...this.pos };
  }

  get speed(): number {
    return Math.hypot(this.vel.x, this.vel.y);
  }

  /**
   * @param dt seconds since last step
   * @param push extra velocity from neighbours (separation)
   */
  update(dt: number, push: Vec, bounds: Bounds): void {
    const P = this.params;
    const dx = this.target.x - this.pos.x;
    const dy = this.target.y - this.pos.y;
    const dist = Math.hypot(dx, dy);

    // Hysteresis dead zone: stop when close, only restart when clearly further away.
    if (this.arrived && dist > P.restartRadius) this.arrived = false;
    if (!this.arrived && dist < P.arriveRadius) this.arrived = true;

    let desiredX = push.x;
    let desiredY = push.y;
    if (!this.arrived && dist > 0) {
      // "Arrive" steering: full speed far away, ease out near the target.
      const speed = P.maxSpeed * Math.min(1, dist / P.slowRadius);
      desiredX += (dx / dist) * speed;
      desiredY += (dy / dist) * speed;
    }

    // Pressing into a bush? Slide along it; if that leaves (almost) nothing, e.g. aiming straight through it,
    // go round it on the side the target is on, at full desired speed.
    if (this.contact) {
      const n = this.contact, dy = desiredY / VIEW.squash, len = Math.hypot(desiredX, dy);
      const into = desiredX * n.x + dy * n.y;
      if (into < 0 && len > 0) {
        let sx = desiredX - into * n.x, sy = dy - into * n.y;
        if (Math.hypot(sx, sy) < 0.35 * len) {
          const tx = -n.y, ty = n.x; // tangent
          const side = (this.target.x - this.pos.x) * tx + ((this.target.y - this.pos.y) / VIEW.squash) * ty >= 0 ? 1 : -1;
          sx = tx * side * len;
          sy = ty * side * len;
        }
        desiredX = sx;
        desiredY = sy * VIEW.squash;
      }
    }

    // Frame-rate independent ease towards desired velocity.
    const k = 1 - Math.exp(-P.acceleration * dt);
    this.vel.x += (desiredX - this.vel.x) * k;
    this.vel.y += (desiredY - this.vel.y) * k;

    this.pos.x = clamp(this.pos.x + this.vel.x * dt, bounds.minX, bounds.maxX);
    this.pos.y = clamp(this.pos.y + this.vel.y * dt, bounds.minY, bounds.maxY);

    // Keep-out areas: step back to the edge and drop the velocity into it, so the character slides along.
    const hit = pushOutside(this.pos, this.keepout, bounds);
    if (hit) this.vel[hit] = 0;

    // Round obstacles: step out to the edge and drop the velocity into it (in floor space), so the character slides round.
    const n = pushOutOfCircles(this.pos, this.obstacles);
    this.contact = n;
    if (n) {
      const vy = this.vel.y / VIEW.squash;
      const into = this.vel.x * n.x + vy * n.y;
      if (into < 0) {
        this.vel.x -= into * n.x;
        this.vel.y = (vy - into * n.y) * VIEW.squash;
      }
      this.pos.x = clamp(this.pos.x, bounds.minX, bounds.maxX);
      this.pos.y = clamp(this.pos.y, bounds.minY, bounds.maxY);
    }
  }
}

/** Soft push between characters so a crowd spreads out instead of stacking. */
export function separation(self: PlayerMotion, all: readonly PlayerMotion[]): Vec {
  const { separationRadius: R, separationForce: F } = self.params;
  const push = { x: 0, y: 0 };
  for (const other of all) {
    if (other === self) continue;
    let dx = self.pos.x - other.pos.x;
    let dy = (self.pos.y - other.pos.y) / VIEW.squash; // vertical distance looks shorter on screen, so weigh it more
    let d = Math.hypot(dx, dy);
    if (d >= R) continue;
    if (d < 0.01) {
      // exactly on top of each other: nudge in a random direction
      dx = Math.random() - 0.5;
      dy = Math.random() - 0.5;
      d = Math.hypot(dx, dy);
    }
    const strength = (1 - d / R) * F;
    push.x += (dx / d) * strength;
    push.y += (dy / d) * strength;
  }
  return push;
}
