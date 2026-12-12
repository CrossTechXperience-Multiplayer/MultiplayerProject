import { VIEW, type Vec, type WorldInfo } from '@playercontrol/shared';
import { floorDist, pick, shuffled } from './floor.ts';
import { WORLDS } from './worlds.ts';

/**
 * Lobby voting (from Parts/PlayerMovement `HubScene`): 4 random portals, stand on one to vote.
 * The timer runs while at least one player votes; everyone on the same portal = open it fast.
 * Most votes wins, ties are random. World units (1920x1080 map), pure logic.
 */
export const VOTE = {
  seconds: 20,
  unanimousSeconds: 3,
  portals: 4,
  padR: 110, // pad radius on the floor (on screen: padR wide, padR * squash tall)
  y: 560, // portal row (pad centres): arch + name above stay below the top markers, pads above the spawn and QR code
  x0: 360,
  dx: 400,
};

export type Portal = { world: WorldInfo; x: number; y: number };

export class VoteRound {
  readonly portals: Portal[];
  /** Votes per portal, from the last update. */
  votes: number[];
  timeLeft = VOTE.seconds;

  constructor(private rnd: () => number = Math.random) {
    this.portals = shuffled(WORLDS, rnd)
      .slice(0, VOTE.portals)
      .map((world, i) => ({ world, x: VOTE.x0 + i * VOTE.dx, y: VOTE.y }));
    this.votes = this.portals.map(() => 0);
  }

  /** True if a point (character feet) stands on the portal's pad. */
  static onPad(p: Vec, portal: Portal): boolean {
    return floorDist(p, portal) <= VOTE.padR;
  }

  get maxVotes(): number {
    return Math.max(0, ...this.votes);
  }

  /** Count votes from the players' feet and run the timer. Returns the winning world when it opens. */
  update(dt: number, feet: readonly Vec[]): WorldInfo | null {
    this.votes = this.portals.map((portal) => feet.filter((f) => VoteRound.onPad(f, portal)).length);
    const max = this.maxVotes;
    if (max === 0) return null; // nobody votes: timer pauses
    if (max === feet.length) this.timeLeft = Math.min(this.timeLeft, VOTE.unanimousSeconds);
    this.timeLeft -= dt;
    if (this.timeLeft > 0) return null;
    return pick(this.portals.filter((_, i) => this.votes[i] === max), this.rnd).world;
  }
}

/** Pad radii in world units, for the display (ellipse on screen). */
export const PAD = { rx: VOTE.padR, ry: VOTE.padR * VIEW.squash };
