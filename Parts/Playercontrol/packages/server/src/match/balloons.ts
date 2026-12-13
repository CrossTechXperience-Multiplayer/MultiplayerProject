import { VIEW, type Bounds, type FloorCircle, type Vec } from '@playercontrol/shared';
import { pick } from './floor.ts';

/**
 * "Pop the balloon" rules (from Parts/PlayerMovement `game/balloons.ts`). Pure logic: the server is the referee.
 * A balloon is a round shape (no rope) floating at body height: it pops as soon as a character's body touches it
 * (circle vs the body box), so nobody can stand behind or in front of one. Every pop is recorded.
 * Changes from the original: body hitbox instead of "feet on the weight", and balloons spawn anywhere a
 * character can reach (walkable area outside the marker keep-out zones) instead of an ellipse between props.
 */
export const BALLOON = {
  roundSeconds: 45,
  radius: 34, // balloon radius on screen (world units)
  hover: 62, // balloon centre sits this far above the feet of a character standing "at" it (mid-body)
  body: { halfW: 28, height: 120 }, // a character's hit box: feet at the bottom centre (matches the sprite)
  minGap: 130, // min distance between balloon centres when spawning
  playerGap: 60, // don't spawn closer than this to someone's body
  keepoutGap: 30, // the spot under a balloon stays this far from keep-out zones
  propGap: 70, // ... and this far (on the floor) from the edge of a prop, so balloons never overlap a bush
  spawnEveryMs: 550,
  goldChance: 0.1,
  points: { normal: 1, gold: 3 },
  gold: '#d8a84e',
  /** Plain balloon colours. No yellow: it would look like the gold (+3) balloon sprite. */
  colors: ['#ff5a7a', '#4cc9f0', '#8ae234', '#b084ff', '#ff9f43', '#2ee6c5'],
  /** How many balloons are up at once, for a number of players. */
  target: (players: number) => Math.max(4, Math.min(12, 3 + players)),
};

export type BalloonKind = 'normal' | 'gold';

export interface Balloon {
  id: number;
  x: number; // centre of the round balloon (world units)
  y: number;
  kind: BalloonKind;
  points: number;
  color: string;
  bornMs: number;
}

/** One pop: who popped which balloon. */
export interface PopEvent {
  balloonId: number;
  kind: BalloonKind;
  color: string;
  points: number;
  playerId: string;
  playerName: string;
  at: Vec; // balloon centre
  /** ms since the round started */
  t: number;
}

export interface RoundPlayer {
  id: string;
  name: string;
  pos: Vec;
}

/** Where balloons may appear: inside bounds, outside every keep-out zone, away from props (bushes). */
export interface SpawnArea {
  bounds: Bounds;
  keepout: readonly Bounds[];
  obstacles?: readonly FloorCircle[];
}

export class BalloonRound {
  readonly balloons: Balloon[] = [];
  /** Every pop of this round, in order. */
  readonly pops: PopEvent[] = [];
  /** Points per player id. */
  readonly scores = new Map<string, number>();
  private nextId = 1;
  private nextSpawnMs = 0;
  private startMs = -1;

  constructor(
    private area: SpawnArea,
    private rnd: () => number = Math.random,
  ) {}

  get started() {
    return this.startMs >= 0;
  }

  start(nowMs: number, players: readonly RoundPlayer[]) {
    this.startMs = nowMs;
    for (const p of players) this.scores.set(p.id, 0);
    // open with a few balloons right away
    const n = BALLOON.target(players.length);
    for (let i = 0; i < n; i++) this.spawn(nowMs, players);
    this.nextSpawnMs = nowMs + BALLOON.spawnEveryMs;
  }

  /** Spawn balloons and check who touched one. Returns the pops of this step. */
  update(nowMs: number, players: readonly RoundPlayer[]): PopEvent[] {
    if (!this.started) return [];
    const popped: PopEvent[] = [];

    for (const p of players) {
      if (!this.scores.has(p.id)) this.scores.set(p.id, 0); // joined mid-round
      for (let i = this.balloons.length - 1; i >= 0; i--) {
        const b = this.balloons[i]!;
        if (!touches(p.pos, b, 0)) continue;
        this.balloons.splice(i, 1);
        const ev: PopEvent = {
          balloonId: b.id, kind: b.kind, color: b.color, points: b.points,
          playerId: p.id, playerName: p.name, at: { x: b.x, y: b.y }, t: Math.round(nowMs - this.startMs),
        };
        this.pops.push(ev);
        this.scores.set(p.id, (this.scores.get(p.id) ?? 0) + b.points);
        popped.push(ev);
      }
    }

    if (this.balloons.length < BALLOON.target(players.length) && nowMs >= this.nextSpawnMs) {
      this.spawn(nowMs, players);
      this.nextSpawnMs = nowMs + BALLOON.spawnEveryMs;
    }
    return popped;
  }

  /** Add (or, negative, remove) points, e.g. from hazards and coins. Never below 0. */
  addPoints(playerId: string, delta: number): void {
    this.scores.set(playerId, Math.max(0, (this.scores.get(playerId) ?? 0) + delta));
  }

  /** Players sorted by points (ties: whoever reached it first stays ahead). */
  ranking(): { id: string; points: number }[] {
    const reachedAt = new Map<string, number>();
    for (const e of this.pops) reachedAt.set(e.playerId, e.t);
    return [...this.scores.entries()]
      .map(([id, points]) => ({ id, points }))
      .sort((a, b) => b.points - a.points || (reachedAt.get(a.id) ?? Infinity) - (reachedAt.get(b.id) ?? Infinity));
  }

  private spawn(nowMs: number, players: readonly RoundPlayer[]) {
    const { bounds: B, keepout } = this.area;
    const g = BALLOON.keepoutGap;
    for (let tries = 0; tries < 40; tries++) {
      // Pick where a character would stand to pop it (so it is always reachable), then float the balloon above.
      const feet = { x: B.minX + this.rnd() * (B.maxX - B.minX), y: B.minY + this.rnd() * (B.maxY - B.minY) };
      if (keepout.some((r) => feet.x > r.minX - g && feet.x < r.maxX + g && feet.y > r.minY - g && feet.y < r.maxY + g)) continue;
      if (this.area.obstacles?.some((o) => Math.hypot(feet.x - o.x, (feet.y - o.y) / VIEW.squash) < o.r + BALLOON.propGap)) continue;
      const c = { x: feet.x, y: feet.y - BALLOON.hover };
      if (this.balloons.some((b) => Math.hypot(c.x - b.x, c.y - b.y) < BALLOON.minGap)) continue;
      if (players.some((p) => touches(p.pos, c, BALLOON.playerGap))) continue;
      const gold = this.rnd() < BALLOON.goldChance;
      this.balloons.push({
        id: this.nextId++,
        ...c,
        kind: gold ? 'gold' : 'normal',
        points: gold ? BALLOON.points.gold : BALLOON.points.normal,
        color: gold ? BALLOON.gold : pick(BALLOON.colors, this.rnd),
        bornMs: nowMs,
      });
      return;
    }
  }
}

/** Does a character (feet at `feet`) touch the balloon circle at `c`, grown by `margin`? Circle vs body box. */
export function touches(feet: Vec, c: Vec, margin: number): boolean {
  const { halfW, height } = BALLOON.body;
  const nx = Math.max(feet.x - halfW, Math.min(c.x, feet.x + halfW));
  const ny = Math.max(feet.y - height, Math.min(c.y, feet.y));
  return Math.hypot(c.x - nx, c.y - ny) <= BALLOON.radius + margin;
}
