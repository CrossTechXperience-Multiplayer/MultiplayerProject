import { randomUUID } from 'node:crypto';
import {
  MAP_ASPECT, type AimMsg, type JoinErrorMsg, type JoinMsg, type JoinedMsg, type PlayerState, type StateMsg,
} from '@playercontrol/shared';

export type GameOptions = { maxPlayers: number; maxSpeed: number; aimTimeoutMs: number; graceMs: number };

/** 20 visually distinct colours (Trubetskoy palette), assigned in order. */
export const PALETTE = [
  '#e6194b', '#3cb44b', '#ffe119', '#4363d8', '#f58231', '#911eb4', '#42d4f4', '#f032e6', '#bfef45', '#fabed4',
  '#469990', '#dcbeff', '#9a6324', '#fffac8', '#800000', '#aaffc3', '#808000', '#ffd8b1', '#000075', '#a9a9a9',
];

type Player = PlayerState & { tx: number; ty: number; lastAimAt: number; socketId: string | null; leftAt: number | null };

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
  private bySocket = new Map<string, string>();

  constructor(private opts: GameOptions) {}

  /** Add a player, or reattach a disconnected one via rejoinId. */
  join(socketId: string, msg: Partial<JoinMsg>, now: number): JoinedMsg | JoinErrorMsg {
    const existing = this.playerOf(socketId);
    if (existing) return this.joined(existing);

    const old = typeof msg.rejoinId === 'string' ? this.players.get(msg.rejoinId) : undefined;
    if (old && old.socketId === null) {
      old.socketId = socketId;
      old.leftAt = null;
      this.bySocket.set(socketId, old.id);
      return this.joined(old);
    }

    if (this.players.size >= this.opts.maxPlayers) return { reason: `Game is full (${this.opts.maxPlayers} players)` };
    const used = new Set([...this.players.values()].map((p) => p.color));
    const p: Player = {
      id: randomUUID(),
      name: this.uniqueName(sanitizeName(msg.name)),
      color: PALETTE.find((c) => !used.has(c)) ?? PALETTE[this.players.size % PALETTE.length]!,
      x: 0.5, y: 0.5, tx: 0.5, ty: 0.5, conf: 0,
      lastAimAt: -Infinity, socketId, leftAt: null,
    };
    this.players.set(p.id, p);
    this.bySocket.set(socketId, p.id);
    return this.joined(p);
  }

  /** Set a player's target. Invalid messages are ignored; coordinates are clamped to 0..1. */
  aim(socketId: string, msg: Partial<AimMsg> | undefined, now: number): boolean {
    const p = this.playerOf(socketId);
    if (!p || !msg || !isNum(msg.x) || !isNum(msg.y)) return false;
    p.tx = clamp01(msg.x);
    p.ty = clamp01(msg.y);
    p.conf = isNum(msg.conf) ? clamp01(msg.conf) : 0;
    p.lastAimAt = now;
    return true;
  }

  /** Mark the player as left; it is removed after the grace period unless it rejoins. */
  disconnect(socketId: string, now: number): void {
    const p = this.playerOf(socketId);
    this.bySocket.delete(socketId);
    if (p) { p.socketId = null; p.leftAt = now; }
  }

  /** Advance dt seconds: move players toward their target at capped speed, drop expired players. */
  step(dt: number, now: number): void {
    const maxStep = this.opts.maxSpeed * dt; // in map heights
    for (const p of this.players.values()) {
      if (p.leftAt !== null && now - p.leftAt > this.opts.graceMs) { this.players.delete(p.id); continue; }
      if (now - p.lastAimAt > this.opts.aimTimeoutMs) continue; // stale aim: stay put
      const dx = (p.tx - p.x) * MAP_ASPECT, dy = p.ty - p.y; // height units, so speed is equal on both axes
      const d = Math.hypot(dx, dy);
      const k = d <= maxStep ? 1 : maxStep / d;
      p.x += (dx * k) / MAP_ASPECT;
      p.y += dy * k;
    }
  }

  /** State for the display. conf is 0 for disconnected players or stale aim. */
  snapshot(now: number): StateMsg {
    const players = [...this.players.values()].map((p) => ({
      id: p.id, name: p.name, color: p.color, x: p.x, y: p.y,
      conf: p.socketId === null || now - p.lastAimAt > this.opts.aimTimeoutMs ? 0 : p.conf,
    }));
    return { t: now, players };
  }

  private playerOf(socketId: string): Player | undefined {
    const id = this.bySocket.get(socketId);
    return id ? this.players.get(id) : undefined;
  }

  private joined(p: Player): JoinedMsg { return { id: p.id, color: p.color, name: p.name }; }

  private uniqueName(name: string): string {
    const taken = new Set([...this.players.values()].map((p) => p.name));
    if (!taken.has(name)) return name;
    let i = 2;
    while (taken.has(`${name} ${i}`)) i++;
    return `${name} ${i}`;
  }
}
