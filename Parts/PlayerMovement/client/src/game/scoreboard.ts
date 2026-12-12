import type { PopEvent } from './balloons';

/**
 * Overall scoreboard: totals across every round played this session,
 * plus the full history (which player popped which balloon, in which world).
 * Lives outside the scenes so it survives lobby → world → lobby.
 * Later the server owns this; the leaderboard page can read `ranking()` / `history`.
 */

export interface ScoreEntry {
  playerId: string;
  name: string;
  color: number;
  total: number; // all points ever
  pops: number; // balloons popped
  gold: number; // gold balloons popped
  rounds: number; // rounds played
  wins: number; // rounds won (ties count for everyone on top)
  best: number; // best single round
}

export interface RoundResult {
  game: 'balloons';
  worldId: string;
  endedAt: number; // Date.now()
  scores: { playerId: string; name: string; points: number }[]; // sorted, best first
  pops: PopEvent[];
}

const entries = new Map<string, ScoreEntry>();
const history: RoundResult[] = [];

export const scoreboard = {
  history: history as readonly RoundResult[],

  /** Store a finished round and add it to everyone's totals. */
  recordRound(result: RoundResult, players: { id: string; name: string; color: number }[]) {
    history.push(result);
    const top = result.scores[0]?.points ?? 0;
    for (const s of result.scores) {
      const p = players.find((pl) => pl.id === s.playerId);
      const e = entries.get(s.playerId) ?? {
        playerId: s.playerId,
        name: s.name,
        color: p?.color ?? 0xffffff,
        total: 0,
        pops: 0,
        gold: 0,
        rounds: 0,
        wins: 0,
        best: 0,
      };
      const mine = result.pops.filter((ev) => ev.playerId === s.playerId);
      e.name = s.name;
      e.total += s.points;
      e.pops += mine.length;
      e.gold += mine.filter((ev) => ev.kind === 'gold').length;
      e.rounds += 1;
      if (top > 0 && s.points === top) e.wins += 1;
      e.best = Math.max(e.best, s.points);
      entries.set(s.playerId, e);
    }
  },

  /** Everyone, best first (total points, then wins, then pops). */
  ranking(): ScoreEntry[] {
    return [...entries.values()].sort((a, b) => b.total - a.total || b.wins - a.wins || b.pops - a.pops);
  },

  /** Forget a player who left (keeps their pops in the history). */
  remove(playerId: string) {
    entries.delete(playerId);
  },

  reset() {
    entries.clear();
    history.length = 0;
  },
};
