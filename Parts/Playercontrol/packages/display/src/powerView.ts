import Phaser from 'phaser';
import type { MatchState, PowerState, RoundScore } from '@playercontrol/shared';
import type { CharacterView } from './characters/CharacterView.ts';
import { powerSound } from './sound.ts';

export function preloadPowers(scene: Phaser.Scene) {
  scene.load.image('closed','powers/idle.png');
  for (const [key,file] of Object.entries({ice:'chest_freeze',bat:'chest_stick',thief:'chest_point_thief',bolt:'freeze_projectile'})) {
    scene.load.spritesheet(key,'powers/'+file+'.png',{frameWidth:192,frameHeight:key==='bolt'?64:192});
  }
}

type Row = { label: Phaser.GameObjects.Text; delta: Phaser.GameObjects.Text; value: number };
const style = { fontFamily:'system-ui',fontStyle:'bold',fontSize:'22px',color:'#fff4d8',backgroundColor:'#10192bea',padding:{x:9,y:4} };

export class PowerView {
  private art = new Map<string,Phaser.GameObjects.Image>();
  private labels = new Map<number,Phaser.GameObjects.Text>();
  private rows = new Map<string,Row>();
  private seen = new Set<number>();
  private graphics: Phaser.GameObjects.Graphics;
  constructor(private scene: Phaser.Scene) {
    this.graphics = scene.add.graphics().setDepth(9400);
  }

  update(match: MatchState|null, views: Map<string,CharacterView>, dt: number) {
    const state = match?.powers;
    const g = this.graphics.clear();
    if (!match || !state) {
      if (this.rows.size || this.art.size || this.seen.size) {
        this.art.forEach(o=>o.destroy());
        this.labels.forEach(o=>o.destroy());
        this.rows.forEach(r=>{r.label.destroy();r.delta.destroy();});
        this.rows.clear(); this.seen.clear(); this.art.clear(); this.labels.clear();
      }
      return;
    }
    const live = new Set<string>();
    const image = (id:string, key:string, frame:number, x:number,y:number) => {
      live.add(id);
      let sprite = this.art.get(id);
      if (!sprite) {
        sprite = this.scene.add.image(x,y,key,key==='closed'?undefined:frame);
        this.art.set(id,sprite);
      }
      if(sprite.texture.key!==key) sprite.setTexture(key);
      if(key!=='closed') sprite.setFrame(frame);
      return sprite.setPosition(x,y);
    };
    const now = state.now;
    for (const c of state.chests) {
      const age = c.opened === undefined ? -1 : now-c.opened;
      const key = age<0 ? 'closed' : 'bat';
      const frame = age<0 ? 0 : Math.min(2,Math.floor(age*3/500));
      const size = age<0 ? 145+5*Math.sin(now/220) : 145+age*.05;
      const sprite = image('c'+c.id,key,frame,c.x,c.y-33);
      sprite.setDisplaySize(size,size).setDepth(age<0?c.y+1:9200);
      if (age<0) {
        const pulse = (now%1000)/1000;
        g.lineStyle(4,0xffdb72,.95).strokeEllipse(c.x,c.y,110,38);
        g.lineStyle(5,0xffed92,1-pulse).strokeEllipse(c.x,c.y,110+70*pulse,38+25*pulse);
        const y=c.y-110+5*Math.sin(now/170);
        g.fillStyle(0x462e21).fillTriangle(c.x-18,y,c.x+18,y,c.x,y+20);
        g.fillStyle(0xffdf72).fillTriangle(c.x-12,y+2,c.x+12,y+2,c.x,y+15);
      }
    }
    for (const s of state.shots) {
      image('s'+s.id,'bolt',Math.floor(now/60)%9,s.x,s.y-66).setRotation(s.angle).setScale(.86).setDepth(9500);
    }
    this.scores(match.scores,state,dt);
    const liveLabels = new Set<number>();
    for (const event of state.events) {
      const age = now-event.at;
      if (!this.seen.has(event.id)) {
        this.seen.add(event.id);
        if (age<300) powerSound(event.kind);
      }
      if (event.kind==='launch' && event.reward && age<720) {
        const key = event.reward;
        const theft = state.events.find(e=>e.kind==='thief' && e.owner===event.owner && e.at===event.at);
        const final = key==='ice'?4:5;
        // The supplied gold graphic has a baked +3. Use a neutral open chest for partial steals.
        const partial = key==='thief' && theft?.amount!==3;
        const frame = partial ? 2 : Math.min(final,3+Math.floor(age/95));
        image('e'+event.id,key,frame,event.x,event.y-68-age*.07).setScale(.9).setAlpha(Math.min(1,(720-age)/240)).setDepth(9450);
        let text = this.labels.get(event.id);
        if (!text) {
          text=this.scene.add.text(event.x,0,{ice:'Frost Trap',bat:'Magic Bat',thief:'Point Thief'}[key],style).setOrigin(.5).setDepth(9600);
          this.labels.set(event.id,text);
        }
        liveLabels.add(event.id);
        text.setY(Math.max(38,event.y-157-age*.07)).setAlpha(Math.min(1,(720-age)/220));
      }
      if ((event.kind==='break'||event.kind==='bat') && age<390) {
        const r = 15+age*.22;
        for(let i=0;i<12;i++){
          const angle=i*Math.PI/6;
          const x=event.x+r*Math.cos(angle),y=event.y-63+r*Math.sin(angle);
          g.fillStyle(event.kind==='break'?0xb0f9ff:0xffdd59,1-age/390);
          g.fillTriangle(x-6,y+5,x+6,y+3,x+Math.cos(angle)*14,y+Math.sin(angle)*19);
        }
        if(event.kind==='bat' && event.target){
          const owner=views.get(event.owner)?.root, target=views.get(event.target)?.root;
          if(owner && target) this.bat(owner.x,owner.y,Math.sign(target.x-owner.x)||1,age);
        }
      }
    }
    for (const [id,view] of views) {
      const {x,y}=view.root;
      if(state.held[id]==='bat') this.bat(x,y,1,0);
      const lock=state.locks[id];
      if(lock?.kind==='ice'){
        for(let i=-2;i<=2;i++){
          const a=x+i*19, h=30+Math.abs(i)*16;
          g.fillStyle(0x71dfff,.85).fillTriangle(a-14,y,a+13,y,a+i*6,y-h);
          g.fillStyle(0xe4fdff,.9).fillTriangle(a-10,y-4,a-2,y-8,a+i*6,y-h);
        }
        for(let i=0;i<14;i++){
          g.fillStyle(0xdffaff,.9).fillCircle(x+Math.sin(i*18+now/440)*53,y-(i*41+now*.07)%142,2+i%3);
        }
      } else if(lock) {
        const center=y-114;
        g.lineStyle(2,0xffdb70,.8).strokeEllipse(x,center,103,27);
        for(let i=0;i<6;i++){
          const a=now/215+i*Math.PI/3, bx=x+52*Math.cos(a),by=center+13*Math.sin(a);
          if(i%3===0) {
            const dir=Math.sin(a)>0?-1:1;
            g.fillStyle(0x398cff).fillEllipse(bx,by,24,17);
            g.fillStyle(0xa6ecff).fillTriangle(bx,by,bx-dir*16,by+Math.sin(now/55)*12-6,bx-dir*7,by+6);
            g.fillStyle(0xffbf4b).fillTriangle(bx+dir*10,by-4,bx+dir*19,by,bx+dir*10,by+3);
            g.fillStyle(0x101833).fillCircle(bx+dir*5,by-3,2);
          } else {
            g.fillStyle(0xffdd52).fillTriangle(bx-8,by+4,bx+8,by+4,bx,by-9).fillTriangle(bx-8,by-4,bx+8,by-4,bx,by+9);
          }
        }
      }
    }
    for(const [key,obj] of this.art) if(!live.has(key)){ obj.destroy();this.art.delete(key); }
    for(const [key,obj] of this.labels) if(!liveLabels.has(key)){ obj.destroy();this.labels.delete(key); }
  }

