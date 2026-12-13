import { randomUUID } from 'node:crypto';
import {
  LEAVE, MARKER_KEEPOUT, PlayerMotion, onLeaveField, WALK_BOUNDS, WORLD_H, WORLD_W, freeSkin, isSkin, separation,
  type AimMsg, type FeelKind, type FxMsg, type JoinErrorMsg, type JoinMsg, type JoinedMsg, type MotionParams, type PopMsg, type StateMsg, type StatusMsg,
} from '@playercontrol/shared';
import { MATCH, Match } from './match/match.ts';
import type { RoundResult } from './match/scoreboard.ts';

export type GameOptions = {
  maxPlayers: number; motion: MotionParams; aimTimeoutMs: number; graceMs: number;
  /** Portal player id for a `join.portal` token, or null (see leaderboard.ts). */
  verifyPortal?: (token: unknown, now: number) => string | null;
  /** After each round: the result and game player id -> portal player id (only players who came via the portal). */
  onRound?: (result: RoundResult, portalIds: ReadonlyMap<string, string>) => void;
};

/** 20 visually distinct colours (Trubetskoy palette), assigned in order. */
export const PALETTE = [
  '#e6194b', '#3cb44b', '#ffe119', '#4363d8', '#f58231', '#911eb4', '#42d4f4', '#f032e6', '#bfef45', '#fabed4',
  '#469990', '#dcbeff', '#9a6324', '#fffac8', '#800000', '#aaffc3', '#808000', '#ffd8b1', '#000075', '#a9a9a9',
];

type Player = {
  id: string; name: string; color: string; skin: string; conf: number;
  motion: PlayerMotion; lastAimAt: number; socketId: string | null; leftAt: number | null;
  /** Player id in Parts/PlayerPortal, from a verified join token; null = not on the leaderboard. */
  portalId: string | null;
  /** Seconds stood on the lobby's leave field (resets when stepping off). */
  leaveT: number;
  /** Last raw aim point (map space, clamped 0..1), for the display's pointer. */
  aimAt: { x: number; y: number } | null;
};

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Strip control characters, trim, max 16 chars; empty -> "Player". */
export function sanitizeName(raw: unknown): string {
  // eslint-disable-next-line no-control-regex
  const s = String(raw ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 16);
  return s || 'Player';
}

/** Authoritative player state. Pure logic: no sockets, time is passed in. */
export class Game {
  readonly players = new Map<string, Player>();
  /** Lobby voting + balloon rounds. */
  readonly match: Match;
  private bySocket = new Map<string, string>();
  private pops: PopMsg[] = [];
  private leftSockets: string[] = [];
  private feels: { socketId: string; kind: FeelKind }[] = [];

  constructor(private opts: GameOptions, private rnd: () => number = Math.random) {
    this.match = new Match(rnd);
    this.match.onRoundEnd = (result) => {
      const ids = new Map([...this.players.values()].flatMap((p) => (p.portalId ? [[p.id, p.portalId] as const] : [])));
      opts.onRound?.(result, ids);
    };
  }

  /** Add a player, or reattach a disconnected one via rejoinId. */
  join(socketId: string, msg: Partial<JoinMsg>, now: number): JoinedMsg | JoinErrorMsg {
    const existing = this.playerOf(socketId);
    if (existing) return this.joined(existing);

    const old = typeof msg.rejoinId === 'string' ? this.players.get(msg.rejoinId) : undefined;
    if (old && old.socketId === null) {
      if (isSkin(msg.skin)) old.skin = msg.skin; // keeps its character unless the phone picked another one
      old.socketId = socketId;
      old.leftAt = null;
      old.portalId ??= this.opts.verifyPortal?.(msg.portal, now) ?? null;
      this.bySocket.set(socketId, old.id);
      return this.joined(old);
    }

    if (this.players.size >= this.opts.maxPlayers) return { reason: `Game is full (${this.opts.maxPlayers} players)` };
    const used = new Set([...this.players.values()].map((p) => p.color));
    const id = randomUUID();
    const p: Player = {
      id,
      name: this.uniqueName(sanitizeName(msg.name)),
      skin: this.skinForJoin(msg),
      color: PALETTE.find((c) => !used.has(c)) ?? PALETTE[this.players.size % PALETTE.length]!,
      conf: 0,
      motion: Object.assign(new PlayerMotion(MATCH.spawn.x + (this.players.size % 5 - 2) * 40, MATCH.spawn.y, this.opts.motion), { keepout: MARKER_KEEPOUT }),
      lastAimAt: -Infinity, socketId, leftAt: null,
      portalId: this.opts.verifyPortal?.(msg.portal, now) ?? null,
      leaveT: 0,
      aimAt: null,
    };
    this.players.set(p.id, p);
    this.bySocket.set(socketId, p.id);
    return this.joined(p);
  }

