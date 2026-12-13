import {
  MARKER_KEEPOUT, WALK_BOUNDS, WORLD_H, WORLD_W,
  type MatchState, type Phase, type PlayerMotion, type RoundScore, type StatusMsg, type WorldInfo,
} from '@playercontrol/shared';
import { BALLOON, BalloonRound, type PopEvent } from './balloons.ts';
import { Powers } from './powers.ts';
import { LAYOUTS, type Prop } from './layouts.ts';
import { PAD, VoteRound } from './lobby.ts';
import { Scoreboard, type RoundResult } from './scoreboard.ts';

/**
 * The game loop (from Parts/PlayerMovement `HubScene` + `WorldScene`), run on the server:
 * lobby (vote) -> intro -> countdown -> play (balloons) -> results -> lobby. Pure logic, time is passed in.
 */
export const MATCH = {
  introS: 1.2,
  countdownS: 3,
  resultsS: 8,
  /** Where characters stand after a phase change (feet, world units): below the portals, above the QR code. */
  spawn: { x: WORLD_W / 2, y: 760, rx: 90, ry: 40 },
};

export type MatchPlayer = { id: string; name: string; color: string; motion: PlayerMotion; /** connected right now */ active: boolean };

const mapX = (x: number) => x / WORLD_W, mapY = (y: number) => y / WORLD_H;

/** Ids with the most points (ties all win); nobody when the best is 0. */
export function roundWinners(scores: readonly { playerId: string; points: number }[]): string[] {
  const top = Math.max(0, ...scores.map((s) => s.points));
  return top > 0 ? scores.filter((s) => s.points === top).map((s) => s.playerId) : [];
}

export class Match {
  phase: Phase = 'lobby';
  readonly scoreboard = new Scoreboard();
  private left = 0; // seconds left in timed phases
  private vote: VoteRound;
  private round: BalloonRound | null = null;
  private powers?: Powers;
  locked(id: string, now: number) { return this.powers?.locked(id,now) ?? false; }
  private world: WorldInfo | null = null;
  /** Called after every finished round (after the in-memory scoreboard), e.g. to send it to the leaderboard. */
  onRoundEnd: ((result: RoundResult) => void) | null = null;
  private startedAt = 0;
  private names = new Map<string, { name: string; color: string }>(); // last known, for players who left mid-round
  /** Last round's winners (crown), from the results until the next round starts. */
  private crowned: string[] = [];

  constructor(private rnd: () => number = Math.random) {
    this.vote = new VoteRound(rnd);
  }

  /** Advance dt seconds. Returns the pops of this step. Teleports characters on phase changes. */
  step(dt: number, now: number, players: readonly MatchPlayer[]): PopEvent[] {
    for (const p of players) this.names.set(p.id, { name: p.name, color: p.color });
    const active = players.filter((p) => p.active);
    switch (this.phase) {
      case 'lobby': {
        const winner = this.vote.update(dt, active.map((p) => p.motion.pos));
        if (winner) {
          this.world = winner;
          this.round = null;
          this.crowned = []; // the crown is up for grabs again
          this.enter('intro', MATCH.introS, players);
        }
        return [];
      }
      case 'intro':
        if ((this.left -= dt) <= 0) this.enter('countdown', MATCH.countdownS);
        return [];
      case 'countdown':
        if ((this.left -= dt) <= 0) {
          this.round = new BalloonRound({ bounds: WALK_BOUNDS, keepout: MARKER_KEEPOUT, obstacles: this.props() }, this.rnd);
          this.round.start(now, this.roundPlayers(active));
          this.powers = new Powers(now, this.rnd);
          this.startedAt = now;
          this.enter('play', BALLOON.roundSeconds);
        }
        return [];
      case 'play': {
        const mobile = active.filter(p => !this.locked(p.id, now));
        const pops = this.round!.update(now, this.roundPlayers(mobile));
        this.powers!.update(now, this.roundPlayers(active), this.round!, this.props());
        for (const p of active) if (this.locked(p.id, now)) {
          p.motion.vel.x = 0;
          p.motion.vel.y = 0;
        }
        if ((this.left -= dt) <= 0) this.endRound();
        return pops;
      }
      case 'results':
        if ((this.left -= dt) <= 0) {
          this.vote = new VoteRound(this.rnd);
          this.enter('lobby', 0, players);
        }
        return [];
    }
  }

