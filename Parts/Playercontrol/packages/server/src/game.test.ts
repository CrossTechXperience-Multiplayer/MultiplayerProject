import { describe, expect, it } from 'vitest';
import { LEAVE, MARKER_KEEPOUT, MOTION, WALK_BOUNDS, WORLD_H, WORLD_W, onLeaveField, SKINS, type JoinedMsg } from '@playercontrol/shared';
import { MATCH } from './match/match.ts';
import { VOTE } from './match/lobby.ts';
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

describe('aim pointer', () => {
  it('sends the raw aim point while fresh, none when stale or disconnected', () => {
    const g = new Game(opts);
    g.join('a', { name: 'A' }, 0);
    expect(g.snapshot(0).players[0]).toMatchObject({ ax: null, ay: null });
    g.aim('a', { x: 0.02, y: 0.03, conf: 1, t: 0 }, 100); // on a marker: the walk target moves off it, the pointer doesn't
    expect(g.snapshot(200).players[0]).toMatchObject({ ax: 0.02, ay: 0.03 });
    g.aim('a', { x: 2, y: -1, conf: 1, t: 0 }, 300);
    expect(g.snapshot(300).players[0]).toMatchObject({ ax: 1, ay: 0 }); // clamped
    expect(g.snapshot(300 + opts.aimTimeoutMs + 1).players[0]).toMatchObject({ ax: null, ay: null }); // stale
    g.aim('a', { x: 0.5, y: 0.5, conf: 1, t: 0 }, 2000);
    g.disconnect('a', 2000);
    expect(g.snapshot(2000).players[0]).toMatchObject({ ax: null, ay: null });
  });
});

describe('leave field', () => {
  const centre = { x: (LEAVE.x + LEAVE.w / 2) / WORLD_W, y: (LEAVE.y + LEAVE.h / 2) / WORLD_H };
  /** Aim at (x, y) and step for `seconds`; returns the time t afterwards. */
  const walk = (g: Game, x: number, y: number, seconds: number, t0: number, each?: (t: number) => void) => {
    let t = t0;
    for (let i = 0; i < seconds * 60; i++) { t += 1000 / 60; g.aim('a', { x, y, conf: 1, t }, t); g.step(1 / 60, t); each?.(t); }
    return t;
  };

  it('is walkable, clear of the markers, the spawn and the portal', () => {
    const r = { minX: LEAVE.x, maxX: LEAVE.x + LEAVE.w, minY: LEAVE.y, maxY: LEAVE.y + LEAVE.h };
    expect(r.minX).toBeGreaterThan(WALK_BOUNDS.minX);
    expect(r.minY).toBeGreaterThan(WALK_BOUNDS.minY);
    for (const k of MARKER_KEEPOUT) expect(r.minX < k.maxX && r.maxX > k.minX && r.minY < k.maxY && r.maxY > k.minY).toBe(false);
    expect(onLeaveField({ x: MATCH.spawn.x - MATCH.spawn.rx, y: MATCH.spawn.y })).toBe(false);
    expect(r.maxX).toBeLessThan(WORLD_W / 2 - VOTE.dx / 2); // left of the (centred) portal pad
  });

  it(`counts down on the phone and removes the player after ${LEAVE.seconds} s`, () => {
    const g = new Game(opts);
    g.join('a', { name: 'A' }, 0);
    const shown = new Set<number>();
    walk(g, centre.x, centre.y, 12, 0, () => { const l = g.statusFor('a')?.leaving; if (l) shown.add(l); });
    expect([...shown].sort()).toEqual([1, 2, 3]);
    expect(g.players.size).toBe(0);
    expect(g.takeLeft()).toEqual(['a']);
    expect(g.takeLeft()).toEqual([]);
    expect(g.statusFor('a')).toBeNull();
  });

  it('resets when stepping off', () => {
    const g = new Game(opts);
    g.join('a', { name: 'A' }, 0);
    let t = 0;
    // walk onto the field, stay half the time, then walk off
    while (g.snapshot(t).players[0]!.leave < 0.5) t = walk(g, centre.x, centre.y, 1 / 60, t);
    expect(g.players.size).toBe(1);
    t = walk(g, 0.5, 0.7, 4, t);
    expect(g.snapshot(t).players[0]!.leave).toBe(0);
    expect(g.statusFor('a')!.leaving).toBeNull();
  });

  it('gives the first 10 players 10 different default colours', () => {
    const g = new Game(opts);
    const skins = new Set<string>();
    for (let i = 0; i < 10; i++) skins.add((g.join(`s${i}`, { name: `P${i}` }, 0) as JoinedMsg).skin);
    expect(skins.size).toBe(10);
    expect([...skins].every((id) => SKINS.some((s) => s.id === id))).toBe(true);
  });

  it('swaps a taken random default for a free colour, but keeps a skin the player chose', () => {
    const g = new Game(opts);
    g.join('a', { name: 'A', skin: 'hero-red', skinPicked: true }, 0);
    const kept = g.join('b', { name: 'B', skin: 'hero-red', skinPicked: false }, 0) as JoinedMsg;
    expect(kept.skin).not.toBe('hero-red'); // only the default: swapped
    const chosen = g.join('c', { name: 'C', skin: 'hero-red', skinPicked: true }, 0) as JoinedMsg;
    expect(chosen.skin).toBe('hero-red'); // a real choice is kept even if someone has it
  });

  it('uses the character picked on the phone, falls back for unknown ones, keeps it on rejoin', () => {
    SKINS.push({ id: 'test-a', name: 'A', rig: false }, { id: 'test-b', name: 'B', rig: false });
    try {
      const g = new Game(opts);
      const picked = g.join('a', { name: 'A', skin: 'test-b' }, 0) as JoinedMsg;
      expect(picked.skin).toBe('test-b');
      expect(g.snapshot(0).players[0]!.skin).toBe('test-b');

      const unknown = g.join('b', { name: 'B', skin: 'nope' }, 0) as JoinedMsg;
      expect(SKINS.map((s) => s.id)).toContain(unknown.skin);

      g.disconnect('a', 0);
      expect((g.join('c', { name: 'A', rejoinId: picked.id }, 1000) as JoinedMsg).skin).toBe('test-b');
    } finally {
      SKINS.splice(SKINS.length - 2, 2);
    }
  });
});

