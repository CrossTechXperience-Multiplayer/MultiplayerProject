import { describe, expect, it } from 'vitest';
import { MARKER_KEEPOUT, PlayerMotion, VIEW, WALK_BOUNDS, WORLD_H, WORLD_W } from '@playercontrol/shared';
import { BALLOON, BalloonRound, touches } from './balloons.ts';
import { LAYOUTS, PLAYABLE } from './layouts.ts';
import { VOTE, VoteRound } from './lobby.ts';
import { WORLDS } from './worlds.ts';
import { MATCH, Match, roundWinners, type MatchPlayer } from './match.ts';
import { Scoreboard, type RoundResult } from './scoreboard.ts';

/** Deterministic rnd (LCG). */
const seeded = (seed = 1) => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
const at = (x: number, y: number) => ({ x, y });
const ALL = WORLDS.map((w) => w.id);

describe('VoteRound', () => {
  it('offers only worlds with art by default (now: Dreams), centred', () => {
    const v = new VoteRound(seeded());
    expect(PLAYABLE).toEqual(['dreams']);
    expect(v.portals.map((p) => p.world.id)).toEqual(['dreams']);
    expect(v.portals[0]!.x).toBe(WORLD_W / 2);
  });

  it('shows 4 distinct worlds on a row clear of the markers', () => {
    const v = new VoteRound(seeded(), ALL);
    expect(new Set(v.portals.map((p) => p.world.id)).size).toBe(VOTE.portals);
    for (const p of v.portals) {
      expect(MARKER_KEEPOUT.some((r) => p.x + VOTE.padR > r.minX && p.x - VOTE.padR < r.maxX && p.y > r.minY && p.y < r.maxY)).toBe(false);
    }
  });

  it('pauses the timer while nobody votes, then picks the most voted portal', () => {
    const v = new VoteRound(seeded(), ALL);
    const [a, b] = v.portals as [typeof v.portals[0], typeof v.portals[0]];
    expect(v.update(5, [at(960, 900), at(960, 950), at(900, 900)])).toBeNull();
    expect(v.timeLeft).toBe(VOTE.seconds);
    const feet = [at(a.x, a.y), at(a.x + 20, a.y), at(b.x, b.y)];
    let winner = null;
    for (let t = 0; t < VOTE.seconds + 1 && !winner; t += 0.5) winner = v.update(0.5, feet);
    expect(v.votes.slice(0, 2)).toEqual([2, 1]);
    expect(winner).toEqual(a.world);
  });

  it('opens within 3 s when everyone stands on the same portal', () => {
    const v = new VoteRound(seeded(), ALL);
    const p = v.portals[2]!;
    let t = 0, winner = null;
    while (!winner && t < 10) { winner = v.update(0.1, [at(p.x, p.y), at(p.x + 30, p.y + 10)]); t += 0.1; }
    expect(winner).toEqual(p.world);
    expect(t).toBeLessThanOrEqual(VOTE.unanimousSeconds + 0.11);
  });
});

