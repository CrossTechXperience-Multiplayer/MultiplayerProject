import type { Vec } from './PlayerMotion';
import type { Obstacle } from './obstacles';
import { floorDist, type SpawnArea } from './balloons';

/**
 * Fire rune jets: a hazard for the balloon round (Fantasy world).
 * Pure logic, no Phaser, so the server can run it later.
 *
 * Each rune is a stone circle on the floor that cycles:
 *   dark (3 s)  ->  glowing red warning (1 s)  ->  fire (1 s)  ->  moves to a new spot.
 * Standing in it while it burns: -2 points (dropped as gold coins nearby), stunned 1 s,
 * then 2 s of safety. Anyone can pick up dropped coins (+1 each).
 */
export const FIRE = {
  darkS: 3,
  warnS: 1,
  fireS: 1,
  /** Runes on the floor: 2 at the start, 3 after 15 s, 4 in the last 15 s. */
  count: (elapsedS: number, roundS: number) => (elapsedS < 15 ? 2 : roundS - elapsedS > 15 ? 3 : 4),
  firstDelayS: 2.5, // calm start: no runes during the first seconds
  radius: 64, // danger zone on the floor (px, measured like balloons: y un-squashed)
  penalty: 2,
  stunS: 1,
  safeS: 2, // after a hit you can't be hit again for this long
  coinLifeS: 6,
  coinPickupDelayS: 0.35, // coins can't be grabbed while they're still flying out
  coinRadius: 36,
  balloonGap: 110, // new runes keep this far from balloons
  runeGap: 240, // ... and from each other
  playerGap: 90, // ... and don't appear right under someone
};

export type RuneState = 'dark' | 'warn' | 'fire';

export interface Rune {
  id: number;
  x: number;
  y: number;
  /** seconds into its cycle */
  t: number;
}

export interface Coin {
  id: number;
  x: number;
  y: number;
  /** where it flew out from (for the animation) */
  from: Vec;
  bornMs: number;
}

export type FireEvent =
  | { kind: 'spawn'; rune: Rune }
  | { kind: 'move'; rune: Rune }
  | { kind: 'remove'; runeId: number }
  | { kind: 'ignite'; rune: Rune }
  | { kind: 'hit'; playerId: string; lost: number; stunUntilMs: number; safeUntilMs: number; coins: Coin[]; at: Vec }
  | { kind: 'coin'; playerId: string; coin: Coin }
  | { kind: 'coinExpired'; coinId: number };

export interface HazardPlayer {
  id: string;
  pos: Vec;
}

export const runeState = (r: Rune): RuneState => (r.t < FIRE.darkS ? 'dark' : r.t < FIRE.darkS + FIRE.warnS ? 'warn' : 'fire');

export class FireRunes {
  readonly runes: Rune[] = [];
  readonly coins: Coin[] = [];
  private safeUntil = new Map<string, number>();
  private nextId = 1;
  private startMs = -1;

  constructor(
    private area: SpawnArea,
    private roundS: number,
    private rnd: () => number = Math.random,
  ) {}

  start(nowMs: number) {
    this.startMs = nowMs;
  }