describe('feel (phone vibration)', () => {
  it('goes only to the player\'s own connected phone', () => {
    const g = new Game(opts);
    const a = g.join('sa', { name: 'A' }, 0) as JoinedMsg;
    const b = g.join('sb', { name: 'B' }, 0) as JoinedMsg;
    g.feel(a.id, 'gold');
    g.disconnect('sb', 0);
    g.feel(b.id, 'pop'); // disconnected: dropped
    expect(g.takeFeels()).toEqual([{ socketId: 'sa', kind: 'gold' }]);
    expect(g.takeFeels()).toEqual([]);
  });

  it('tells phones when they gain or lose the crown', () => {
    const g = new Game(opts);
    const a = g.join('sa', { name: 'A' }, 0) as JoinedMsg;
    const b = g.join('sb', { name: 'B' }, 0) as JoinedMsg;
    (g.match as unknown as { crowned: string[] }).crowned = [b.id];
    g.crownFeels(new Set([a.id]));
    expect(g.takeFeels()).toEqual([{ socketId: 'sb', kind: 'crown' }, { socketId: 'sa', kind: 'uncrown' }]);
  });

  it('buzzes stun on the phone of a player hit by a fire rune', () => {
    const g = new Game(opts);
    const a = g.join('sa', { name: 'A' }, 0) as JoinedMsg;
    (g.match as unknown as { takeFx: () => unknown[] }).takeFx = () => [{ kind: 'hit', playerId: a.id, lost: 2, x: 0, y: 0 }, { kind: 'ignite', x: 0, y: 0 }];
    expect(g.takeFx()).toHaveLength(2);
    expect(g.takeFeels()).toEqual([{ socketId: 'sa', kind: 'stun' }]);
  });
});
