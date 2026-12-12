import type { Vec } from '../game/PlayerMotion';
import { session } from '../game/session';

/**
 * Anything that tells a character "go here".
 * Phones (input/PhoneSource.ts) and, for testing on a PC, the mouse.
 * `sample()` returns a world position, or null when there is no signal right now.
 */
export interface TargetSource {
  sample(nowMs: number): Vec | null;
}

/** Real phones will send ~20 samples/sec, so we fake the same rate. */
export const SAMPLE_HZ = 20;

const gaussian = () => {
  // Box–Muller: realistic-looking hand shake
  const u = 1 - Math.random();
  const v = Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
};

/** Shared "fake phone problems" so we can test the smoothing before the real ArUco input exists. */
export const SIM = {
  jitterPx: 0, // std deviation of hand shake
  dropouts: false, // randomly lose the signal (glare, marker out of view)
};

class Impairments {
  private dropUntil = 0;
  apply(p: Vec, nowMs: number): Vec | null {
    if (SIM.dropouts) {
      if (nowMs < this.dropUntil) return null;
      if (Math.random() < 0.012) {
        this.dropUntil = nowMs + 300 + Math.random() * 1200;
        return null;
      }
    }
    if (SIM.jitterPx > 0) {
      return { x: p.x + gaussian() * SIM.jitterPx, y: p.y + gaussian() * SIM.jitterPx };
    }
    return p;
  }
}

/** Mouse = stand-in for the phone pointer. */
export class MouseSource implements TargetSource {
  private impair = new Impairments();
  sample(nowMs: number) {
    const p = session.pointer;
    return p.inside ? this.impair.apply({ x: p.x, y: p.y }, nowMs) : null;
  }
}
