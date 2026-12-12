import type { TargetSource } from '../input/TargetSource';
import type { PlayerMotion, Vec } from './PlayerMotion';

export interface Bounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface PlayerState {
  id: string;
  name: string;
  color: number;
  /** sprite id from game/skins.ts; none = code-drawn traveller */
  skin?: string;
  motion: PlayerMotion;
  source: TargetSource;
  isBot: boolean;
}

/**
 * State that survives scene changes (lobby → world → lobby).
 * Later the server owns the player list; this becomes a mirror of it.
 */
export const session = {
  players: [] as PlayerState[],
  botCount: 0,
  /** Walkable area of the current scene. */
  bounds: { minX: 90, maxX: 1830, minY: 470, maxY: 1040 } as Bounds,
  /** Interesting spots in the current scene (bots like to walk there). */
  pois: [] as Vec[],
  /** Players waiting to be added / removed by the running scene (see input/PhoneSource.ts). */
  joinQueue: [] as { id: string; name: string; source: TargetSource }[],
  leaveQueue: [] as string[],
  /** How often bots pick a point of interest instead of wandering (0..1). */
  poiChance: 0.5,
  /** Mouse position in world space (stand-in for the phone pointer). */
  pointer: { inside: false, x: 0, y: 0 },
};
