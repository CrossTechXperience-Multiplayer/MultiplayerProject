import { VIEW } from './view';
import type { Vec } from './PlayerMotion';
import type { Obstacle } from './obstacles';

/**
 * "Pop the balloon" rules. Pure logic, no Phaser, so the server can run the
 * same code later and be the referee.
 *
 * Balloons are tied to a little weight on the floor. Walk your character onto
 * the weight (your feet within POP_RADIUS) and the balloon is yours.
 * Every pop is recorded: which player popped which balloon, when, for how many points.
 */

export const BALLOON = {
  roundSeconds: 45,
  popRadius: 46, // px, measured on the floor (y is un-squashed first)
  minGap: 120, // min distance between balloons when spawning
  playerGap: 110, // don't spawn right under someone
  spawnEveryMs: 550,
  goldChance: 0.1,
  points: { normal: 1, gold: 3 },
  colors: [0xff5a7a, 0x4cc9f0, 0x8ae234, 0xffd23f, 0xb084ff, 0xff9f43, 0x2ee6c5],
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
  color: number;
  bornMs: number;
}

/** One pop: who popped which balloon. */
export interface PopEvent {
  balloonId: number;
  kind: BalloonKind;
  color: number;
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

/** The area balloons may appear in: an ellipse on the floor, minus obstacles. */
export interface SpawnArea {
  x: number;
  y: number;
  rx: number;
  ry: number;
  obstacles: Obstacle[];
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

  start(nowMs: number, players: RoundPlayer[]) {
    this.startMs = nowMs;
    for (const p of players) this.scores.set(p.id, 0);
    // open with a few balloons right away
    const n = BALLOON.target(players.length);
    for (let i = 0; i < n; i++) this.spawn(nowMs, players);
    this.nextSpawnMs = nowMs + BALLOON.spawnEveryMs;
  }

  /** Spawn balloons and check who touched one. Returns the pops of this frame. */
  update(nowMs: number, players: RoundPlayer[]): PopEvent[] {
    if (!this.started) return [];
    const popped: PopEvent[] = [];

    for (const p of players) {
      if (!this.scores.has(p.id)) this.scores.set(p.id, 0); // joined mid-round
      for (let i = this.balloons.length - 1; i >= 0; i--) {
        const b = this.balloons[i];
        if (floorDist(p.pos, b) > BALLOON.popRadius) continue;
        this.balloons.splice(i, 1);
        const ev: PopEvent = {
          balloonId: b.id,
          kind: b.kind,
          color: b.color,
          points: b.points,
          playerId: p.id,
          playerName: p.name,
          at: { x: b.x, y: b.y },
          t: Math.round(nowMs - this.startMs),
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

  /** Add (or remove, with a negative delta) points, e.g. from hazards and coins. Never below 0. */
  addPoints(playerId: string, delta: number) {
    this.scores.set(playerId, Math.max(0, (this.scores.get(playerId) ?? 0) + delta));
  }

  scoreOf(playerId: string) {
    return this.scores.get(playerId) ?? 0;
  }

  /** Players sorted by points (ties: whoever reached it first stays ahead). */
  ranking(): { id: string; points: number }[] {
    const reachedAt = new Map<string, number>();
    for (const e of this.pops) reachedAt.set(e.playerId, e.t);
    return [...this.scores.entries()]
      .map(([id, points]) => ({ id, points }))
      .sort((a, b) => b.points - a.points || (reachedAt.get(a.id) ?? Infinity) - (reachedAt.get(b.id) ?? Infinity));
  }

  private spawn(nowMs: number, players: RoundPlayer[]) {
    const a = this.area;
    for (let tries = 0; tries < 40; tries++) {
      // uniform point in the ellipse
      const ang = this.rnd() * Math.PI * 2;
      const r = Math.sqrt(this.rnd());
      const x = a.x + Math.cos(ang) * r * a.rx;
      const y = a.y + Math.sin(ang) * r * a.ry;
      const spot = { x, y };
      if (this.balloons.some((b) => floorDist(spot, b) < BALLOON.minGap)) continue;
      if (players.some((p) => floorDist(spot, p.pos) < BALLOON.playerGap)) continue;
      if (a.obstacles.some((o) => ((x - o.x) / (o.rx + 40)) ** 2 + ((y - o.y) / (o.ry + 25)) ** 2 < 1)) continue;
      const gold = this.rnd() < BALLOON.goldChance;
      this.balloons.push({
        id: this.nextId++,
        x,
        y,
        kind: gold ? 'gold' : 'normal',
        points: gold ? BALLOON.points.gold : BALLOON.points.normal,
        color: gold ? 0xd8a84e : BALLOON.colors[Math.floor(this.rnd() * BALLOON.colors.length)],
        bornMs: nowMs,
      });
      return;
    }
  }
}

/** Distance on the floor: undo the 3/4 squash so a circle on the floor is a circle. */
export function floorDist(a: Vec, b: Vec) {
  return Math.hypot(a.x - b.x, (a.y - b.y) / VIEW.squash);
}