  private bat(x:number,y:number,dir:number,age:number) {
    const angle=-1.24+1.85*Math.sin(Math.min(1,age/380)*Math.PI);
    const sx=x+dir*25,sy=y-58;
    const endX=sx+dir*91*Math.cos(angle),endY=sy+91*Math.sin(angle);
    const g=this.graphics;
    g.lineStyle(11,0x743c1f).lineBetween(sx,sy,endX,endY);
    g.lineStyle(7,0xf5bd74).lineBetween(sx,sy,endX,endY);
    g.lineStyle(17,0xc17b37).lineBetween((sx+endX)/2,(sy+endY)/2,endX,endY);
    g.fillStyle(0xe6a45e).fillCircle(endX,endY,9);
    g.lineStyle(3,0xffdb8a).lineBetween((sx+endX)/2,(sy+endY)/2-4,endX,endY-4);
  }

  private scores(scores:RoundScore[],state:PowerState,dt:number) {
    const cols=Math.min(5,scores.length), blend=1-Math.exp(-dt*12);
    const thefts=state.events.filter(e=>e.kind==='thief').reverse();
    scores.forEach((s,i)=>{
      const x=960+((i%cols)-(cols-1)/2)*258, y=136+Math.floor(i/cols)*39;
      let row=this.rows.get(s.playerId);
      if(!row){
        const label=this.scene.add.text(x,y,'',style).setOrigin(.5).setDepth(10001);
        const delta=this.scene.add.text(x,y,'',{...style,fontSize:'29px'}).setOrigin(.5).setDepth(10002);
        row={label,delta,value:s.points}; this.rows.set(s.playerId,row);
      }
      const {label,delta}=row;
      row.value+=(s.points-row.value)*blend;
      const rank=1+scores.filter(other=>other.points>s.points).length;
      label.setPosition(label.x+(x-label.x)*blend,label.y+(y-label.y)*blend);
      label.setText('#'+rank+'  '+s.name+'  '+Math.round(row.value)).setScale(Math.min(1,191/label.width));
      const theft=thefts.find(e=>e.owner===s.playerId||e.target===s.playerId);
      delta.setVisible(!!theft);
      if(theft){
        const gain=theft.owner===s.playerId,age=state.now-theft.at;
        delta.setText((gain?'+':'−')+theft.amount).setColor(gain?'#7aff9e':'#ff7777');
        delta.setPosition(label.x+119,label.y-8-age*.022).setAlpha(Math.min(1,(1250-age)/320));
      }
    });
  }
}
