import { MARKER_KEEPOUT, WALK_BOUNDS, type Lock, type PowerEvent, type PowerState, type Reward, type Vec } from '@playercontrol/shared';
import { BALLOON, type BalloonRound, type RoundPlayer } from './balloons.ts';
import type { Prop } from './layouts.ts';
import { floorDist, shuffled } from './floor.ts';

type Chest = Vec & { id: number; born: number; opened?: number; owner?: string };
type Shot = Vec & { id: number; owner: string; target: string; angle: number; last: number };
export const rewardFor = (roll: number): Reward => roll < .4 ? 'ice' : roll < .75 ? 'bat' : 'thief';
export function interval(count: number, roll: number) {
  const min = count <= 2 ? 5 : count <= 4 ? 4 : count <= 6 ? 3 : count <= 8 ? 2.5 : 2;
  return (min + roll) * 1000;
}

export class Powers {
  private next: number;
  private now: number;
  private serial = 0;
  private chests: Chest[] = [];
  private shots: Shot[] = [];
  private events: PowerEvent[] = [];
  private held = new Map<string, Reward>();
  private locks = new Map<string, Lock>();
  private immune = new Map<string, number>();
  private pickups = new Map<string, number>();

  constructor(private start: number, private rnd: () => number) {
    this.now = start;
    this.next = start + 3000;
  }

  locked(id: string, now: number) { return (this.locks.get(id)?.until ?? 0) > now; }
  status(id: string) {
    const lock = this.locks.get(id);
    if (lock) return lock.kind === 'ice' ? 'Frozen' : 'Stunned';
    const item = this.held.get(id);
    if (item) return { bat: 'Magic Bat', ice: 'Frost Trap', thief: 'Point Thief' }[item];
    if ((this.immune.get(id) ?? 0) > this.now) return 'Protected';
    return undefined;
  }
  state(): PowerState {
    return {
      now: this.now,
      chests: this.chests.map(({ id,x,y,opened }) => ({ id,x,y,opened })),
      shots: this.shots.map(({ id,x,y,angle }) => ({ id,x,y,angle })),
      held: Object.fromEntries(this.held), locks: Object.fromEntries(this.locks), events: this.events.slice(),
    };
  }

  private emit(kind: PowerEvent['kind'], owner: string, pos: Vec, target?: string, amount?: number) {
    this.events.push({ id: ++this.serial, at: this.now, kind, owner, x: pos.x, y: pos.y, target, amount });
  }

  private spawn(players: RoundPlayer[], round: BalloonRound, props: readonly Prop[]) {
    const count = players.length;
    const limit = Math.min(5, Math.ceil(count / 3) + 1);
    // Sample open ground near players with the fewest pickups, without spawning under anyone.
    const priority = shuffled(players,this.rnd).filter(p => !this.held.has(p.id) && !this.locked(p.id,this.now))
      .sort((a,b) => (this.pickups.get(a.id) ?? 0) - (this.pickups.get(b.id) ?? 0));
    const bounds = WALK_BOUNDS;
    const batch = count >= 9 ? 2 : count >= 6 && this.rnd() < .32 ? 2 : 1;
    for (let n = 0; n < batch && this.chests.filter(c => !c.owner).length < limit; n++) {
      const candidates: Vec[] = [];
      for (let i=0; i<36; i++) {
        const x = bounds.minX + 55 + this.rnd() * (bounds.maxX - bounds.minX - 110);
        const y = bounds.minY + 45 + this.rnd() * (bounds.maxY - bounds.minY - 90);
        const pos = { x,y };
        if (MARKER_KEEPOUT.some(r => x > r.minX-55 && x < r.maxX+55 && y > r.minY-50 && y < r.maxY+50)) continue;
        if (props.some(p => floorDist(p,pos) < p.r+85) || players.some(p => floorDist(p.pos,pos)<145)) continue;
        if (this.chests.some(c => floorDist(c,pos)<170) || round.balloons.some(b => Math.hypot(x-b.x,y-40-b.y)<95)) continue;
        candidates.push(pos);
      }
      const focus = priority[n];
      if (focus) candidates.sort((a,b) => floorDist(a,focus.pos)-floorDist(b,focus.pos));
      if (candidates[0]) this.chests.push({ ...candidates[0], born:this.now, id:++this.serial });
    }
  }

