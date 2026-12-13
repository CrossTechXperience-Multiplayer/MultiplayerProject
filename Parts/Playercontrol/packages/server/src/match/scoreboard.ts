import type { TotalScore } from '@playercontrol/shared';
import type { PopEvent } from './balloons.ts';

/**
 * Totals across every round since the server started, plus the full history
 * (from Parts/PlayerMovement `game/scoreboard.ts`). In memory only; finished rounds are also sent to Parts/PlayerPortal (`leaderboard.ts`) when configured.
 */
export interface RoundResult {
  game: 'balloons';
  worldId: string;
  endedAt: number; // Date.now()
  startedAt?: number; // when play began (the `now` passed to Match.step)
  scores: { playerId: string; name: string; points: number }[]; // sorted, best first
  pops: PopEvent[];
}

export class Scoreboard {
  readonly history: RoundResult[] = [];
  private entries = new Map<string, TotalScore>();

  /** Store a finished round and add it to everyone's totals. */
  recordRound(result: RoundResult, colors: ReadonlyMap<string, string>): void {
    this.history.push(result);
    const top = result.scores[0]?.points ?? 0;
    for (const s of result.scores) {
      const e = this.entries.get(s.playerId)
        ?? { playerId: s.playerId, name: s.name, color: colors.get(s.playerId) ?? '#888888', total: 0, pops: 0, gold: 0, rounds: 0, wins: 0, best: 0 };
      const mine = result.pops.filter((ev) => ev.playerId === s.playerId);
      e.name = s.name;
      e.total += s.points;
      e.pops += mine.length;
      e.gold += mine.filter((ev) => ev.kind === 'gold').length;
      e.rounds += 1;
      if (top > 0 && s.points === top) e.wins += 1; // ties count for everyone on top
      e.best = Math.max(e.best, s.points);
      this.entries.set(s.playerId, e);
    }
  }

  /** Everyone, best first (total points, then wins, then pops). */
  ranking(): TotalScore[] {
    return [...this.entries.values()].sort((a, b) => b.total - a.total || b.wins - a.wins || b.pops - a.pops);
  }

  /** Forget a player who left (keeps their pops in the history). */
  remove(playerId: string): void {
    this.entries.delete(playerId);
  }
}
