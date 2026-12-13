import { describe, expect, it } from 'vitest';
import type { StatusMsg } from '@playercontrol/shared';
import { LostTracking, PATTERNS, statusBuzz } from './haptics.ts';

const st = (over: Partial<StatusMsg>): StatusMsg => ({ phase: 'lobby', timeLeft: null, world: null, points: 0, total: 0, rank: null, players: 1, leaving: null, ...over });

describe('haptics', () => {
  it('has a short, valid pattern for every kind', () => {
    for (const p of Object.values(PATTERNS)) {
      expect(p.length % 2).toBe(1); // ends on a buzz
      expect(p.every((ms) => ms > 0 && ms <= 400)).toBe(true);
    }
  });

  it('ticks per countdown second and buzzes "go" when play starts', () => {
    expect(statusBuzz(st({ phase: 'intro' }), st({ phase: 'countdown', timeLeft: 3 }))).toBe('tick');
    expect(statusBuzz(st({ phase: 'countdown', timeLeft: 3 }), st({ phase: 'countdown', timeLeft: 3 }))).toBeNull();
    expect(statusBuzz(st({ phase: 'countdown', timeLeft: 3 }), st({ phase: 'countdown', timeLeft: 2 }))).toBe('tick');
    expect(statusBuzz(st({ phase: 'countdown', timeLeft: 1 }), st({ phase: 'play', timeLeft: 45 }))).toBe('go');
    expect(statusBuzz(st({ phase: 'play', timeLeft: 45 }), st({ phase: 'play', timeLeft: 44 }))).toBeNull();
  });

  it('ticks per second on the leave field', () => {
    expect(statusBuzz(st({}), st({ leaving: 3 }))).toBe('tick');
    expect(statusBuzz(st({ leaving: 3 }), st({ leaving: 3 }))).toBeNull();
    expect(statusBuzz(st({ leaving: 3 }), st({ leaving: 2 }))).toBe('tick');
  });

  it('reports tracking lost only after the delay, and found at once', () => {
    const t = new LostTracking(400);
    expect(t.update(false, 0)).toBeNull(); // not found yet: already lost, no change
    expect(t.update(true, 100)).toBe('found');
    expect(t.update(false, 200)).toBeNull();
    expect(t.update(true, 500)).toBeNull(); // short glitch: nothing
    expect(t.update(false, 600)).toBeNull();
    expect(t.update(false, 1000)).toBe('lost');
    expect(t.update(false, 2000)).toBeNull(); // once
    expect(t.update(true, 2100)).toBe('found');
  });
});