describe('BalloonRound', () => {
  const area = { bounds: WALK_BOUNDS, keepout: MARKER_KEEPOUT };

  it('spawns the target number of balloons, outside the keep-out zones and apart', () => {
    const r = new BalloonRound(area, seeded(7));
    r.start(0, [{ id: 'a', name: 'A', pos: at(960, 760) }]);
    for (let t = 0; t < 5000; t += 50) r.update(t, [{ id: 'a', name: 'A', pos: at(960, 760) }]);
    expect(r.balloons.length).toBe(BALLOON.target(1));
    for (const b of r.balloons) {
      // reachable: a character can stand right under it (feet outside the keep-out zones, inside the walk area)
      const feet = at(b.x, b.y + BALLOON.hover);
      expect(MARKER_KEEPOUT.some((k) => feet.x > k.minX && feet.x < k.maxX && feet.y > k.minY && feet.y < k.maxY)).toBe(false);
      expect(feet.x).toBeGreaterThanOrEqual(WALK_BOUNDS.minX);
      expect(feet.y).toBeLessThanOrEqual(WALK_BOUNDS.maxY);
      expect(touches(feet, b, 0)).toBe(true);
    }
  });

  it('pops a balloon when feet reach its weight, scores it, and ranks players', () => {
    const r = new BalloonRound(area, seeded(3));
    const a = { id: 'a', name: 'A', pos: at(-999, -999) }, b = { id: 'b', name: 'B', pos: at(-999, -999) };
    r.start(0, [a, b]);
    const [first, second] = r.balloons as [typeof r.balloons[0], typeof r.balloons[0]];
    b.pos = at(first.x + BALLOON.radius + BALLOON.body.halfW - 5, first.y + BALLOON.hover); // body edge touches it
    const pops = r.update(100, [a, b]);
    expect(pops).toHaveLength(1);
    expect(pops[0]).toMatchObject({ balloonId: first.id, playerId: 'b', points: first.points, t: 100 });
    expect(r.balloons.find((x) => x.id === first.id)).toBeUndefined();
    a.pos = at(second.x, second.y + BALLOON.hover);
    b.pos = at(-999, -999);
    r.update(200, [a, b]);
    expect(r.scores.get('a')).toBe(second.points);
    expect(r.pops).toHaveLength(2);
    expect(r.ranking()[0]!.points).toBe(Math.max(first.points, second.points));
  });
});

describe('world layouts', () => {
  const footprint = (p: { x: number; y: number }, o: { x: number; y: number; r: number }) => Math.hypot(p.x - o.x, (p.y - o.y) / VIEW.squash) - o.r;
  it('keeps props clear of the markers, the spawn point and each other', () => {
    for (const { props } of Object.values(LAYOUTS)) {
      for (const p of props) {
        expect(MARKER_KEEPOUT.some((k) => p.x + p.r > k.minX && p.x - p.r < k.maxX && p.y > k.minY && p.y < k.maxY)).toBe(false);
        expect(footprint(at(MATCH.spawn.x, MATCH.spawn.y), p)).toBeGreaterThan(MATCH.spawn.rx + 40);
        for (const q of props) if (q !== p) expect(footprint(p, q)).toBeGreaterThan(p.r + 60); // room to walk between
      }
    }
  });

  it('never spawns balloons in or on a bush', () => {
    const props = LAYOUTS.dreams!.props;
    const r = new BalloonRound({ bounds: WALK_BOUNDS, keepout: MARKER_KEEPOUT, obstacles: props }, seeded(11));
    for (let round = 0; round < 20; round++) {
      r.start(0, []);
      for (const b of r.balloons) for (const p of props) expect(footprint(at(b.x, b.y + BALLOON.hover), p)).toBeGreaterThanOrEqual(BALLOON.propGap);
      r.balloons.length = 0;
    }
  });
});

describe('balloon hitbox (round balloon vs character body)', () => {
  const c = at(900, 500);
  it('pops when any part of the body touches it, including standing "behind" it', () => {
    expect(touches(at(c.x, c.y + BALLOON.hover), c, 0)).toBe(true); // centred on the body
    expect(touches(at(c.x, c.y + BALLOON.body.height + BALLOON.radius - 2), c, 0)).toBe(true); // head just under it
    expect(touches(at(c.x, c.y - BALLOON.radius + 2), c, 0)).toBe(true); // feet just above it: body behind the balloon
    expect(touches(at(c.x + BALLOON.body.halfW + BALLOON.radius - 2, c.y + BALLOON.hover), c, 0)).toBe(true); // side
  });
  it('does not pop when the body is clearly beside it', () => {
    expect(touches(at(c.x + BALLOON.body.halfW + BALLOON.radius + 2, c.y + BALLOON.hover), c, 0)).toBe(false);
    expect(touches(at(c.x, c.y - BALLOON.radius - 2), c, 0)).toBe(false);
    expect(touches(at(c.x, c.y + BALLOON.body.height + BALLOON.radius + 2), c, 0)).toBe(false);
  });
});

