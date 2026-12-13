import { describe, expect, it } from 'vitest';
import { SlowPings } from './ping.ts';

describe('SlowPings', () => {
  it('warns over the limit, once per interval per player, and ignores junk', () => {
    const s = new SlowPings(150, 10_000);
    expect(s.report('a', 'Ann', 90, 0)).toBeNull();
    expect(s.report('a', 'Ann', 'x', 0)).toBeNull();
    expect(s.report('a', 'Ann', 240.4, 0)).toBe('slow network: Ann ping 240 ms');
    expect(s.report('a', 'Ann', 300, 5_000)).toBeNull();
    expect(s.report('b', 'Bo', 300, 5_000)).not.toBeNull(); // other player
    expect(s.report('a', 'Ann', 300, 10_000)).not.toBeNull();
  });
});