  /** Props of the world being played (bushes: obstacles); none in the lobby. */
  props(): readonly Prop[] {
    return this.phase === 'lobby' || !this.world ? [] : (LAYOUTS[this.world.id]?.props ?? []);
  }

  /** A player is gone for good (grace period over). */
  removePlayer(id: string): void {
    this.scoreboard.remove(id);
  }

  state(): MatchState {
    const lobby = this.phase === 'lobby';
    const max = this.vote.maxVotes;
    return {
      phase: this.phase,
      powers: this.powers?.state(),
      timeLeft: lobby ? (max > 0 ? Math.max(0, this.vote.timeLeft) : null) : Math.max(0, this.left),
      world: this.world,
      portals: lobby
        ? this.vote.portals.map((p, i) => ({
            world: p.world, x: mapX(p.x), y: mapY(p.y), rx: mapX(PAD.rx), ry: mapY(PAD.ry),
            votes: this.vote.votes[i] ?? 0, leading: max > 0 && this.vote.votes[i] === max,
          }))
        : [],
      balloons: this.phase === 'play' && this.round
        ? this.round.balloons.map((b) => ({ id: b.id, x: mapX(b.x), y: mapY(b.y), r: mapY(BALLOON.radius), kind: b.kind, color: b.color, points: b.points }))
        : [],
      props: this.props().map((p) => ({ kind: p.kind, x: mapX(p.x), y: mapY(p.y), r: mapY(p.r) })),
      scores: this.phase === 'play' || this.phase === 'results' ? this.roundScores() : [],
      totals: this.scoreboard.ranking(),
      crowned: [...this.crowned],
    };
  }

  /** Summary for one player's phone. */
  status(playerId: string, players: number): StatusMsg {
    const s = this.state();
    const rank = s.totals.findIndex((t) => t.playerId === playerId);
    return {
      phase: s.phase,
      power: this.powers?.status(playerId) && s.powers?.held[playerId] && players === 1
        ? this.powers.status(playerId) + ' · waiting for an opponent'
        : this.powers?.status(playerId),
      timeLeft: s.timeLeft === null ? null : Math.ceil(s.timeLeft),
      world: s.world?.name ?? null,
      points: this.round?.scores.get(playerId) ?? 0,
      total: s.totals[rank]?.total ?? 0,
      rank: rank >= 0 ? rank + 1 : null,
      players,
      leaving: null, // Game fills this in (leave field)
    };
  }

  private enter(phase: Phase, seconds: number, regroup?: readonly MatchPlayer[]): void {
    this.phase = phase;
    this.left = seconds;
    regroup?.forEach((p, i, all) => {
      const a = (i / all.length) * Math.PI * 2, s = MATCH.spawn;
      p.motion.teleport(s.x + Math.cos(a) * s.rx, s.y + Math.sin(a) * s.ry);
    });
  }

  private endRound(): void {
    this.powers = undefined;
    const scores = this.roundScores();
    const result: RoundResult = {
      game: 'balloons', worldId: this.world?.id ?? '', endedAt: Date.now(), startedAt: this.startedAt,
      scores: scores.map(({ playerId, name, points }) => ({ playerId, name, points })), pops: [...this.round!.pops],
    };
    this.scoreboard.recordRound(result, new Map(scores.map((s) => [s.playerId, s.color])));
    this.crowned = roundWinners(result.scores);
    this.onRoundEnd?.(result);
    this.enter('results', MATCH.resultsS);
  }

  private roundScores(): RoundScore[] {
    if (!this.round) return [];
    return this.round.ranking().map(({ id, points }) => {
      const who = this.names.get(id);
      return { playerId: id, name: who?.name ?? '?', color: who?.color ?? '#888888', points };
    });
  }

  private roundPlayers(players: readonly MatchPlayer[]) {
    return players.map((p) => ({ id: p.id, name: p.name, pos: p.motion.pos }));
  }
}
