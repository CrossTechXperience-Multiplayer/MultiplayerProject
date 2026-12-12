import type { Vec } from '../game/PlayerMotion';
import { session, type Bounds } from '../game/session';

/**
 * Anything that tells a character "go here".
 * Now: mouse and bots. Later: a phone pointing at ArUco markers (via Socket.IO).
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

/** Fake visitor that wanders around (to test crowds and separation). */
export class BotSource implements TargetSource {
  private goal: Vec = { x: 0, y: 0 };
  private goalPoi: Vec | null = null; // the point of interest we're walking to, if any
  private nextGoalAt = 0;
  private impair = new Impairments();
  private lastBounds: Bounds | null = null;

  sample(nowMs: number) {
    if (session.bounds !== this.lastBounds) {
      // New scene: pick a fresh goal right away.
      this.lastBounds = session.bounds;
      this.nextGoalAt = 0;
    }
    // Our target is gone (e.g. someone else popped that balloon): look for another one soon.
    if (this.goalPoi && !session.pois.includes(this.goalPoi)) {
      this.goalPoi = null;
      this.nextGoalAt = Math.min(this.nextGoalAt, nowMs + 250 + Math.random() * 400);
    }
    if (nowMs > this.nextGoalAt) {
      const pois = session.pois;
      // Sometimes walk to a point of interest (a portal, a balloon), otherwise wander.
      if (pois.length && Math.random() < session.poiChance) {
        this.goalPoi = pois[(Math.random() * pois.length) | 0];
        this.goal = jitterAround(this.goalPoi, 20);
      } else {
        this.goalPoi = null;
        this.goal = this.randomPoint();
      }
      this.nextGoalAt = nowMs + 2500 + Math.random() * 4000;
    }
    return this.impair.apply(this.goal, nowMs);
  }

  private randomPoint(): Vec {
    const b = session.bounds;
    return { x: b.minX + Math.random() * (b.maxX - b.minX), y: b.minY + Math.random() * (b.maxY - b.minY) };
  }
}

const jitterAround = (p: Vec, r: number): Vec => ({ x: p.x + (Math.random() - 0.5) * r, y: p.y + (Math.random() - 0.5) * r });
