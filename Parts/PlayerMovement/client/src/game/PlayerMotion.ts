import { OneEuro2D } from './OneEuroFilter';
import { VIEW } from './view';

/**
 * Pure movement logic: no Phaser in here.
 * Positions are world units (1 unit = 1 px of the 1920x1080 world).
 * If we ever move to 3D, this file stays the same, only the renderer changes.
 */

export interface Vec {
  x: number;
  y: number;
}

/** Tuning knobs, tweak these live to change the feel. */
export const MOTION = {
  maxSpeed: 380, // units per second
  acceleration: 9, // how fast velocity catches up to desired velocity (higher = snappier)
  slowRadius: 170, // start slowing down this far from the target
  arriveRadius: 12, // close enough: stop
  restartRadius: 28, // must be this far away to start walking again (prevents twitching)
  lostSignalMs: 450, // no input for this long = "signal lost"
  separationRadius: 64, // characters closer than this push each other apart
  separationForce: 520,
  walkThreshold: 25, // speed above which we play the walk animation
};

export type MotionState = 'idle' | 'walk';

export class PlayerMotion {
  pos: Vec;
  vel: Vec = { x: 0, y: 0 };
  /** Smoothed target the character walks towards. */
  target: Vec;
  /** Last raw input, for debug drawing. */
  rawTarget: Vec | null = null;
  private lastInputMs = -Infinity;
  private arrived = true;
  private filter = new OneEuro2D(1.0, 0.006);

  constructor(x: number, y: number) {
    this.pos = { x, y };
    this.target = { x, y };
  }

  /** Feed a pointing sample (from mouse now, from the phone later). */
  setTarget(x: number, y: number, nowMs: number) {
    if (this.signalLost(nowMs)) this.filter.reset(); // fresh start after a dropout, no lag
    this.rawTarget = { x, y };
    this.target = this.filter.filter(x, y, nowMs / 1000);
    this.lastInputMs = nowMs;
  }

  /** Jump somewhere instantly (scene change). */
  teleport(x: number, y: number) {
    this.pos = { x, y };
    this.target = { x, y };
    this.vel = { x: 0, y: 0 };
    this.arrived = true;
    this.filter.reset();
  }

  signalLost(nowMs: number) {
    return nowMs - this.lastInputMs > MOTION.lostSignalMs;
  }

  get speed() {
    return Math.hypot(this.vel.x, this.vel.y);
  }

  get state(): MotionState {
    return this.speed > MOTION.walkThreshold ? 'walk' : 'idle';
  }

  /**
   * @param dt seconds since last frame
   * @param push extra velocity from neighbours (separation)
   * @param bounds walkable rectangle
   */
  update(dt: number, push: Vec, bounds: { minX: number; maxX: number; minY: number; maxY: number }) {
    const dx = this.target.x - this.pos.x;
    const dy = this.target.y - this.pos.y;
    const dist = Math.hypot(dx, dy);

    // Hysteresis dead zone: stop when close, only restart when clearly further away.
    if (this.arrived && dist > MOTION.restartRadius) this.arrived = false;
    if (!this.arrived && dist < MOTION.arriveRadius) this.arrived = true;

    let desiredX = 0;
    let desiredY = 0;
    if (!this.arrived && dist > 0) {
      // "Arrive" steering: full speed far away, ease out near the target.
      const speed = MOTION.maxSpeed * Math.min(1, dist / MOTION.slowRadius);
      desiredX = (dx / dist) * speed;
      desiredY = (dy / dist) * speed;
    }
    desiredX += push.x;
    desiredY += push.y;

    // Frame-rate independent ease towards desired velocity.
    const k = 1 - Math.exp(-MOTION.acceleration * dt);
    this.vel.x += (desiredX - this.vel.x) * k;
    this.vel.y += (desiredY - this.vel.y) * k;

    this.pos.x = clamp(this.pos.x + this.vel.x * dt, bounds.minX, bounds.maxX);
    this.pos.y = clamp(this.pos.y + this.vel.y * dt, bounds.minY, bounds.maxY);
  }
}

/** Soft push between characters so a crowd spreads out instead of stacking. */
export function separation(self: PlayerMotion, all: PlayerMotion[]): Vec {
  const push = { x: 0, y: 0 };
  for (const other of all) {
    if (other === self) continue;
    let dx = self.pos.x - other.pos.x;
    let dy = (self.pos.y - other.pos.y) / VIEW.squash; // vertical distance looks shorter on screen, so weigh it more
    let d = Math.hypot(dx, dy);
    if (d >= MOTION.separationRadius) continue;
    if (d < 0.01) {
      // exactly on top of each other: nudge in a random direction
      dx = Math.random() - 0.5;
      dy = Math.random() - 0.5;
      d = Math.hypot(dx, dy);
    }
    const strength = (1 - d / MOTION.separationRadius) * MOTION.separationForce;
    push.x += (dx / d) * strength;
    push.y += (dy / d) * strength;
  }
  return push;
}

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));