  private eligible(id: string) { return (this.immune.get(id) ?? 0) <= this.now; }
  private hit(kind: Lock['kind'], owner: string, victim: RoundPlayer, direction: number) {
    if (!this.eligible(victim.id)) return;
    const until = this.now + 1500;
    this.locks.set(victim.id, { kind, until, direction });
    this.immune.set(victim.id, until + 2000);
    this.emit(kind, owner, victim.pos, victim.id);
  }

  update(now: number, players: RoundPlayer[], round: BalloonRound, props: readonly Prop[]) {
    this.now = now;
    this.events = this.events.filter(e => now-e.at < 1250);
    const byId = new Map(players.map(p => [p.id,p]));
    for (const [id,lock] of this.locks) {
      if (now < lock.until) continue;
      this.locks.delete(id);
      const p = byId.get(id);
      if (p && lock.kind === 'ice') this.emit('break',id,p.pos);
    }
    this.shots = this.shots.filter(shot => {
      const victim = byId.get(shot.target);
      if (!victim || !this.eligible(victim.id)) return false;
      const dx = victim.pos.x-shot.x, dy = victim.pos.y-shot.y;
      const step = (now-shot.last)*1.25;
      shot.angle = Math.atan2(dy,dx);
      if (Math.hypot(dx,dy) <= step+35) {
        this.hit('ice',shot.owner,victim,Math.sign(dx)||1);
        return false;
      }
      shot.x += Math.cos(shot.angle)*step;
      shot.y += Math.sin(shot.angle)*step;
      shot.last = now;
      return true;
    });
    this.chests = this.chests.filter(c => {
      if (c.owner && c.opened !== undefined) {
        if (now < c.opened+500) return true;
        const reward = rewardFor(this.rnd());
        this.held.set(c.owner,reward);
        this.events.push({ id:++this.serial, at:now, kind:'launch', reward, owner:c.owner, x:c.x, y:c.y });
        return false;
      }
      if (now-c.born >= 6000 || now-this.start >= BALLOON.roundSeconds*1000-500) return false;
      const player = players.filter(p => !this.locked(p.id,now) && !this.held.has(p.id)
        && !this.chests.some(other => other.owner === p.id) && floorDist(p.pos,c)<=82)
        .sort((a,b) => floorDist(a.pos,c)-floorDist(b.pos,c))[0];
      if (player) {
        c.owner = player.id;
        c.opened = now;
        this.pickups.set(player.id,(this.pickups.get(player.id) ?? 0)+1);
        this.emit('open',player.id,c);
      }
      return true;
    });
    for (const [id,item] of this.held) {
      const player = byId.get(id);
      if (!player || this.locked(id,now)) continue;
      const score = (p: RoundPlayer) => round.scores.get(p.id) ?? 0;
      const opponents = players.filter(p => p.id !== id && (item === 'thief' || this.eligible(p.id)));
      const nearest = (p: RoundPlayer) => floorDist(player.pos,p.pos);
      const target = opponents.sort((a,b) => item === 'thief' ? score(b)-score(a) : nearest(a)-nearest(b))[0];
      if (!target || (item === 'bat' && nearest(target)>155)) continue;
      this.held.delete(id);
      if (item === 'thief') {
        const amount = Math.min(3,score(target));
        round.scores.set(target.id,score(target)-amount);
        round.scores.set(id,score(player)+amount);
        this.emit('thief',id,player.pos,target.id,amount);
      } else if (item === 'bat') {
        this.hit('bat',id,target,Math.sign(target.pos.x-player.pos.x)||1);
      } else {
        const angle = Math.atan2(target.pos.y-player.pos.y,target.pos.x-player.pos.x);
        this.shots.push({ ...player.pos, id:++this.serial, owner:id, target:target.id, angle, last:now });
      }
    }
    if (players.length>=2 && now>=this.next && now-this.start<(BALLOON.roundSeconds-3)*1000) {
      this.spawn(players,round,props);
      this.next = now+interval(players.length,this.rnd());
    }
  }
}