  /**
   * Advance the runes and check hits / coin pickups.
   * `scoreOf` and `addPoints` connect to the round's scores (addPoints clamps at 0).
   */
  update(
    dt: number,
    nowMs: number,
    players: HazardPlayer[],
    balloons: Vec[],
    scoreOf: (id: string) => number,
    addPoints: (id: string, delta: number) => void,
  ): FireEvent[] {
    if (this.startMs < 0) return [];
    const ev: FireEvent[] = [];
    const elapsed = (nowMs - this.startMs) / 1000;

    // keep the right number of runes on the floor (staggered so they don't all burn together)
    const want = elapsed < FIRE.firstDelayS ? 0 : FIRE.count(elapsed, this.roundS);
    if (this.runes.length < want) {
      const spot = this.findSpot(players, balloons);
      if (spot) {
        const rune: Rune = { id: this.nextId++, ...spot, t: -this.rnd() * 1.5 };
        this.runes.push(rune);
        ev.push({ kind: 'spawn', rune });
      }
    }

    for (const r of this.runes) {
      const before = runeState(r);
      r.t += dt;
      const now = runeState(r);
      if (before !== 'fire' && now === 'fire') ev.push({ kind: 'ignite', rune: r });

      if (now === 'fire') {
        for (const p of players) {
          if (floorDist(p.pos, r) > FIRE.radius) continue;
          if ((this.safeUntil.get(p.id) ?? 0) > nowMs) continue;
          const lost = Math.min(FIRE.penalty, scoreOf(p.id));
          if (lost > 0) addPoints(p.id, -lost);
          const coins = this.dropCoins(lost, p.pos, nowMs);
          const safeUntilMs = nowMs + (FIRE.stunS + FIRE.safeS) * 1000;
          this.safeUntil.set(p.id, safeUntilMs);
          ev.push({ kind: 'hit', playerId: p.id, lost, stunUntilMs: nowMs + FIRE.stunS * 1000, safeUntilMs, coins, at: { ...p.pos } });
        }
      }

      // cycle done: move to a new spot (or disappear if there are too many now)
      if (r.t >= FIRE.darkS + FIRE.warnS + FIRE.fireS) {
        if (this.runes.length > want) {
          r.t = Infinity; // removed below
          continue;
        }
        const spot = this.findSpot(players, balloons, r.id);
        if (spot) Object.assign(r, spot);
        r.t = 0;
        ev.push({ kind: 'move', rune: r });
      }
    }
    for (let i = this.runes.length - 1; i >= 0; i--) {
      if (this.runes[i]!.t === Infinity) {
        ev.push({ kind: 'remove', runeId: this.runes[i]!.id });
        this.runes.splice(i, 1);
      }
    }

    // coins: pick up or expire
    for (let i = this.coins.length - 1; i >= 0; i--) {
      const c = this.coins[i]!;
      const age = (nowMs - c.bornMs) / 1000;
      if (age > FIRE.coinLifeS) {
        this.coins.splice(i, 1);
        ev.push({ kind: 'coinExpired', coinId: c.id });
        continue;
      }
      if (age < FIRE.coinPickupDelayS) continue;
      const taker = players.find((p) => floorDist(p.pos, c) < FIRE.coinRadius);
      if (taker) {
        this.coins.splice(i, 1);
        addPoints(taker.id, 1);
        ev.push({ kind: 'coin', playerId: taker.id, coin: c });
      }
    }
    return ev;
  }

  /** Lost points fly out as coins around where the player was hit. */
  private dropCoins(n: number, at: Vec, nowMs: number): Coin[] {
    const out: Coin[] = [];
    for (let i = 0; i < n; i++) {
      const a = this.rnd() * Math.PI * 2;
      const d = FIRE.radius + 30 + this.rnd() * 60; // land outside the fire
      const x = clampToArea(at.x + Math.cos(a) * d, this.area.x, this.area.rx + 150);
      const y = clampToArea(at.y + Math.sin(a) * d * 0.62, this.area.y, this.area.ry + 60);
      const c: Coin = { id: this.nextId++, x, y, from: { ...at }, bornMs: nowMs };
      this.coins.push(c);
      out.push(c);
    }
    return out;
  }

  private findSpot(players: HazardPlayer[], balloons: Vec[], ignoreId = -1): Vec | null {
    const a = this.area;
    for (let tries = 0; tries < 40; tries++) {
      const ang = this.rnd() * Math.PI * 2;
      const r = Math.sqrt(this.rnd());
      const spot = { x: a.x + Math.cos(ang) * r * a.rx, y: a.y + Math.sin(ang) * r * a.ry };
      if (balloons.some((b) => floorDist(spot, b) < FIRE.balloonGap)) continue;
      if (this.runes.some((o) => o.id !== ignoreId && floorDist(spot, o) < FIRE.runeGap)) continue;
      if (players.some((p) => floorDist(spot, p.pos) < FIRE.playerGap)) continue;
      if (a.obstacles.some((o: Obstacle) => ((spot.x - o.x) / (o.rx + 70)) ** 2 + ((spot.y - o.y) / (o.ry + 45)) ** 2 < 1)) continue;
      return spot;
    }
    return null;
  }
}

const clampToArea = (v: number, centre: number, half: number) => Math.max(centre - half, Math.min(centre + half, v));
