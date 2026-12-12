import type { Vec } from '../game/PlayerMotion';
import { session } from '../game/session';
import { WORLD_H, WORLD_W } from '../render/Environment';
import type { TargetSource } from './TargetSource';

/** No message from the phone for this long = signal lost (character waits, shows "point at the screen"). */
const STALE_MS = 300;

/**
 * Input from a phone pointing at the ArUco markers on the big screen.
 *
 * The phone works out WHERE ON THE SCREEN it is pointing and sends that here
 * (e.g. over Socket.IO), as normalised coordinates:
 *   nx, ny in 0..1, (0, 0) = top-left of the game, (1, 1) = bottom-right.
 * Call `push()` for every message (~20 per second is plenty) and `lost()` when the
 * phone can't see the markers. Smoothing, speed, walking around obstacles and
 * animation are all done by the game: just send the raw point.
 */
export class PhoneSource implements TargetSource {
  private point: Vec | null = null;
  private lastMs = -Infinity;

  push(nx: number, ny: number) {
    if (!Number.isFinite(nx) || !Number.isFinite(ny)) return;
    this.point = { x: clamp01(nx) * WORLD_W, y: clamp01(ny) * WORLD_H };
    this.lastMs = performance.now();
  }

  lost() {
    this.point = null;
  }

  sample(): Vec | null {
    if (!this.point || performance.now() - this.lastMs > STALE_MS) return null;
    return this.point;
  }
}

/**
 * Add a phone player to the game (they appear in the current scene, lobby or world).
 * Returns their id (for leavePlayer) and the PhoneSource to feed with push()/lost().
 */
export function joinPhonePlayer(name: string): { id: string; source: PhoneSource } {
  const source = new PhoneSource();
  const id = `${name}-${Math.random().toString(36).slice(2, 8)}`;
  session.joinQueue.push({ id, name, source });
  return { id, source };
}

/** Remove a player (phone disconnected). */
export function leavePlayer(id: string) {
  session.leaveQueue.push(id);
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
