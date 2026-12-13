import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { RoundResult } from './match/scoreboard.ts';

/**
 * Bridge to `Parts/PlayerPortal` (the leaderboard). The portal hands each phone a signed token
 * (`?portal=` on the phone URL); the phone sends it in `join`. After a round the server POSTs one
 * result per portal player to the portal's `/api/finish`. Fire-and-forget: never blocks or breaks the game.
 */

export type LeaderboardOptions = {
  /** Portal base URL as seen from this server, e.g. http://host.docker.internal:4310. Empty = disabled. */
  url: string;
  /** The portal's GAME_SECRET (signs tokens, authorises /api/finish). */
  secret: string;
  /** `room` sent to the portal (may be empty). */
  room: string;
  timeoutMs: number;
};

/** Body of the portal's POST /api/finish. */
export type FinishBody = { matchId: string; playerId: string; world: string; room: string; points: number; placement: number; started?: number };

type Fetch = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal: AbortSignal }) => Promise<{ ok: boolean; status: number }>;

/** Portal player id from a portal token (`base64url(JSON{id,nickname,exp}).base64url(hmac)`), or null if missing, forged or expired. */
export function verifyPortalToken(token: unknown, secret: string, now: number): { id: string; nickname: string } | null {
  if (!secret || typeof token !== 'string' || token.length > 1024) return null;
  const [body, sig, extra] = token.split('.');
  if (!body || !sig || extra !== undefined) return null;
  const want = createHmac('sha256', secret).update(body).digest();
  const got = Buffer.from(sig, 'base64url');
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  try {
    const c = JSON.parse(Buffer.from(body, 'base64url').toString()) as { id?: unknown; nickname?: unknown; exp?: unknown };
    if (typeof c.id !== 'string' || !c.id || typeof c.exp !== 'number' || c.exp <= now) return null;
    return { id: c.id, nickname: typeof c.nickname === 'string' ? c.nickname : '' };
  } catch {
    return null;
  }
}

/**
 * One portal result per player that has a portal id. placement = 1 + number of players with more points
 * (ties share a place). Players without a portal id are skipped.
 */
export function roundEntries(result: RoundResult, portalIds: ReadonlyMap<string, string>, matchId: string, room: string): FinishBody[] {
  return result.scores.flatMap((s) => {
    const playerId = portalIds.get(s.playerId);
    if (!playerId) return [];
    const placement = 1 + result.scores.filter((o) => o.points > s.points).length;
    return [{ matchId, playerId, world: result.worldId || result.game, room, points: Math.max(0, Math.round(s.points)), placement, started: result.startedAt }];
  });
}

export type Leaderboard = {
  enabled: boolean;
  /** Portal player id for a join token, or null (also when disabled). */
  verify(token: unknown, now: number): string | null;
  /** Send a finished round. Resolves when all posts settled; never rejects. */
  submit(result: RoundResult, portalIds: ReadonlyMap<string, string>, notify?: (playerId: string, success: boolean) => void): Promise<void>;
};

export function createLeaderboard(opts: LeaderboardOptions, fetchFn: Fetch = fetch, log: (msg: string) => void = console.log): Leaderboard {
  const base = opts.url.replace(/\/+$/, '');
  const enabled = !!base && !!opts.secret;
  return {
    enabled,
    verify: (token, now) => (enabled ? verifyPortalToken(token, opts.secret, now)?.id ?? null : null),
    async submit(result, portalIds, notify) {
      if (!enabled) return;
      const matchId = `pc-${result.endedAt}-${randomBytes(4).toString('hex')}`;
      const entries = roundEntries(result, portalIds, matchId, opts.room);
      const skipped = result.scores.length - entries.length;
      const send = async (body: FinishBody, attempt = 0): Promise<string> => {
        try {
          const res = await fetchFn(`${base}/api/finish`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', authorization: `Bearer ${opts.secret}` },
            body: JSON.stringify(body),
            signal: AbortSignal.timeout(opts.timeoutMs),
          });
          if (notify && res.status >= 500 && attempt < 2) {
            await new Promise(resolve => setTimeout(resolve, 300 * (attempt + 1)));
            return send(body, attempt + 1);
          }
          return res.ok ? 'ok' : `HTTP ${res.status}`;
        } catch (err) {
          if (notify && attempt < 2) {
            await new Promise(resolve => setTimeout(resolve, 300 * (attempt + 1)));
            return send(body, attempt + 1);
          }
          return (err as Error).name === 'TimeoutError' ? 'timeout' : (err as Error).message;
        }
      };
      const outcomes = await Promise.all(entries.map(async body => {
        const outcome = await send(body);
        notify?.(body.playerId, outcome === 'ok');
        return outcome;
      }));
      const failed = outcomes.filter((o) => o !== 'ok');
      log(`leaderboard ${matchId}: ${entries.length - failed.length}/${entries.length} sent, ${skipped} without portal${failed.length ? ` (failed: ${[...new Set(failed)].join(', ')})` : ''}`);
    },
  };
}