  /** Set a player's target. Invalid messages are ignored; coordinates are clamped to 0..1. */
  aim(socketId: string, msg: Partial<AimMsg> | undefined, now: number): boolean {
    const p = this.playerOf(socketId);
    if (!p || !msg || !isNum(msg.x) || !isNum(msg.y)) return false;
    p.aimAt = { x: clamp01(msg.x), y: clamp01(msg.y) };
    p.lastAimAt = now;
    if (this.match.isStunned(p.id, now)) return true; // stunned by a hazard: aim ignored for now
    p.motion.setTarget(p.aimAt.x * WORLD_W, p.aimAt.y * WORLD_H);
    p.conf = isNum(msg.conf) ? clamp01(msg.conf) : 0;
    return true;
  }

  /** Mark the player as left; it is removed after the grace period unless it rejoins. */
  disconnect(socketId: string, now: number): void {
    const p = this.playerOf(socketId);
    this.bySocket.delete(socketId);
    if (p) { p.socketId = null; p.leftAt = now; }
  }

  /**
   * Advance dt seconds: characters walk toward their aim (PlayerMotion: ease in/out, crowd separation),
   * stop when the aim is stale, and players whose grace period expired are dropped. Then the match runs
   * (votes, balloons); its pops are queued for `takePops()`.
   */
  step(dt: number, now: number): void {
    for (const p of this.players.values()) {
      if (p.leftAt !== null && now - p.leftAt > this.opts.graceMs) { this.players.delete(p.id); this.match.removePlayer(p.id); }
      else if (now - p.lastAimAt > this.opts.aimTimeoutMs) p.motion.halt(); // stale aim: stop here
      if (this.match.isStunned(p.id, now)) p.motion.halt(); // stunned: stand still
    }
    const all = [...this.players.values()].map((p) => p.motion);
    const props = this.match.props();
    for (const m of all) { m.obstacles = props; m.update(dt, separation(m, all), WALK_BOUNDS); }
    this.leaveField(dt);
    const players = [...this.players.values()].map((p) => ({ id: p.id, name: p.name, color: p.color, motion: p.motion, active: p.socketId !== null }));
    const crownedBefore = new Set(this.match.crownedIds());
    for (const ev of this.match.step(dt, now, players)) {
      this.pops.push({ balloonId: ev.balloonId, playerId: ev.playerId, kind: ev.kind, color: ev.color, points: ev.points, x: ev.at.x / WORLD_W, y: ev.at.y / WORLD_H });
      this.feel(ev.playerId, ev.kind === 'gold' ? 'gold' : 'pop');
    }
    this.crownFeels(crownedBefore);
  }

  /** Queue a vibration for this player's phone (if connected). */
  feel(playerId: string, kind: FeelKind): void {
    const socketId = this.players.get(playerId)?.socketId;
    if (socketId) this.feels.push({ socketId, kind });
  }

  /** Crown gained or lost since `before`: tell those phones. Call after anything that may change the crown. */
  crownFeels(before: ReadonlySet<string>): void {
    const now = new Set(this.match.crownedIds());
    for (const id of now) if (!before.has(id)) this.feel(id, 'crown');
    for (const id of before) if (!now.has(id)) this.feel(id, 'uncrown');
  }

  /** Vibrations since the last call: emit `feel` to each socket. */
  takeFeels(): { socketId: string; kind: FeelKind }[] {
    return this.feels.splice(0);
  }