describe('Scoreboard', () => {
  it('adds up totals, counts wins for everyone tied on top, and forgets removed players', () => {
    const s = new Scoreboard();
    const pop = (playerId: string, kind: 'normal' | 'gold') => ({ balloonId: 1, kind, color: '#fff', points: kind === 'gold' ? 3 : 1, playerId, playerName: playerId, at: at(0, 0), t: 0 });
    const colors = new Map([['a', '#f00'], ['b', '#0f0']]);
    s.recordRound({ game: 'balloons', worldId: 'x', endedAt: 0, scores: [{ playerId: 'a', name: 'A', points: 3 }, { playerId: 'b', name: 'B', points: 3 }], pops: [pop('a', 'gold'), pop('b', 'normal'), pop('b', 'normal'), pop('b', 'normal')] }, colors);
    s.recordRound({ game: 'balloons', worldId: 'y', endedAt: 0, scores: [{ playerId: 'b', name: 'B', points: 1 }, { playerId: 'a', name: 'A', points: 0 }], pops: [pop('b', 'normal')] }, colors);
    const [first, second] = s.ranking();
    expect(first).toMatchObject({ playerId: 'b', total: 4, pops: 4, gold: 0, rounds: 2, wins: 2, best: 3, color: '#0f0' });
    expect(second).toMatchObject({ playerId: 'a', total: 3, pops: 1, gold: 1, rounds: 2, wins: 1, best: 3 });
    s.remove('a');
    expect(s.ranking()).toHaveLength(1);
    expect(s.history).toHaveLength(2);
  });
});

