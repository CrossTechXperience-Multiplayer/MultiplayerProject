import type { FeelKind, StatusMsg } from '@playercontrol/shared';

/**
 * Phone vibration, so players feel the game without looking down (the phone screen is dark while playing).
 * Android Chrome only; elsewhere `navigator.vibrate` is missing and this does nothing.
 */
export type BuzzKind = FeelKind | 'tick' | 'go' | 'lost';

/** Vibration patterns in ms: on, off, on, ... */
export const PATTERNS: Record<BuzzKind, number[]> = {
  pop: [70], // short taps (< ~50 ms) are barely felt on many phones
  gold: [90, 50, 90, 50, 120],
  crown: [80, 60, 80, 60, 220],
  uncrown: [60, 120, 60],
  stun: [400],
  tick: [40],
  go: [250],
  lost: [40, 80, 40],
};

let enabled = true;
/** Debug switch: vibration on/off. */
export function setHaptics(on: boolean): void { enabled = on; }

export function buzz(kind: BuzzKind): void {
  if (enabled) navigator.vibrate?.(PATTERNS[kind]);
}

/**
 * Buzzes from the phone's own status (2/s): a tick per countdown second and "go" when the round starts,
 * a tick per second on the leave field.
 */
export function statusBuzz(prev: StatusMsg | null, next: StatusMsg): BuzzKind | null {
  if (next.leaving !== null) return next.leaving !== prev?.leaving ? 'tick' : null;
  if (next.phase === 'play' && prev?.phase === 'countdown') return 'go';
  if (next.phase === 'countdown' && next.timeLeft !== null && next.timeLeft > 0 && next.timeLeft !== prev?.timeLeft) return 'tick';
  return null;
}

/**
 * Tracking lost/found, debounced: lost only after `delayMs` without aim (the gyro already bridges short gaps),
 * so a glitch doesn't flicker. `update` returns 'lost' or 'found' on a change, else null.
 * Before the first aim it reports lost without asking for a buzz (`seenAim` false).
 */
export class LostTracking {
  lost = true;
  seenAim = false;
  private since: number | null = null;

  constructor(private delayMs = 400) {}

  update(hasAim: boolean, now: number): 'lost' | 'found' | null {
    if (hasAim) {
      this.since = null;
      this.seenAim = true;
      if (!this.lost) return null;
      this.lost = false;
      return 'found';
    }
    if (this.lost) return null;
    this.since ??= now;
    if (now - this.since < this.delayMs) return null;
    this.lost = true;
    return 'lost';
  }
}
