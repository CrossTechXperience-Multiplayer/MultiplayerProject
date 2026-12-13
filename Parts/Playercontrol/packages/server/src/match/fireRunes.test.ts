import { describe, expect, it } from 'vitest';
import { MARKER_KEEPOUT, WALK_BOUNDS } from '@playercontrol/shared';
import { FIRE, FireRunes, runePhase } from './fireRunes.ts';

const area = { bounds: WALK_BOUNDS, keepout: MARKER_KEEPOUT, obstacles: [] };
const seeded = (s = 7) => () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;

/** Run the runes in 1/60 s steps; returns the events. */
function run(f: FireRunes, seconds: number, t0: number, players: { id: string; pos: { x: number; y: number } }[], scores: Map<string, number>) {
  const events = [];
  for (let t = 0; t < seconds; t += 1 / 60) {
    events.push(...f.update(1 / 60, t0 + t * 1000, players, [], (id) => scores.get(id) ?? 0,
      (id, d) => scores.set(id, Math.max(0, (scores.get(id) ?? 0) + d))));
  }
  return events;
}

describe('FireRunes', () => {
  it('stays calm at the start, then keeps 2 runes on the floor', () => {
    const f = new FireRunes(area, 45, seeded());
    f.start(0);
    run(f, FIRE.firstDelayS - 0.5, 0, [], new Map());
    expect(f.runes.length).toBe(0);
    run(f, 1.5, (FIRE.firstDelayS - 0.5) * 1000, [], new Map());
    expect(f.runes.length).toBe(2);
  });

  it('burning a player costs 2 points (dropped as coins), stuns, then protects for a while', () => {
    const f = new FireRunes(area, 45, seeded());
    f.start(0);
    const scores = new Map([['a', 5]]);
    run(f, FIRE.firstDelayS + 0.1, 0, [], scores);
    const rune = f.runes[0]!;
    rune.t = FIRE.darkS + FIRE.warnS - 0.05; // about to burn
    const player = { id: 'a', pos: { x: rune.x, y: rune.y } };
    const events = run(f, 0.2, 10_000, [player], scores);
    const hit = events.find((e) => e.kind === 'hit');
    expect(hit).toMatchObject({ playerId: 'a', lost: 2 });
    expect(scores.get('a')).toBe(3);
    expect(f.coins.length).toBe(2);
    // still in the fire, but safe: no second hit
    expect(run(f, 0.5, 10_200, [player], scores).some((e) => e.kind === 'hit')).toBe(false);
  });

  it('never takes a score below 0 and drops no coins from nothing', () => {
    const f = new FireRunes(area, 45, seeded());
    f.start(0);
    const scores = new Map([['a', 1]]);
    run(f, FIRE.firstDelayS + 0.1, 0, [], scores);
    const rune = f.runes[0]!;
    rune.t = FIRE.darkS + FIRE.warnS;
    expect(runePhase(rune)).toBe('fire');
    run(f, 0.05, 10_000, [{ id: 'a', pos: { x: rune.x, y: rune.y } }], scores);
    expect(scores.get('a')).toBe(0);
    expect(f.coins.length).toBe(1);
  });

  it('anyone can pick up a dropped coin for +1, after it has landed', () => {
    const f = new FireRunes(area, 45, seeded());
    f.start(0);
    const scores = new Map([['a', 4], ['b', 0]]);
    run(f, FIRE.firstDelayS + 0.1, 0, [], scores);
    const rune = f.runes[0]!;
    rune.t = FIRE.darkS + FIRE.warnS;
    run(f, 0.05, 10_000, [{ id: 'a', pos: { x: rune.x, y: rune.y } }], scores);
    const coin = f.coins[0]!;
    const b = { id: 'b', pos: { x: coin.x, y: coin.y } };
    expect(run(f, 0.1, 10_050, [b], scores).some((e) => e.kind === 'coin')).toBe(false); // still flying
    expect(run(f, 0.5, 10_400, [b], scores).some((e) => e.kind === 'coin' && e.playerId === 'b')).toBe(true);
    expect(scores.get('b')).toBe(1);
  });
});
