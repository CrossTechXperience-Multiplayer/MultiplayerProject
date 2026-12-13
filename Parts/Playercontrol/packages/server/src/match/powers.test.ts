import { describe, expect, it } from 'vitest';
import { MARKER_KEEPOUT, WALK_BOUNDS } from '@playercontrol/shared';
import { BalloonRound } from './balloons.ts';
import { interval, Powers, rewardFor } from './powers.ts';
import { floorDist } from './floor.ts';
import { LAYOUTS } from './layouts.ts';

function setup() {
  let seed=132;
  let roll:number|undefined;
  const rng=()=>roll??((seed=(seed*1664525+1013904223)>>>0)/2**32);
  const powers=new Powers(0,rng);
  const players=['A','B','C'].map((id,i)=>({id,name:id,pos:{x:650+i*240,y:720}}));
  const round=new BalloonRound({bounds:WALK_BOUNDS,keepout:MARKER_KEEPOUT},rng);
  const props=LAYOUTS.dreams!.props;
  const tick=(now:number)=>powers.update(now,players,round,props);
  const open=(at:number, value:number)=>{
    tick(at);
    const chest=powers.state().chests[0]!;
    expect(chest).toBeDefined();
    players[0]!.pos={x:chest.x,y:chest.y};
    tick(at+1);
    tick(at+500);
    expect(powers.state().events.at(-1)?.kind).toBe('open');
    roll=value;
    tick(at+501);
    roll=undefined;
    expect(powers.state().events.some(e=>e.reward===rewardFor(value))).toBe(true);
  };
  return {powers,players,round,tick,open,props};
}

describe('Mystery chests',()=>{
  it('uses the 40/35/25 split and all interval bands',()=>{
    const rolls=Array.from({length:100},(_,i)=>rewardFor(i/100));
    expect(['ice','bat','thief'].map(k=>rolls.filter(r=>r===k).length)).toEqual([40,35,25]);
    for (const [n,min] of [[2,5],[3,4],[4,4],[5,3],[6,3],[7,2.5],[8,2.5],[9,2],[12,2]] as const) {
      expect(interval(n,0)).toBe(min*1000);
      expect(interval(n,.999)).toBeCloseTo(min*1000+999);
    }
  });
  it('spawns on open ground, expires after six seconds and stops in the final three seconds',()=>{
    const {powers,players,tick,props}=setup();
    tick(2999);expect(powers.state().chests).toHaveLength(0);
    tick(3000);const chest=powers.state().chests[0]!;
    expect(chest).not.toHaveProperty('reward');
    expect(props.every(p=>floorDist(chest,p)>p.r+80)).toBe(true);
    expect(players.every(p=>floorDist(chest,p.pos)>=145)).toBe(true);
    tick(8999);expect(powers.state().chests.some(c=>c.id===chest.id)).toBe(true);
    tick(9000);expect(powers.state().chests.some(c=>c.id===chest.id)).toBe(false);
    tick(42000);expect(powers.state().chests).toHaveLength(0);
  });
  it('fires at the nearest opponent and breaks ice after exactly 1500 ms',()=>{
    const {powers,players,tick,open}=setup();
    open(3000,.1);
    const shot=powers.state().shots[0]!;
    const target=players.slice(1).sort((a,b)=>floorDist(a.pos,shot)-floorDist(b.pos,shot))[0]!;
    target.pos={x:shot.x+10,y:shot.y};
    tick(3510);
    expect(powers.locked(target.id,5009)).toBe(true);
    tick(5010);expect(powers.locked(target.id,5010)).toBe(false);
    expect(powers.status(target.id)).toBe('Protected');
    expect(powers.state().events.at(-1)?.kind).toBe('break');
    tick(7009);expect(powers.status(target.id)).toBe('Protected');
    tick(7010);expect(powers.status(target.id)).toBeUndefined();
  });
  it('lets a solo player collect and keeps the reward until an opponent joins',()=>{
    const {powers,players,open,tick,round}=setup();
    players.length=1;
    open(3000,.15);
    expect(powers.status('A')).toBe('Frost Trap');
    expect(powers.state().shots).toHaveLength(0);
    expect(round.scores.size).toBe(0);
    players.push({id:'B',name:'B',pos:{x:950,y:690}});
    tick(4000);
    expect(powers.state().shots).toHaveLength(1);
    expect(powers.status('A')).toBeUndefined();
  });
  it.each([1,2,4,6,8,12])('bounds uncollected chests for %i players throughout a round',count=>{
    const {powers,players,tick,props}=setup();
    players.length=0;
    for(let i=0;i<count;i++) players.push({id:String(i),name:String(i),pos:{x:400+i*85,y:760}});
    const spawned=new Set<number>();
    for(let t=0;t<=45000;t+=100){
      tick(t);
      const {chests}=powers.state();
      expect(chests.length).toBeLessThanOrEqual(Math.min(5,Math.ceil(count/3)+1));
      for(const c of chests){
        if(!spawned.has(c.id)) expect(t).toBeLessThan(42000);
        spawned.add(c.id);
        expect(props.every(p=>floorDist(c,p)>p.r+80)).toBe(true);
      }
    }
    expect(spawned.size).toBeGreaterThanOrEqual(6);
  });
  it('holds a bat until one hit, blocking another pickup',()=>{
    const {powers,players,tick,open}=setup();
    open(3000,.5);expect(powers.status('A')).toBe('Magic Bat');
    tick(8300);
    const c=powers.state().chests[0]!;
    players[0]!.pos={x:c.x,y:c.y};tick(8310);
    expect(powers.state().chests[0]?.opened).toBeUndefined();
    players[1]!.pos={x:c.x+100,y:c.y};tick(8320);
    expect(powers.status('A')).toBeUndefined();
    expect(powers.status('B')).toBe('Stunned');
    tick(9820);expect(powers.status('B')).toBe('Protected');
    tick(11820);expect(powers.status('B')).toBeUndefined();
  });
  it.each([0,1,2,3,7])('steals only available points from the best opponent with %i points',points=>{
    const {powers,round,open}=setup();
    round.scores.set('A',9);round.scores.set('B',points);round.scores.set('C',0);
    open(3000,.85);
    const amount=Math.min(3,points);
    expect(round.scores.get('A')).toBe(9+amount);
    expect(round.scores.get('B')).toBe(points-amount);
    expect(powers.state().events.at(-1)).toMatchObject({kind:'thief',amount,target:'B'});
  });
});
