import type { Bounds, Vec } from '@playercontrol/shared';
import { floorDist, pick } from './floor.ts';

/**
 * "Pop the balloon" rules (from Parts/PlayerMovement `game/balloons.ts`). Pure logic: the server is the referee.
 * Balloons are tied to a weight on the floor: walk your character onto it (feet within popRadius) to pop it.
 * Every pop is recorded. Change from the original: balloons spawn anywhere in the walkable area outside
 * the keep-out zones (markers), instead of an ellipse between props.
 */
export const BALLOON = {
  roundSeconds: 45,
  popRadius: 46, // world units, on the floor (y is un-squashed first)
  minGap: 120, // min distance between balloons when spawning
  playerGap: 110, // don't spawn right under someone
  keepoutGap: 40, // stay this far from keep-out zones
  spawnEveryMs: 550,
  goldChance: 0.1,
  points: { normal: 1, gold: 3 },
  gold: '#d8a84e',
  colors: ['#ff5a7a', '#4cc9f0', '#8ae234', '#ffd23f', '#b084ff', '#ff9f43', '#2ee6c5'],
  /** How many balloons are up at once, for a number of players. */
  target: (players: number) => Math.max(4, Math.min(12, 3 + players)),
};

export type BalloonKind = 'normal' | 'gold';

export interface Balloon {
  id: number;
  x: number; // weight on the floor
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
  at: Vec;
  /** ms since the round started */
  t: number;
}

export interface RoundPlayer {
  id: string;
  name: string;
  pos: Vec;
}

/** Where balloons may appear: inside bounds, outside every keep-out zone. */
export interface SpawnArea {
  bounds: Bounds;
  keepout: readonly Bounds[];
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
        if (floorDist(p.pos, b) > BALLOON.popRadius) continue;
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
      const spot = { x: B.minX + this.rnd() * (B.maxX - B.minX), y: B.minY + this.rnd() * (B.maxY - B.minY) };
      if (keepout.some((r) => spot.x > r.minX - g && spot.x < r.maxX + g && spot.y > r.minY - g && spot.y < r.maxY + g)) continue;
      if (this.balloons.some((b) => floorDist(spot, b) < BALLOON.minGap)) continue;
      if (players.some((p) => floorDist(spot, p.pos) < BALLOON.playerGap)) continue;
      const gold = this.rnd() < BALLOON.goldChance;
      this.balloons.push({
        id: this.nextId++,
        ...spot,
        kind: gold ? 'gold' : 'normal',
        points: gold ? BALLOON.points.gold : BALLOON.points.normal,
        color: gold ? BALLOON.gold : pick(BALLOON.colors, this.rnd),
        bornMs: nowMs,
      });
      return;
    }
  }
}