  /** Lobby only: connected players standing on the leave field for LEAVE.seconds leave the game for good. */
  private leaveField(dt: number): void {
    const lobby = this.match.phase === 'lobby';
    for (const p of this.players.values()) {
      p.leaveT = lobby && p.socketId !== null && onLeaveField(p.motion.pos) ? p.leaveT + dt : 0;
      if (p.leaveT < LEAVE.seconds) continue;
      this.leftSockets.push(p.socketId!);
      this.bySocket.delete(p.socketId!);
      this.players.delete(p.id);
      this.match.removePlayer(p.id);
    }
  }

  /** Sockets whose player left via the leave field since the last call (tell them, then disconnect). */
  takeLeft(): string[] {
    return this.leftSockets.splice(0);
  }

  /** Hazard effects since the last call (for the display). A player hit by a fire rune also gets a `stun` buzz. */
  takeFx(): FxMsg[] {
    const fx = this.match.takeFx();
    for (const f of fx) if (f.kind === 'hit') this.feel(f.playerId, 'stun');
    return fx;
  }

  /** Pops since the last call (for the display's effect). */
  takePops(): PopMsg[] {
    return this.pops.splice(0);
  }

  /** Phone summary for the player on this socket, or null if it has none. */
  statusFor(socketId: string): StatusMsg | null {
    const p = this.playerOf(socketId);
    return p ? { ...this.match.status(p.id, this.players.size), leaving: p.leaveT > 0 ? Math.ceil(LEAVE.seconds - p.leaveT) : null } : null;
  }

  /** Connected players' game and portal ids (for the highscore board). */
  identities(): { id: string; name: string; portalId: string | null }[] {
    return [...this.players.values()].flatMap((p) => (p.socketId ? [{ id: p.id, name: p.name, portalId: p.portalId }] : []));
  }

  /** Socket ids of connected players. */
  playerSockets(): string[] {
    return [...this.players.values()].flatMap((p) => (p.socketId ? [p.socketId] : []));
  }

  /** State for the display. conf is 0 for disconnected players or stale aim. */
  snapshot(now: number): StateMsg {
    const players = [...this.players.values()].map(({ motion: m, ...p }) => {
      const fresh = p.socketId !== null && now - p.lastAimAt <= this.opts.aimTimeoutMs && p.aimAt !== null;
      return {
      id: p.id, name: p.name, color: p.color, skin: p.skin, stunned: this.match.isStunned(p.id, now),
      x: m.pos.x / WORLD_W, y: m.pos.y / WORLD_H, vx: m.vel.x / WORLD_W, vy: m.vel.y / WORLD_H,
      conf: p.socketId === null || now - p.lastAimAt > this.opts.aimTimeoutMs ? 0 : p.conf,
      leave: Math.min(1, p.leaveT / LEAVE.seconds),
      ax: fresh ? p.aimAt!.x : null, ay: fresh ? p.aimAt!.y : null,
    };
    });
    return { t: now, players, match: this.match.state() };
  }

  /** The player on this socket, if any. */
  playerOf(socketId: string): Player | undefined {
    const id = this.bySocket.get(socketId);
    return id ? this.players.get(id) : undefined;
  }

  /** Skins worn by players in the game right now. */
  usedSkins(): Set<string> {
    return new Set([...this.players.values()].map((p) => p.skin));
  }

  /** The skin a new player gets: their pick, or a free colour when they kept the random default and it's taken. */
  private skinForJoin(msg: Partial<JoinMsg>): string {
    const used = this.usedSkins();
    if (isSkin(msg.skin) && (msg.skinPicked || !used.has(msg.skin))) return msg.skin;
    return freeSkin(used, this.rnd);
  }

  private joined(p: Player): JoinedMsg { return { id: p.id, color: p.color, name: p.name, skin: p.skin }; }

  private uniqueName(name: string): string {
    const taken = new Set([...this.players.values()].map((p) => p.name));
    if (!taken.has(name)) return name;
    let i = 2;
    while (taken.has(`${name} ${i}`)) i++;
    return `${name} ${i}`;
  }
}
