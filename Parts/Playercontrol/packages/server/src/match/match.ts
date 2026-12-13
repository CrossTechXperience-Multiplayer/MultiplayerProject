import {
  MARKER_KEEPOUT, WALK_BOUNDS, WORLD_H, WORLD_W,
  type FxMsg, type MatchState, type Phase, type PlayerMotion, type RoundScore, type StatusMsg, type WorldInfo,
} from '@playercontrol/shared';
import { BALLOON, BalloonRound, type PopEvent } from './balloons.ts';
import { FIRE, FireRunes, runePhase, runeProgress } from './fireRunes.ts';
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
  private fire: FireRunes | null = null;
  private stunnedUntil = new Map<string, number>();
  private fx: FxMsg[] = [];
  private world: WorldInfo | null = null;
  /** Called after every finished round (after the in-memory scoreboard), e.g. to send it to the leaderboard. */
  onRoundEnd: ((result: RoundResult) => void) | null = null;
  private startedAt = 0;
  private names = new Map<string, { name: string; color: string }>(); // last known, for players who left mid-round
  /**
   * Who wears a crown: the winners of a round keep it through the next round they play (to defend it), until that
   * round ends; then that round's winners get it. Players who sit a round out keep theirs. `knockCrown` takes one off.
   */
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
          this.startedAt = now;
          const hazards = this.world ? (LAYOUTS[this.world.id]?.hazards ?? []) : [];
          this.fire = hazards.includes('fire')
            ? new FireRunes({ bounds: WALK_BOUNDS, keepout: MARKER_KEEPOUT, obstacles: this.props() }, BALLOON.roundSeconds, this.rnd)
            : null;
          this.fire?.start(now);
          this.enter('play', BALLOON.roundSeconds);
        }
        return [];
      case 'play': {
        const pops = this.round!.update(now, this.roundPlayers(active));
        if (this.fire) this.stepFire(dt, now, active);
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

  /** Hit by a hazard: the character can't move (aim is ignored) until then. */
  isStunned(playerId: string, now: number): boolean {
    return (this.stunnedUntil.get(playerId) ?? 0) > now;
  }

  /** One-off effects since the last call (for the display). */
  takeFx(): FxMsg[] {
    return this.fx.splice(0);
  }

  private stepFire(dt: number, now: number, active: readonly MatchPlayer[]): void {
    const round = this.round!;
    const events = this.fire!.update(
      dt, now, active.map((p) => ({ id: p.id, pos: p.motion.pos })),
      round.balloons.map((b) => ({ x: b.x, y: b.y + BALLOON.hover })), // the floor spot under each balloon
      (id) => round.scores.get(id) ?? 0, (id, d) => round.addPoints(id, d),
    );
    for (const e of events) {
      if (e.kind === 'hit') {
        this.stunnedUntil.set(e.playerId, e.stunUntilMs);
        this.fx.push({ kind: 'hit', playerId: e.playerId, lost: e.lost, x: mapX(e.at.x), y: mapY(e.at.y) });
      } else if (e.kind === 'coin') {
        this.fx.push({ kind: 'coin', playerId: e.playerId, x: mapX(e.coin.x), y: mapY(e.coin.y) });
      } else {
        this.fx.push({ kind: 'ignite', x: mapX(e.rune.x), y: mapY(e.rune.y) });
      }
    }
  }

  /** A player is gone for good (grace period over). */
  removePlayer(id: string): void {
    this.scoreboard.remove(id);
    this.knockCrown(id);
  }

  /** Knock a player's crown off (e.g. later: getting hit). Returns whether they had one. */
  /** Players wearing the crown right now. */
  crownedIds(): readonly string[] {
    return this.crowned;
  }

  knockCrown(id: string): boolean {
    const had = this.crowned.includes(id);
    this.crowned = this.crowned.filter((c) => c !== id);
    return had;
  }

  state(): MatchState {
    const lobby = this.phase === 'lobby';
    const max = this.vote.maxVotes;
    return {
      phase: this.phase,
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
      runes: this.phase === 'play' && this.fire
        ? this.fire.runes.map((r) => ({ id: r.id, x: mapX(r.x), y: mapY(r.y), r: mapY(FIRE.radius), phase: runePhase(r), progress: runeProgress(r) }))
        : [],
      coins: this.phase === 'play' && this.fire
        ? this.fire.coins.map((c) => ({
            id: c.id, x: mapX(c.x), y: mapY(c.y), fromX: mapX(c.from.x), fromY: mapY(c.from.y),
            ageS: (Date.now() - c.bornMs) / 1000, lifeS: FIRE.coinLifeS,
          }))
        : [],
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
    this.fire = null;
    this.stunnedUntil.clear();
    const scores = this.roundScores();
    const result: RoundResult = {
      game: 'balloons', worldId: this.world?.id ?? '', endedAt: Date.now(), startedAt: this.startedAt,
      scores: scores.map(({ playerId, name, points }) => ({ playerId, name, points })), pops: [...this.round!.pops],
    };
    this.scoreboard.recordRound(result, new Map(scores.map((s) => [s.playerId, s.color])));
    // crowns of this round's players are decided by this round; those who sat it out keep theirs
    const played = new Set(result.scores.map((s) => s.playerId));
    this.crowned = [...new Set([...this.crowned.filter((id) => !played.has(id)), ...roundWinners(result.scores)])];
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
