import { describe, expect, it } from 'vitest';
import { MAP_ASPECT, type JoinedMsg } from '@playercontrol/shared';
import { Game, sanitizeName } from './game.ts';

const opts = { maxPlayers: 20, maxSpeed: 1, aimTimeoutMs: 1000, graceMs: 5000 };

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

  it('clamps aim and caps speed', () => {
    const g = new Game(opts);
    const { id } = g.join('a', { name: 'A' }, 0) as JoinedMsg;
    expect(g.aim('a', { x: 5, y: 0.5, conf: 1, t: 0 }, 0)).toBe(true);
    g.step(0.1, 0);
    const p = g.players.get(id)!;
    expect((p.x - 0.5) * MAP_ASPECT).toBeCloseTo(0.1, 6); // 1 map height/s * 0.1 s
    for (let i = 0; i < 20; i++) g.step(0.1, 0);
    expect(p.x).toBe(1);
  });

  it('ignores invalid aim and stops on stale aim', () => {
    const g = new Game(opts);
    const { id } = g.join('a', { name: 'A' }, 0) as JoinedMsg;
    expect(g.aim('a', { x: NaN, y: 0, conf: 1, t: 0 }, 0)).toBe(false);
    expect(g.aim('nobody', { x: 0, y: 0, conf: 1, t: 0 }, 0)).toBe(false);
    g.aim('a', { x: 1, y: 0.5, conf: 1, t: 0 }, 0);
    g.step(0.1, 2000);
    expect(g.players.get(id)!.x).toBe(0.5);
    expect(g.snapshot(2000).players[0]!.conf).toBe(0);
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
});
