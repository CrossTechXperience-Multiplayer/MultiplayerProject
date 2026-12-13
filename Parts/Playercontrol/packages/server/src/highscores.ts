import type { HighscoreRow, HighscoresMsg } from '@playercontrol/shared';
import type { RoundResult } from './match/scoreboard.ts';

/**
 * The highscore board in the lobby. Source: the PlayerPortal leaderboard (`GET {url}/api/leaderboard?period=`,
 * best single round per registered player, top 10). Fallback when no portal is set or it can't be reached:
 * this server's own best round per player since it started ("Today", in memory).
 */

export type Period = 'weekly' | 'monthly' | 'all-time';
export type HighscoreOptions = { url: string; period: Period; timeoutMs: number };
/** A row of the portal's /api/leaderboard. */
type PortalRow = { id: string; nickname: string; points: number };
/** Who is playing now: game player id, name, and portal player id (null = not via the portal). */
export type Identity = { id: string; name: string; portalId: string | null };

/** Same name, any case and spacing = same player on the "Today" list. */
const nameKey = (name: string) => name.trim().toLowerCase();
type Fetch = (url: string, init: { signal: AbortSignal }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export const TOP = 10;
const TITLES: Record<Period, string> = { weekly: 'This week', monthly: 'This month', 'all-time': 'All time' };

export function parsePeriod(raw: string | undefined): Period {
  return raw === 'monthly' || raw === 'all-time' ? raw : 'weekly';
}

/** Rank = 1 + number of rows with more points (ties share a rank). Input must be sorted by points, descending. */
function ranked<T extends { points: number }>(rows: T[]): (T & { rank: number })[] {
  return rows.map((r) => ({ ...r, rank: 1 + rows.filter((o) => o.points > r.points).length }));
}

/** Portal rows -> board rows; `playerId` = the connected game player with that portal id, if any. */
export function portalRows(rows: readonly PortalRow[], players: readonly Identity[]): HighscoreRow[] {
  const byPortal = new Map(players.flatMap((p) => (p.portalId ? [[p.portalId, p.id] as const] : [])));
  return ranked(rows.slice(0, TOP).map((r) => ({ name: r.nickname, points: r.points, playerId: byPortal.get(r.id) ?? null })));
}

const isPortalRows = (v: unknown): v is PortalRow[] =>
  Array.isArray(v) && v.every((r) => r && typeof r.id === 'string' && typeof r.nickname === 'string' && typeof r.points === 'number');

export class Highscores {
  /** Best round per player name since start: name key -> { name, points, at }. Keyed by name, so a phone that reloads (new id) keeps one row. */
  private local = new Map<string, { name: string; points: number; at: number }>();
  /** Last good portal top 10, or null (no portal, or the last fetch failed). */
  private portal: PortalRow[] | null = null;
  private base: string;

  constructor(private opts: HighscoreOptions, private fetchFn: Fetch = fetch, private log: (msg: string) => void = console.log) {
    this.base = opts.url.replace(/\/+$/, '');
  }

  get usesPortal(): boolean { return !!this.base; }

  /** Keep each player's best round (local fallback list). */
  recordRound(result: RoundResult): void {
    for (const s of result.scores) {
      const key = nameKey(s.name);
      const old = this.local.get(key);
      if (!old || s.points > old.points) this.local.set(key, { name: s.name, points: s.points, at: result.endedAt });
    }
  }

  /** Fetch the portal's top 10. Never rejects; on failure the board falls back to the local list. */
  async refresh(): Promise<void> {
    if (!this.base) return;
    const ok = this.portal !== null;
    try {
      const res = await this.fetchFn(`${this.base}/api/leaderboard?period=${this.opts.period}`, { signal: AbortSignal.timeout(this.opts.timeoutMs) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = await res.json();
      if (!isPortalRows(body)) throw new Error('unexpected response');
      this.portal = body;
      if (!ok) this.log(`highscores: portal ${this.opts.period} top ${body.length}`);
    } catch (err) {
      this.portal = null;
      if (ok) this.log(`highscores: portal unreachable (${(err as Error).message}), showing today's best`);
    }
  }

  /** The board for the display. Portal list when available (even if empty), else today's local best. */
  message(players: readonly Identity[]): HighscoresMsg {
    if (this.portal) return { title: TITLES[this.opts.period], source: 'portal', rows: portalRows(this.portal, players) };
    const live = new Map(players.map((p) => [nameKey(p.name), p.id]));
    const best = [...this.local.entries()]
      .filter(([, b]) => b.points > 0)
      .sort(([, a], [, b]) => b.points - a.points || a.at - b.at)
      .slice(0, TOP)
      .map(([key, b]) => ({ name: b.name, points: b.points, playerId: live.get(key) ?? null }));
    return { title: 'Today', source: 'local', rows: ranked(best) };
  }
}
