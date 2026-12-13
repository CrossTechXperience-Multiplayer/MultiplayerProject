import type { Bounds, FloorCircle, Vec } from '@playercontrol/shared';
import { floorDist } from './floor.ts';

/**
 * Fire rune jets: a hazard for the balloon round (from Parts/PlayerMovement `game/fireRunes.ts`). Pure logic.
 *
 * Each rune is a stone circle on the floor that cycles: dark (3 s) -> glowing red warning (1 s) -> fire (1 s),
 * then moves to a new spot. Standing in it while it burns: -2 points (dropped as gold coins nearby that anyone
 * can pick up for +1), stunned for 1 s, then 2 s of safety. Points never go below 0.
 */
export const FIRE = {
  darkS: 3,
  warnS: 1,
  fireS: 1,
  /** Runes on the floor: 2 at the start, 3 after 15 s, 4 in the last 15 s. */
  count: (elapsedS: number, roundS: number) => (elapsedS < 15 ? 2 : roundS - elapsedS > 15 ? 3 : 4),
  firstDelayS: 2.5, // calm start
  radius: 64, // danger zone on the floor (world units, y un-squashed)
  penalty: 2,
  stunS: 1,
  safeS: 2, // after a hit you can't be hit again for this long
  coinLifeS: 6,
  coinPickupDelayS: 0.35, // coins can't be grabbed while still flying out
  coinRadius: 40,
  balloonGap: 110, // new runes keep this far from balloons
  runeGap: 240, // ... from each other
  playerGap: 90, // ... from players (no rune appearing right under someone)
  keepoutGap: 40, // ... and from the marker zones
  propGap: 40, // ... and from the edge of props
};

export type RunePhase = 'dark' | 'warn' | 'fire';
export interface Rune { id: number; x: number; y: number; /** seconds into its cycle (negative = staggered start) */ t: number }
export interface Coin { id: number; x: number; y: number; from: Vec; bornMs: number }

export type FireEvent =
  | { kind: 'ignite'; rune: Rune }
  | { kind: 'hit'; playerId: string; lost: number; stunUntilMs: number; at: Vec }
  | { kind: 'coin'; playerId: string; coin: Coin };

export interface FireArea { bounds: Bounds; keepout: readonly Bounds[]; obstacles: readonly FloorCircle[] }

export const runePhase = (r: Rune): RunePhase => (r.t < FIRE.darkS ? 'dark' : r.t < FIRE.darkS + FIRE.warnS ? 'warn' : 'fire');
/** 0..1 progress through the current phase (drives the warning pulse and the fire animation). */
export const runeProgress = (r: Rune): number => {
  const t = Math.max(0, r.t);
  if (t < FIRE.darkS) return t / FIRE.darkS;
  if (t < FIRE.darkS + FIRE.warnS) return (t - FIRE.darkS) / FIRE.warnS;
  return Math.min(1, (t - FIRE.darkS - FIRE.warnS) / FIRE.fireS);
};

export class FireRunes {
  readonly runes: Rune[] = [];
  readonly coins: Coin[] = [];
  private safeUntil = new Map<string, number>();
  private nextId = 1;
  private startMs = -1;

  constructor(private area: FireArea, private roundS: number, private rnd: () => number = Math.random) {}

  start(nowMs: number): void {
    this.startMs = nowMs;
  }