describe('Match', () => {
  const player = (id: string, x: number, y: number): MatchPlayer => ({ id, name: id.toUpperCase(), color: '#fff', motion: new PlayerMotion(x, y), active: true });

  it('runs lobby -> intro -> countdown -> play -> results -> lobby and keeps the totals', () => {
    const m = new Match(seeded(5));
    const ended: RoundResult[] = [];
    m.onRoundEnd = (r) => ended.push(r);
    const s0 = m.state();
    expect(s0.phase).toBe('lobby');
    expect(s0.timeLeft).toBeNull();
    expect(s0.crowned).toEqual([]);
    const portal = s0.portals[0]!;
    const a = player('a', portal.x * WORLD_W, portal.y * WORLD_H);
    const dt = 1 / 60;
    let now = 0;
    const run = (seconds: number) => { for (let t = 0; t < seconds; t += dt) { now += dt * 1000; m.step(dt, now, [a]); } };

    run(VOTE.unanimousSeconds + 0.1);
    expect(m.state()).toMatchObject({ phase: 'intro', world: portal.world, portals: [] });
    expect(a.motion.pos).toEqual({ x: MATCH.spawn.x + MATCH.spawn.rx, y: MATCH.spawn.y }); // regrouped

    run(MATCH.introS + MATCH.countdownS + 0.1);
    const play = m.state();
    expect(play.phase).toBe('play');
    expect(play.crowned).toEqual([]);
    expect(play.props).toHaveLength(LAYOUTS.dreams!.props.length); // bushes of the world being played
    expect(play.balloons.length).toBe(BALLOON.target(1));

    // walk onto the first balloon
    const b = play.balloons[0]!;
    a.motion.teleport(b.x * WORLD_W, b.y * WORLD_H + BALLOON.hover);
    const pops = m.step(dt, (now += 16), [a]);
    expect(pops).toHaveLength(1);
    expect(m.status('a', 1)).toMatchObject({ phase: 'play', points: b.points, world: portal.world.name });

    run(BALLOON.roundSeconds);
    const res = m.state();
    expect(res.phase).toBe('results');
    expect(res.crowned).toEqual(['a']); // the winner gets the crown
    expect(res.scores[0]).toMatchObject({ playerId: 'a', name: 'A' });
    expect(res.totals[0]!.total).toBe(res.scores[0]!.points);
    expect(ended).toHaveLength(1);
    expect(ended[0]).toMatchObject({ game: 'balloons', worldId: portal.world.id, scores: [{ playerId: 'a', points: res.scores[0]!.points }] });
    expect(ended[0]!.startedAt).toBeGreaterThan(0);

    run(MATCH.resultsS + 0.1);
    const back = m.state();
    expect(back.phase).toBe('lobby');
    expect(back.portals).toHaveLength(Math.min(VOTE.portals, PLAYABLE.length));
    expect(back.props).toEqual([]); // no bushes in the lobby
    expect(back.totals).toHaveLength(1);
    expect(back.crowned).toEqual(['a']); // still crowned in the lobby

    expect(m.status('a', 1)).toMatchObject({ phase: 'lobby', rank: 1, total: res.totals[0]!.total });

    // next round: the winner keeps the crown while defending it
    a.motion.teleport(back.portals[0]!.x * WORLD_W, back.portals[0]!.y * WORLD_H);
    run(VOTE.unanimousSeconds + 0.1);
    expect(m.state()).toMatchObject({ phase: 'intro', crowned: ['a'] });
    run(MATCH.introS + MATCH.countdownS + 0.1);
    expect(m.state()).toMatchObject({ phase: 'play', crowned: ['a'] });
    run(BALLOON.roundSeconds);
    expect(m.state()).toMatchObject({ phase: 'results', crowned: [] }); // played again, scored 0: crown gone
  });

  it('keeps the crown through the next round you play; sitting out keeps it; knockCrown takes it off', () => {
    const m = new Match(seeded(5));
    const a = player('a', 0, 0), b = player('b', 0, 0);
    const portal = m.state().portals[0]!;
    const dt = 1 / 60;
    let now = 0;
    const run = (seconds: number, ps: MatchPlayer[]) => { for (let t = 0; t < seconds; t += dt) { now += dt * 1000; m.step(dt, now, ps); } };
    const playRound = (ps: MatchPlayer[], scorer: MatchPlayer | null) => {
      ps.forEach((p) => p.motion.teleport(portal.x * WORLD_W, portal.y * WORLD_H));
      run(VOTE.unanimousSeconds + 0.1, ps);
      run(MATCH.introS + MATCH.countdownS + 0.1, ps);
      if (scorer) {
        const bl = m.state().balloons[0]!;
        scorer.motion.teleport(bl.x * WORLD_W, bl.y * WORLD_H + BALLOON.hover);
        m.step(dt, (now += 16), ps);
        scorer.motion.teleport(MATCH.spawn.x, MATCH.spawn.y + 200); // away from the other balloons
      }
      run(BALLOON.roundSeconds, ps);
      expect(m.state().phase).toBe('results');
      run(MATCH.resultsS + 0.1, ps);
    };
    playRound([a, b], a);
    expect(m.state().crowned).toEqual(['a']);
    playRound([b], b); // a sits this one out: keeps the crown, b wins one too
    expect([...m.state().crowned].sort()).toEqual(['a', 'b']);
    expect(m.knockCrown('a')).toBe(true);
    expect(m.knockCrown('a')).toBe(false);
    expect(m.state().crowned).toEqual(['b']);
    m.removePlayer('b'); // gone for good: crown gone too
    expect(m.state().crowned).toEqual([]);
  });

  it('crowns everyone tied on top, nobody with 0 points', () => {
    expect(roundWinners([{ playerId: 'a', points: 5 }, { playerId: 'b', points: 7 }, { playerId: 'c', points: 7 }])).toEqual(['b', 'c']);
    expect(roundWinners([{ playerId: 'a', points: 0 }])).toEqual([]);
    expect(roundWinners([])).toEqual([]);
  });

  it('ignores disconnected players for votes', () => {
    const m = new Match(seeded(5));
    const p = m.state().portals[0]!;
    const gone = { ...player('a', p.x * WORLD_W, p.y * WORLD_H), active: false };
    for (let i = 0; i < 600; i++) m.step(1 / 60, i * 16, [gone]);
    expect(m.state().phase).toBe('lobby');
  });
});
