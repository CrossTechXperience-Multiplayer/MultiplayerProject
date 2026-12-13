/**
 * Server log for slow phones: each phone reports its last ping (round trip) with every `rtt` probe (1/s).
 * Over `warnMs` = one log line, at most once per `everyMs` per player, so you can see which phones struggle.
 */
export class SlowPings {
  private warned = new Map<string, number>();

  constructor(private warnMs: number, private everyMs = 10_000) {}

  /** The log line to print for this report, or null. */
  report(playerId: string, name: string, ms: unknown, now: number): string | null {
    if (typeof ms !== 'number' || !Number.isFinite(ms) || ms <= this.warnMs) return null;
    const last = this.warned.get(playerId);
    if (last !== undefined && now - last < this.everyMs) return null;
    this.warned.set(playerId, now);
    return `slow network: ${name} ping ${Math.round(ms)} ms`;
  }

  forget(playerId: string): void { this.warned.delete(playerId); }
}
