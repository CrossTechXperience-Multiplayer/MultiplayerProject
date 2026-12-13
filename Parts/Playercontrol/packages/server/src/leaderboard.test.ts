import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createLeaderboard, roundEntries, verifyPortalToken, type FinishBody } from './leaderboard.ts';
import type { RoundResult } from './match/scoreboard.ts';

const SECRET = 'test-secret';
const token = (claim: object, secret = SECRET) => {
  const body = Buffer.from(JSON.stringify(claim)).toString('base64url');
  return `${body}.${createHmac('sha256', secret).update(body).digest('base64url')}`;
};
const result: RoundResult = {
  game: 'balloons', worldId: 'forest', endedAt: 2000, startedAt: 1000, pops: [],
  scores: [{ playerId: 'a', name: 'A', points: 5 }, { playerId: 'b', name: 'B', points: 5 }, { playerId: 'c', name: 'C', points: 2 }, { playerId: 'd', name: 'D', points: 0 }],
};
const ids = new Map([['a', 'pa'], ['b', 'pb'], ['d', 'pd']]); // c joined without the portal
const opts = { url: 'http://portal:4310/', secret: SECRET, room: 'R', timeoutMs: 50 };

describe('verifyPortalToken', () => {
  it('accepts a valid token and rejects forged, expired or malformed ones', () => {
    expect(verifyPortalToken(token({ id: 'p1', nickname: 'Nova', exp: 10 }), SECRET, 5)).toEqual({ id: 'p1', nickname: 'Nova' });
    expect(verifyPortalToken(token({ id: 'p1', exp: 10 }, 'other'), SECRET, 5)).toBeNull();
    expect(verifyPortalToken(token({ id: 'p1', exp: 10 }), SECRET, 10)).toBeNull();
    expect(verifyPortalToken(token({ exp: 10 }), SECRET, 5)).toBeNull();
    expect(verifyPortalToken('x.y', SECRET, 5)).toBeNull();
    expect(verifyPortalToken(undefined, SECRET, 5)).toBeNull();
    expect(verifyPortalToken(token({ id: 'p1', exp: 10 }), '', 5)).toBeNull();
  });
});

describe('roundEntries', () => {
  it('maps portal players with shared placements and skips the rest', () => {
    expect(roundEntries(result, ids, 'm1', 'R')).toEqual([
      { matchId: 'm1', playerId: 'pa', world: 'forest', room: 'R', points: 5, placement: 1, started: 1000 },
      { matchId: 'm1', playerId: 'pb', world: 'forest', room: 'R', points: 5, placement: 1, started: 1000 },
      { matchId: 'm1', playerId: 'pd', world: 'forest', room: 'R', points: 0, placement: 4, started: 1000 },
    ]);
  });
});

describe('createLeaderboard', () => {
  it('retries with the same match ID before notifying the phone', async () => {
    const sent: string[] = [];
    const confirmations: boolean[] = [];
    const bridge = createLeaderboard(opts, async (_, init) => {
      sent.push(init.body);
      return sent.length === 1 ? { ok: false, status: 503 } : { ok: true, status: 200 };
    }, () => {});
    await bridge.submit(result, new Map([['a','pa']]), (_, ok) => confirmations.push(ok));
    expect(sent).toEqual([sent[0], sent[0]]);
    expect(confirmations).toEqual([true]);
  });
  it('posts each portal player to /api/finish with the secret, and logs failures without throwing', async () => {
    const calls: { url: string; auth: string; body: FinishBody }[] = [];
    const logs: string[] = [];
    const lb = createLeaderboard(opts, async (url, init) => {
      const body = JSON.parse(init.body) as FinishBody;
      calls.push({ url, auth: init.headers.authorization!, body });
      if (body.playerId === 'pb') throw new Error('ECONNREFUSED');
      return { ok: body.playerId === 'pa', status: body.playerId === 'pa' ? 200 : 410 };
    }, (m) => logs.push(m));
    expect(lb.enabled).toBe(true);
    await expect(lb.submit(result, ids)).resolves.toBeUndefined();
    expect(calls.map((c) => c.url)).toEqual(Array(3).fill('http://portal:4310/api/finish'));
    expect(calls.every((c) => c.auth === `Bearer ${SECRET}`)).toBe(true);
    expect(new Set(calls.map((c) => c.body.matchId)).size).toBe(1);
    expect(calls[0]!.body.matchId).toMatch(/^pc-2000-[0-9a-f]{8}$/);
    expect(logs).toHaveLength(1);
    expect(logs[0]).toContain('1/3 sent, 1 without portal');
    expect(logs[0]).toContain('ECONNREFUSED');
    expect(logs[0]).toContain('HTTP 410');
  });

  it('gives up after the timeout', async () => {
    const logs: string[] = [];
    const lb = createLeaderboard(opts, (_url, init) => new Promise((_ok, fail) => {
      init.signal.addEventListener('abort', () => fail(init.signal.reason));
    }), (m) => logs.push(m));
    await lb.submit(result, new Map([['a', 'pa']]));
    expect(logs[0]).toContain('timeout');
  });

  it('is off without url or secret: no tokens accepted, nothing sent', async () => {
    let sent = 0;
    const lb = createLeaderboard({ ...opts, url: '' }, async () => { sent++; return { ok: true, status: 200 }; }, () => {});
    expect(lb.enabled).toBe(false);
    expect(lb.verify(token({ id: 'p1', exp: Infinity }), 0)).toBeNull();
    await lb.submit(result, ids);
    expect(sent).toBe(0);
  });
});