  /** Advance dt seconds. `addPoints` changes a player's round score (clamped at 0 by the caller). */
  update(
    dt: number, nowMs: number, players: readonly { id: string; pos: Vec }[], balloons: readonly Vec[],
    scoreOf: (id: string) => number, addPoints: (id: string, delta: number) => void,
  ): FireEvent[] {
    if (this.startMs < 0) return [];
    const ev: FireEvent[] = [];
    const elapsed = (nowMs - this.startMs) / 1000;
    const want = elapsed < FIRE.firstDelayS ? 0 : FIRE.count(elapsed, this.roundS);

    if (this.runes.length < want) {
      const spot = this.findSpot(players, balloons);
      if (spot) this.runes.push({ id: this.nextId++, ...spot, t: -this.rnd() * 1.5 });
    }

    const cycle = FIRE.darkS + FIRE.warnS + FIRE.fireS;
    for (let i = this.runes.length - 1; i >= 0; i--) {
      const r = this.runes[i]!;
      const before = runePhase(r);
      r.t += dt;
      if (before !== 'fire' && runePhase(r) === 'fire') ev.push({ kind: 'ignite', rune: { ...r } });
      if (runePhase(r) === 'fire' && r.t < cycle) {
        for (const p of players) {
          if (floorDist(p.pos, r) > FIRE.radius || (this.safeUntil.get(p.id) ?? 0) > nowMs) continue;
          const lost = Math.min(FIRE.penalty, scoreOf(p.id));
          if (lost > 0) addPoints(p.id, -lost);
          this.dropCoins(lost, p.pos, nowMs);
          this.safeUntil.set(p.id, nowMs + (FIRE.stunS + FIRE.safeS) * 1000);
          ev.push({ kind: 'hit', playerId: p.id, lost, stunUntilMs: nowMs + FIRE.stunS * 1000, at: { ...p.pos } });
        }
      }
      if (r.t >= cycle) {
        if (this.runes.length > want) { this.runes.splice(i, 1); continue; }
        const spot = this.findSpot(players, balloons, r.id);
        if (spot) Object.assign(r, spot);
        r.t = 0;
      }
    }

    for (let i = this.coins.length - 1; i >= 0; i--) {
      const c = this.coins[i]!;
      const age = (nowMs - c.bornMs) / 1000;
      if (age > FIRE.coinLifeS) { this.coins.splice(i, 1); continue; }
      if (age < FIRE.coinPickupDelayS) continue;
      const taker = players.find((p) => floorDist(p.pos, c) < FIRE.coinRadius);
      if (!taker) continue;
      this.coins.splice(i, 1);
      addPoints(taker.id, 1);
      ev.push({ kind: 'coin', playerId: taker.id, coin: c });
    }
    return ev;
  }

  /** Lost points fly out as coins around the hit, outside the fire and inside the walkable area. */
  private dropCoins(n: number, at: Vec, nowMs: number): void {
    const B = this.area.bounds;
    for (let i = 0; i < n; i++) {
      const a = this.rnd() * Math.PI * 2, d = FIRE.radius + 30 + this.rnd() * 60;
      const x = Math.max(B.minX, Math.min(B.maxX, at.x + Math.cos(a) * d));
      const y = Math.max(B.minY, Math.min(B.maxY, at.y + Math.sin(a) * d * 0.62));
      this.coins.push({ id: this.nextId++, x, y, from: { ...at }, bornMs: nowMs });
    }
  }

  private findSpot(players: readonly { pos: Vec }[], balloons: readonly Vec[], ignoreId = -1): Vec | null {
    const { bounds: B, keepout, obstacles } = this.area;
    const g = FIRE.keepoutGap + FIRE.radius;
    for (let tries = 0; tries < 40; tries++) {
      const s = { x: B.minX + this.rnd() * (B.maxX - B.minX), y: B.minY + this.rnd() * (B.maxY - B.minY) };
      if (keepout.some((r) => s.x > r.minX - g && s.x < r.maxX + g && s.y > r.minY - g && s.y < r.maxY + g)) continue;
      if (obstacles.some((o) => floorDist(s, o) < o.r + FIRE.radius + FIRE.propGap)) continue;
      if (balloons.some((b) => floorDist(s, b) < FIRE.balloonGap)) continue;
      if (this.runes.some((o) => o.id !== ignoreId && floorDist(s, o) < FIRE.runeGap)) continue;
      if (players.some((p) => floorDist(s, p.pos) < FIRE.playerGap)) continue;
      return s;
    }
    return null;
  }
}
