import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Highscores, parsePeriod, portalRows } from './highscores.ts';
import type { RoundResult } from './match/scoreboard.ts';

const round = (endedAt: number, scores: [string, string, number][]): RoundResult =>
  ({ game: 'balloons', worldId: 'dreams', endedAt, scores: scores.map(([playerId, name, points]) => ({ playerId, name, points })), pops: [] });
const okJson = (body: unknown) => async () => ({ ok: true, status: 200, json: async () => body });
const opts = { url: 'http://portal:4310/', period: 'weekly' as const, timeoutMs: 100 };

describe('highscores', () => {
  it('parses the period, default weekly', () => {
    expect(parsePeriod('monthly')).toBe('monthly');
    expect(parsePeriod('all-time')).toBe('all-time');
    expect(parsePeriod(undefined)).toBe('weekly');
    expect(parsePeriod('yearly')).toBe('weekly');
  });

  it('maps portal rows to connected players, ties share a rank, top 10 only', () => {
    const rows = Array.from({ length: 12 }, (_, i) => ({ id: `p${i}`, nickname: `N${i}`, points: i < 2 ? 50 : 40 - i }));
    const out = portalRows(rows, [{ id: 'g1', name: 'x', portalId: 'p1' }, { id: 'g2', name: 'y', portalId: null }]);
    expect(out).toHaveLength(10);
    expect(out.slice(0, 3).map((r) => r.rank)).toEqual([1, 1, 3]);
    expect(out[1]).toEqual({ rank: 1, name: 'N1', points: 50, playerId: 'g1' });
    expect(out[0]!.playerId).toBeNull();
  });

  it('without a portal: best round per player, connected players marked, zeros left out', () => {
    const h = new Highscores({ ...opts, url: '' });
    h.recordRound(round(1, [['a', 'Ann', 5], ['b', 'Bo', 9], ['c', 'Cy', 0]]));
    h.recordRound(round(2, [['a', 'Ann', 12], ['b', 'Bo', 3]]));
    const msg = h.message([{ id: 'a', name: 'Ann', portalId: null }]);
    expect(msg).toEqual({ title: 'Best scores', source: 'local', rows: [
      { rank: 1, name: 'Ann', points: 12, playerId: 'a' },
      { rank: 2, name: 'Bo', points: 9, playerId: null },
    ] });
  });

  it('keeps one row per name when a player comes back with a new id', () => {
    const h = new Highscores({ ...opts, url: '' });
    h.recordRound(round(1, [['old-id', 'Liam', 8]]));
    h.recordRound(round(2, [['new-id', 'liam ', 5], ['b', 'Bo', 3]]));
    const msg = h.message([{ id: 'new-id', name: 'Liam', portalId: null }]);
    expect(msg.rows).toEqual([
      { rank: 1, name: 'Liam', points: 8, playerId: 'new-id' },
      { rank: 2, name: 'Bo', points: 3, playerId: null },
    ]);
  });

  it('reads the portal board, and falls back to today when it fails', async () => {
    const urls: string[] = [];
    let fail = false;
    const fetchFn = async (url: string) => {
      urls.push(url);
      if (fail) throw new Error('ECONNREFUSED');
      return { ok: true, status: 200, json: async () => [{ id: 'p1', nickname: 'Dee', points: 30 }] };
    };
    const logs: string[] = [];
    const h = new Highscores(opts, fetchFn, (m) => logs.push(m));
    h.recordRound(round(1, [['a', 'Ann', 4]]));
    await h.refresh();
    expect(urls[0]).toBe('http://portal:4310/api/leaderboard?period=weekly');
    expect(h.message([{ id: 'a', name: 'Ann', portalId: 'p1' }])).toEqual({ title: 'This week', source: 'portal', rows: [{ rank: 1, name: 'Dee', points: 30, playerId: 'a' }] });
    fail = true;
    await h.refresh();
    expect(h.message([]).source).toBe('local');
    expect(logs).toHaveLength(2);
  });

  it('rejects a malformed portal response', async () => {
    const h = new Highscores(opts, okJson({ error: 'nope' }), () => {});
    await h.refresh();
    expect(h.message([]).source).toBe('local');
  });

  it('saves the local board to its file and reads it back after a restart', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'hs-')), 'sub', 'highscores.json');
    const a = new Highscores({ ...opts, url: '', file }, fetch, () => {});
    a.recordRound(round(1, [['a', 'Ann', 7], ['b', 'Bo', 4]]));
    a.recordRound(round(2, [['a', 'Ann', 3]])); // not better: nothing changes
    expect(JSON.parse(readFileSync(file, 'utf8'))).toHaveLength(2);
    const b = new Highscores({ ...opts, url: '', file }, fetch, () => {}); // "restart"
    expect(b.message([]).rows.map((r) => [r.name, r.points])).toEqual([['Ann', 7], ['Bo', 4]]);
  });

  it('starts empty on a missing or broken file, without crashing', () => {
    const dir = mkdtempSync(join(tmpdir(), 'hs-'));
    const logs: string[] = [];
    expect(new Highscores({ ...opts, url: '', file: join(dir, 'none.json') }, fetch, (m) => logs.push(m)).message([]).rows).toEqual([]);
    expect(logs).toEqual([]); // missing = normal first start
    writeFileSync(join(dir, 'bad.json'), '{oops');
    expect(new Highscores({ ...opts, url: '', file: join(dir, 'bad.json') }, fetch, (m) => logs.push(m)).message([]).rows).toEqual([]);
    expect(logs[0]).toMatch(/could not read/);
  });
});
