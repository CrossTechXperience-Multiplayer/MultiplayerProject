import type { Vec } from './motion.ts';

/**
 * The red leave field on the lobby floor (world px, at the left edge, between the two left markers).
 * Feet inside for `seconds` = the player leaves the game. Clear of the markers' keep-out zones.
 */
export const LEAVE = { x: 50, y: 470, w: 280, h: 280, seconds: 3 };

/** Are these feet (world px) on the leave field? */
export function onLeaveField(p: Vec): boolean {
  return p.x >= LEAVE.x && p.x <= LEAVE.x + LEAVE.w && p.y >= LEAVE.y && p.y <= LEAVE.y + LEAVE.h;
}
