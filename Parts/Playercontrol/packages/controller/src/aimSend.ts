/**
 * Fewer aim messages for slow networks: send at most `hz` per second, and only when the aim moved more than
 * `minMove` (map space) or `conf` changed; otherwise one keep-alive every `keepAliveMs` (below the server's
 * AIM_TIMEOUT_MS, so the character doesn't stop while the phone is held still).
 */
export type AimSendOptions = { hz: number; minMove: number; keepAliveMs: number };
export const AIM_SEND: Omit<AimSendOptions, 'hz'> = { minMove: 0.002, keepAliveMs: 500 };

export class AimSender {
  private last: { x: number; y: number; conf: number; at: number } | null = null;

  constructor(private opts: AimSendOptions) {}

  /** True if this aim should go out now (then it counts as sent). */
  take(aim: { x: number; y: number; conf: number }, now: number): boolean {
    const l = this.last;
    if (l && now - l.at < 1000 / this.opts.hz) return false;
    const moved = !l || Math.hypot(aim.x - l.x, aim.y - l.y) > this.opts.minMove || aim.conf !== l.conf;
    if (!moved && now - l!.at < this.opts.keepAliveMs) return false;
    this.last = { x: aim.x, y: aim.y, conf: aim.conf, at: now };
    return true;
  }
}

/** Ping history: the latest and the worst of the last `keep` probes. */
export class PingStats {
  private list: number[] = [];

  constructor(private keep = 10) {}

  add(ms: number): void {
    this.list.push(ms);
    if (this.list.length > this.keep) this.list.shift();
  }

  get last(): number | null { return this.list.at(-1) ?? null; }
  get max(): number | null { return this.list.length ? Math.max(...this.list) : null; }
}
