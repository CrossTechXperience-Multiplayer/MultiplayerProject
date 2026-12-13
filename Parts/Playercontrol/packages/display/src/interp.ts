import type { PlayerState, StateMsg } from '@playercontrol/shared';

/**
 * Snapshot interpolation: renders `delayMs` behind the newest server state, lerping between the two
 * snapshots around that time. Uses server timestamps, so network jitter does not cause visible jerks.
 */
export class Interpolator {
  private buf: StateMsg[] = [];
  private offset = Infinity; // min(local receive time - server time) ≈ clock skew + fastest latency
  private lastRecv = 0;

  constructor(public delayMs: number) {}

  push(msg: StateMsg, recvMs: number): void {
    // Let the offset drift up slowly (1 ms/s) so it recovers from one unusually fast packet.
    this.offset = Math.min(this.offset + (recvMs - this.lastRecv) * 0.001, recvMs - msg.t);
    this.lastRecv = recvMs;
    this.buf.push(msg);
    while (this.buf.length > 2 && this.buf[1]!.t < msg.t - 1000) this.buf.shift();
  }

  sample(nowMs: number): PlayerState[] {
    const newest = this.buf.at(-1);
    if (!newest) return [];
    const t = nowMs - this.offset - this.delayMs;
    let i = this.buf.length - 1;
    while (i > 0 && this.buf[i - 1]!.t > t) i--;
    const a = this.buf[i - 1], b = this.buf[i]!;
    if (!a || t >= b.t) return b.players;
    const k = Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t)));
    const prev = new Map(a.players.map((p) => [p.id, p]));
    return b.players.map((p) => {
      const q = prev.get(p.id);
      const lerp = (from: number, to: number) => from + (to - from) * k;
      if (!q) return p;
      const aim = q.ax !== null && q.ay !== null && p.ax !== null && p.ay !== null ? { ax: lerp(q.ax, p.ax), ay: lerp(q.ay, p.ay) } : {};
      return { ...p, x: lerp(q.x, p.x), y: lerp(q.y, p.y), vx: lerp(q.vx, p.vx), vy: lerp(q.vy, p.vy), ...aim };
    });
  }
}
