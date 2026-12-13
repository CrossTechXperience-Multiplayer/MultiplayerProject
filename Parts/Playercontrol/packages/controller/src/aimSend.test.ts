import { describe, expect, it } from 'vitest';
import { AimSender, PingStats } from './aimSend.ts';

describe('AimSender', () => {
  const opts = { hz: 20, minMove: 0.002, keepAliveMs: 500 };
  const a = (x: number, conf = 1) => ({ x, y: 0.5, conf });

  it('sends the first aim, then at most hz per second', () => {
    const s = new AimSender(opts);
    expect(s.take(a(0.1), 0)).toBe(true);
    expect(s.take(a(0.2), 30)).toBe(false); // < 50 ms
    expect(s.take(a(0.2), 50)).toBe(true);
  });

  it('skips tiny moves, but keeps alive every keepAliveMs', () => {
    const s = new AimSender(opts);
    s.take(a(0.5), 0);
    expect(s.take(a(0.501), 100)).toBe(false); // 0.001 < minMove
    expect(s.take(a(0.501), 499)).toBe(false);
    expect(s.take(a(0.501), 500)).toBe(true); // keep-alive
    expect(s.take(a(0.505), 560)).toBe(true); // real move
  });

  it('sends when conf changes', () => {
    const s = new AimSender(opts);
    s.take(a(0.5, 1), 0);
    expect(s.take(a(0.5, 0.5), 60)).toBe(true);
  });
});

describe('PingStats', () => {
  it('keeps the last and the worst of the last n', () => {
    const p = new PingStats(3);
    expect(p.last).toBeNull();
    for (const ms of [40, 300, 50, 60]) p.add(ms);
    expect(p.last).toBe(60);
    expect(p.max).toBe(300);
    p.add(70);
    expect(p.max).toBe(70); // 300 dropped out
  });
});
