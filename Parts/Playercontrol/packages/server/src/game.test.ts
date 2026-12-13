import { describe, expect, it } from 'vitest';
import { MOTION, WALK_BOUNDS, WORLD_W, type JoinedMsg } from '@playercontrol/shared';
import { Game, sanitizeName } from './game.ts';

const opts = { maxPlayers: 20, motion: MOTION, aimTimeoutMs: 1000, graceMs: 5000 };

describe('Game', () => {
  it('gives 20 players distinct colours and rejects the 21st', () => {
    const g = new Game(opts);
    const colors = new Set<string>();
    for (let i = 0; i < 20; i++) colors.add((g.join(`s${i}`, { name: 'A' }, 0) as JoinedMsg).color);
    expect(colors.size).toBe(20);
    expect(g.join('s20', { name: 'A' }, 0)).toHaveProperty('reason');
  });

  it('makes duplicate names unique and sanitizes', () => {
    const g = new Game(opts);
    expect((g.join('a', { name: ' Bob ' }, 0) as JoinedMsg).name).toBe('Bob');
    expect((g.join('b', { name: 'Bob' }, 0) as JoinedMsg).name).toBe('Bob 2');
    expect(sanitizeName('\u0007')).toBe('Player');
    expect(sanitizeName('x'.repeat(40))).toHaveLength(16);
  });

  it('clamps aim, caps speed and walks to the walkable edge', () => {
    const g = new Game(opts);
    g.join('a', { name: 'A' }, 0);
    expect(g.aim('a', { x: 5, y: 0.5, conf: 1, t: 0 }, 0)).toBe(true);
    let maxVx = 0;
    for (let i = 0; i < 600; i++) {
      g.aim('a', { x: 5, y: 0.5, conf: 1, t: 0 }, i * 16);
      g.step(1 / 60, i * 16);
      maxVx = Math.max(maxVx, g.snapshot(i * 16).players[0]!.vx * WORLD_W);
    }
    const s = g.snapshot(0).players[0]!;
    expect(maxVx).toBeLessThanOrEqual(MOTION.maxSpeed + 1e-6);
    expect(WALK_BOUNDS.maxX - s.x * WORLD_W).toBeLessThan(MOTION.arriveRadius); // aim clamped to the edge
  });

  it('ignores invalid aim and stops on stale aim', () => {
    const g = new Game(opts);
    const { id } = g.join('a', { name: 'A' }, 0) as JoinedMsg;
    expect(g.aim('a', { x: NaN, y: 0, conf: 1, t: 0 }, 0)).toBe(false);
    expect(g.aim('nobody', { x: 0, y: 0, conf: 1, t: 0 }, 0)).toBe(false);
    const x0 = g.snapshot(0).players[0]!.x;
    g.aim('a', { x: 1, y: 0.5, conf: 1, t: 0 }, 0);
    g.step(0.1, 2000);
    expect(g.snapshot(2000).players[0]!.x).toBe(x0);
    expect(g.snapshot(2000).players[0]!.conf).toBe(0);
    expect(g.players.get(id)).toBeDefined();
  });

  it('keeps a player during the grace period and lets it rejoin', () => {
    const g = new Game(opts);
    const first = g.join('a', { name: 'A' }, 0) as JoinedMsg;
    g.disconnect('a', 0);
    g.step(0.1, 4000);
    expect(g.join('b', { name: 'A', rejoinId: first.id }, 4000)).toEqual(first);
    g.disconnect('b', 5000);
    g.step(0.1, 10001);
    expect(g.players.size).toBe(0);
  });

  it('keeps the verified portal id and reports it after a round', () => {
    const seen: [string, ReadonlyMap<string, string>][] = [];
    const g = new Game({ ...opts, verifyPortal: (t) => (t === 'good' ? 'portal-1' : null), onRound: (r, ids) => seen.push([r.worldId, ids]) });
    const a = g.join('a', { name: 'A', portal: 'good' }, 0) as JoinedMsg;
    g.join('b', { name: 'B', portal: 'forged' }, 0);
    g.match.onRoundEnd!({ game: 'balloons', worldId: 'w', endedAt: 1, scores: [], pops: [] });
    expect(seen).toEqual([['w', new Map([[a.id, 'portal-1']])]]);
  });
});
