import Phaser from 'phaser';
import { POWER_LOCK_MS, MOTION, VIEW, WALK_THRESHOLD, type Vec } from '@playercontrol/shared';
import { getRig, partKey, skinKey, type RigPivots } from './skins.ts';

/** Lumora brand colours. */
export const BRAND = { gold: 0xd8a84e, creamCss: '#F2EEE4' };
const FONT = 'Inter, system-ui, sans-serif';

/** What the view needs per frame (world units). lost = no aim from this phone right now. */
export type Pose = { pos: Vec; vel: Vec; lost: boolean };

/** On-screen height of a sprite character, in px. */
const SPRITE_H = 125; // keep CHARACTER_BOX in shared/motion.ts in step (markers keep-out)

/** Animation feel. All the "juice" numbers in one place. */
const ANIM = {
  strideRadPerPx: 0.055, // walk phase per px travelled (one step every ~57 px)
  lean: 0.14, // lean into the direction of travel at full speed (rad)
  legLift: 14, // rig: how high a foot lifts (part-canvas px)
  legSwing: 0.12, // rig: foot swings outward while lifted (rad)
  idleSway: 0.03, // gentle side-to-side sway when standing (rad)
  springK: 320, // squash spring stiffness
  springDamp: 13, // squash spring damping
  hopHeight: 16, // happy hop on arrival (px)
  hopTime: 0.36, // s
  hopAfterWalk: 0.8, // only hop after walking at least this long (s)
  dustSpeed: 140, // dust puffs at footsteps above this speed (px/s)
};

/**
 * From Parts/PlayerMovement `render/CharacterView.ts`; now fed by server state (Pose) instead of local PlayerMotion.
 * Draws one character in 3/4 top-down view, in one of three ways:
 *  - rigged sprite: head / body / two legs cut from a 2D image (see tools/cutout.py),
 *    animated in code so the legs really step;
 *  - plain sprite: one image that hops;
 *  - the code-drawn "portal traveller" (fallback when no sprite is available).
 * Sprites get a ring in the player's colour so look-alike characters stay apart.
 *
 * The container's position is the character's FEET, so depth sorting and
 * "standing on a portal" both use the feet.
 */
export class CharacterView {
  readonly root: Phaser.GameObjects.Container;
  private scene: Phaser.Scene;
  private body: Phaser.GameObjects.Container; // everything that bobs/leans/flips
  private shadow: Phaser.GameObjects.Ellipse;
  private label: Phaser.GameObjects.Text;
  private lostIcon: Phaser.GameObjects.Text;
  private crown: Phaser.GameObjects.Container;
  private crowned = false;
  private top = 0; // label height above the feet
  private mode: 'rig' | 'sprite' | 'traveller';

  // rigged sprite parts
  private legL?: Phaser.GameObjects.Image;
  private legR?: Phaser.GameObjects.Image;
  private head?: Phaser.GameObjects.Image;
  private headBaseY = 0;
  private legBaseY = 0;

  // code-drawn traveller only
  private footL?: Phaser.GameObjects.Ellipse;
  private footR?: Phaser.GameObjects.Ellipse;
  private pupils?: Phaser.GameObjects.Container;
  private eyelids?: Phaser.GameObjects.Container;
  private orbGlow?: Phaser.GameObjects.Arc;

  private walkPhase = 0;
  private lastStep = 0;
  private facing = 1; // 1 = right, -1 = left
  private facingVisual = 1; // eased value used for the flip
  private lean = 0;
  private lastState: 'idle' | 'walk' = 'idle';
  private walkTime = 0; // how long we've been walking without stopping
  private sq = 0; // squash/stretch spring (negative = squashed)
  private sqVel = 0;
  private hopT = -1; // 0..1 while doing the arrival hop, -1 otherwise
  private hopBoost = 1; // hop height factor (celebrate() hops higher)
  private nextBlinkAt = 0;
  private blinkUntil = 0;
  private time = Math.random() * 1000; // offset so characters don't breathe in sync

  constructor(scene: Phaser.Scene, color: number, name: string, skin?: string) {
    this.scene = scene;
    const rig = skin ? getRig(scene, skin) : undefined;
    this.mode = rig ? 'rig' : skin && scene.textures.exists(skinKey(skin)) ? 'sprite' : 'traveller';

    const parts: Phaser.GameObjects.GameObject[] = [];
    const shadowW = this.mode === 'traveller' ? 54 : 70;
    this.shadow = scene.add.ellipse(0, 0, shadowW, shadowW * VIEW.squash * 0.55, 0x000000, 0.45);
    parts.push(this.shadow);

    if (this.mode === 'traveller') {
      this.body = this.buildTraveller(scene, color);
    } else {
      // player-colour ring on the floor
      parts.push(scene.add.ellipse(0, 0, 84, 84 * VIEW.squash * 0.55).setStrokeStyle(4, color, 0.95));
      this.body = this.mode === 'rig' ? this.buildRig(scene, skin!, rig!) : this.buildSprite(scene, skin!);
    }
    const top = this.mode === 'traveller' ? 92 : SPRITE_H + 8;
    this.top = top;
    // winner's crown: sits on the head inside the body, so it bobs, hops and leans along
    this.crown = CharacterView.buildCrown(scene).setPosition(0, -top + 12).setVisible(false).setScale(0);
    this.body.add(this.crown);

    this.label = scene.add
      .text(0, -top, name, { fontFamily: FONT, fontSize: '18px', fontStyle: '600', color: BRAND.creamCss, stroke: '#03070C', strokeThickness: 5 })
      .setOrigin(0.5, 1);
    this.lostIcon = scene.add
      .text(0, -top - 24, 'point at the screen', { fontFamily: FONT, fontSize: '13px', fontStyle: '600', color: '#03070C', backgroundColor: '#D8A84E', padding: { x: 6, y: 3 } })
      .setOrigin(0.5, 1)
      .setVisible(false);

    this.root = scene.add.container(0, 0, [...parts, this.body, this.label, this.lostIcon]);
  }

  /** Show or hide the round winner's crown (pops in with a sparkle, shrinks away). The name moves up over it. */
  setCrown(on: boolean) {
    if (on === this.crowned) return;
    this.crowned = on;
    this.scene.tweens.killTweensOf(this.crown);
    if (on) {
      this.crown.setVisible(true).setScale(0).setAngle(-25);
      this.scene.tweens.add({ targets: this.crown, scale: 1, angle: 0, duration: 500, ease: 'Back.Out' });
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const s = this.scene.add.text(this.root.x, this.root.y - this.top, '✦', { fontFamily: FONT, fontSize: '20px', color: '#ffe38a' })
          .setOrigin(0.5).setDepth(this.root.depth + 1);
        this.scene.tweens.add({ targets: s, x: s.x + Math.cos(a) * 55, y: s.y + Math.sin(a) * 40, alpha: 0, duration: 650, ease: 'Quad.Out', onComplete: () => s.destroy() });
      }
    } else {
      this.scene.tweens.add({ targets: this.crown, scale: 0, duration: 250, ease: 'Back.In', onComplete: () => this.crown.setVisible(false) });
    }
    const lift = on ? 30 : 0;
    this.label.setY(-this.top - lift);
    this.lostIcon.setY(-this.top - 24 - lift);
  }

  /** Gold crown, ~46 x 30 px, origin at the bottom centre of its band. */
  private static buildCrown(scene: Phaser.Scene): Phaser.GameObjects.Container {
    const g = scene.add.graphics();
    const gold = 0xf2c23a, dark = 0xa8741a;
    g.fillStyle(gold, 1).lineStyle(2.5, dark, 1);
    const pts = [-23, 0, -23, -22, -12, -11, 0, -28, 12, -11, 23, -22, 23, 0].reduce<Phaser.Math.Vector2[]>((a, v, i, all) => (i % 2 ? a : [...a, new Phaser.Math.Vector2(v, all[i + 1]!)]), []);
    g.fillPoints(pts, true).strokePoints(pts, true);
    g.fillStyle(dark, 1).fillRect(-23, -7, 46, 3);
    g.fillStyle(0xe6194b, 1).fillCircle(0, -14, 3.5);
    g.fillStyle(0x4363d8, 1).fillCircle(-12, -4, 2.5).fillCircle(12, -4, 2.5);
    g.fillStyle(0xffffff, 0.9).fillCircle(-23, -23, 3).fillCircle(0, -29, 3.5).fillCircle(23, -23, 3);
    return scene.add.container(0, 0, [g]);
  }

  // ---------------------------------------------------------------- builders

  private buildSprite(scene: Phaser.Scene, skin: string) {
    const img = scene.add.image(0, 0, skinKey(skin)).setOrigin(0.5, 0.97);
    img.setScale(SPRITE_H / img.height);
    return scene.add.container(0, 0, [img]);
  }

  /** All parts share one canvas; each is placed at its pivot so they line up. */
  private buildRig(scene: Phaser.Scene, skin: string, pivots: RigPivots) {
    const body = scene.add.image(0, 0, partKey(skin, 'body')).setOrigin(0.5, 0.97);
    const W = body.width;
    const H = body.height;
    const at = (part: 'legL' | 'legR' | 'head') => {
      const [px, py] = pivots[part];
      return scene.add.image((px - 0.5) * W, (py - 0.97) * H, partKey(skin, part)).setOrigin(px, py);
    };
    this.legL = at('legL');
    this.legR = at('legR');
    this.head = at('head');
    this.legBaseY = this.legL.y;
    this.headBaseY = this.head.y;
    const rig = scene.add.container(0, 0, [this.legL, this.legR, body, this.head]).setScale(SPRITE_H / H);
    return scene.add.container(0, 0, [rig]);
  }

  private buildTraveller(scene: Phaser.Scene, color: number) {
    const light = Phaser.Display.Color.IntegerToColor(color).lighten(22).color;
    const dark = Phaser.Display.Color.IntegerToColor(color).darken(30).color;

    this.footL = scene.add.ellipse(-11, -4, 16, 9, dark);
    this.footR = scene.add.ellipse(11, -4, 16, 9, dark);
    const torso = scene.add.ellipse(0, -34, 52, 58, color).setStrokeStyle(3, dark);
    const belly = scene.add.ellipse(0, -24, 30, 26, light, 0.9);
    const eyeWhites = [scene.add.ellipse(-10, -44, 17, 19, 0xffffff), scene.add.ellipse(10, -44, 17, 19, 0xffffff)];
    this.pupils = scene.add.container(0, 0, [scene.add.circle(-10, -44, 4.5, 0x101418), scene.add.circle(10, -44, 4.5, 0x101418)]);
    this.eyelids = scene.add.container(0, 0, [scene.add.ellipse(-10, -44, 19, 21, color), scene.add.ellipse(10, -44, 19, 21, color)]);
    this.eyelids.setVisible(false);
    const stalk = scene.add.line(0, 0, 2, -62, 7, -78, dark).setOrigin(0, 0).setLineWidth(3);
    this.orbGlow = scene.add.circle(7, -80, 11, BRAND.gold, 0.25);
    const orb = scene.add.circle(7, -80, 5, BRAND.gold).setStrokeStyle(1.5, 0xfff1c9);
    return scene.add.container(0, 0, [this.footL, this.footR, torso, belly, ...eyeWhites, this.pupils, this.eyelids, stalk, this.orbGlow, orb]);
  }

  // ---------------------------------------------------------------- per frame

  private iced = false;
  powerPose(kind?: 'ice' | 'bat', elapsed = 0, direction = 1) {
    if (this.iced !== (kind === 'ice')) {
      this.iced = kind === 'ice';
      const tint = (group: Phaser.GameObjects.Container) => {
        for (const part of group.list) {
          if (part instanceof Phaser.GameObjects.Container) tint(part);
          if (part instanceof Phaser.GameObjects.Image) part.setTint(this.iced ? 0x62ceff : 0xffffff);
        }
      };
      tint(this.body);
    }
    this.body.x = 0;
    if (!kind) return;
    this.hopT = -1;
    this.walkTime = 0;
    this.body.setPosition(0,0).setRotation(0).setScale(this.facing,1);
    if (kind === 'bat') {
      const fall = Math.min(1,elapsed/190,(POWER_LOCK_MS-elapsed)/200);
      this.body.x = direction*fall*19;
      this.body.rotation = direction*fall*(.38+.63*Math.sin(Math.min(1,elapsed/350)*Math.PI));
      this.body.scaleY = 1-.34*fall;
      this.body.y = -10*Math.sin(Math.min(1,elapsed/210)*Math.PI);
      if (this.legL && this.legR) {
        this.legL.rotation = .95*fall;
        this.legR.rotation = -.95*fall;
      }
    }
  }

  update(m: Pose, dt: number, nowMs: number) {
    this.time += dt;
    this.root.setPosition(m.pos.x, m.pos.y);
    this.root.setDepth(m.pos.y); // lower on screen = drawn in front

    const speed = Math.hypot(m.vel.x, m.vel.y);
    const speedNorm = Math.min(1, speed / MOTION.maxSpeed);
    const state = speed > WALK_THRESHOLD ? 'walk' : 'idle';
    const walking = state === 'walk';

    // --- state changes: start = little stretch, stop = squash (or a happy hop after a real walk)
    if (walking && this.lastState === 'idle') {
      this.sqVel += 2.2;
      this.hopT = -1;
    }
    if (!walking && this.lastState === 'walk') {
      if (this.walkTime > ANIM.hopAfterWalk) { this.hopT = 0; this.hopBoost = 1; }
      else this.sqVel -= 3;
    }
    this.walkTime = walking ? this.walkTime + dt : 0;
    this.lastState = state;

    // --- facing: only flip on clear horizontal movement, then ease the flip so it "turns"
    if (Math.abs(m.vel.x) > 60) this.facing = Math.sign(m.vel.x);
    this.facingVisual += (this.facing - this.facingVisual) * (1 - Math.exp(-18 * dt));

    // --- walk cycle: phase advances with distance travelled, so feet don't "skate"
    if (walking) this.walkPhase += speed * dt * ANIM.strideRadPerPx;
    const step = walking ? Math.sin(this.walkPhase) : 0;
    const stepIdx = Math.floor(this.walkPhase / Math.PI);
    if (stepIdx !== this.lastStep) {
      this.lastStep = stepIdx;
      if (speed > ANIM.dustSpeed) this.puff(m, stepIdx % 2 ? 12 : -12, 1);
    }

    const hopPx = this.mode === 'rig' ? 4 : this.mode === 'sprite' ? 11 : 7;
    const bob = walking ? Math.abs(step) * hopPx * Math.max(0.4, speedNorm) : 0;

    // --- arrival hop
    let hopY = 0;
    if (this.hopT >= 0) {
      this.hopT += dt / ANIM.hopTime;
      if (this.hopT >= 1) {
        this.hopT = -1;
        this.sqVel -= 3.4; // land with a squash
        this.puff(m, -14, 1);
        this.puff(m, 14, 1);
      } else {
        hopY = Math.sin(this.hopT * Math.PI) * ANIM.hopHeight * this.hopBoost;
        if (this.hopT < 0.15) this.sq = Math.max(this.sq, 0.06); // stretch on take-off
      }
    }

    // --- squash & stretch spring
    this.sqVel += (-ANIM.springK * this.sq - ANIM.springDamp * this.sqVel) * dt;
    this.sq += this.sqVel * dt;
    const sq = Phaser.Math.Clamp(this.sq, -0.22, 0.18);

    // --- lean into movement, wobble per step, sway when idle
    this.lean += ((m.vel.x / MOTION.maxSpeed) * ANIM.lean - this.lean) * (1 - Math.exp(-8 * dt));
    const wobble = walking ? step * (this.mode === 'traveller' ? 0.13 : 0.06) * speedNorm : 0;
    const sway = walking ? 0 : Math.sin(this.time * 1.4) * ANIM.idleSway;
    const breathe = walking ? 0 : Math.sin(this.time * 2.4) * 0.02;

    this.body.y = -bob - hopY;
    this.body.rotation = this.lean + wobble + sway;
    // never thinner than 35% mid-turn, so it reads as a quick spin, not a sliver
    const flip = Math.sign(this.facingVisual || 1) * Math.max(0.35, Math.abs(this.facingVisual));
    this.body.scaleX = flip * (1 - sq * 0.8);
    this.body.scaleY = 1 + sq + breathe;

    // shadow shrinks as the body goes up
    this.shadow.setScale(Math.max(0.5, 1 - (bob + hopY) * 0.018));

    if (this.mode === 'rig') this.animateRig(step, speedNorm, walking, wobble, dt);
    if (this.mode === 'traveller') this.animateTraveller(m, step, walking, nowMs);

    // --- signal lost: fade a little and show a hint, so the player knows to point at the screen again
    const lost = m.lost;
    this.lostIcon.setVisible(lost);
    this.body.setAlpha(lost ? 0.6 : 1);
  }

  private animateRig(step: number, speedNorm: number, walking: boolean, wobble: number, dt: number) {
    const ease = 1 - Math.exp(-20 * dt);
    const lift = ANIM.legLift * Math.max(0.5, speedNorm);
    const upL = walking ? Math.max(0, step) : 0;
    const upR = walking ? Math.max(0, -step) : 0;
    const legL = this.legL!;
    const legR = this.legR!;
    const head = this.head!;
    legL.y += (this.legBaseY - upL * lift - legL.y) * ease;
    legR.y += (this.legBaseY - upR * lift - legR.y) * ease;
    legL.rotation += (upL * ANIM.legSwing - legL.rotation) * ease;
    legR.rotation += (-upR * ANIM.legSwing - legR.rotation) * ease;
    // the head trails the body: counter-rotates a little and dips on each step
    // (never moves up from its rest spot, so no gap opens under the chin)
    const headTilt = walking ? -wobble * 0.9 : Math.sin(this.time * 0.9) * 0.035;
    head.rotation += (headTilt - head.rotation) * ease;
    head.y = this.headBaseY + (walking ? Math.abs(step) * 5 : Math.max(0, -this.sq) * 25);
  }

  private animateTraveller(m: Pose, step: number, walking: boolean, nowMs: number) {
    const footSwing = walking ? 6 : 0;
    this.footL!.x = -11 + step * footSwing;
    this.footR!.x = 11 - step * footSwing;
    this.footL!.y = -4 - Math.max(0, step) * 4;
    this.footR!.y = -4 - Math.max(0, -step) * 4;
    // pupils look where we're going (x is flipped by the body scale, so use abs-facing space)
    this.pupils!.setPosition((Math.abs(m.vel.x) / MOTION.maxSpeed) * 3.5, (m.vel.y / MOTION.maxSpeed) * 3.5);
    if (nowMs > this.nextBlinkAt) {
      this.blinkUntil = nowMs + 120;
      this.nextBlinkAt = nowMs + 2500 + Math.random() * 3500;
    }
    this.eyelids!.setVisible(nowMs < this.blinkUntil);
    this.orbGlow!.setScale(1 + Math.sin(this.time * 3) * 0.2);
  }

  /** A big happy hop (e.g. standing on your own name on the highscore board). */
  celebrate() {
    if (this.hopT >= 0) return;
    this.hopT = 0;
    this.hopBoost = 2.6;
  }

  /** A little dust cloud at the feet that drifts back and fades. */
  private puff(m: Pose, dx: number, count: number) {
    for (let i = 0; i < count; i++) {
      const p = this.scene.add
        .ellipse(m.pos.x + dx + (Math.random() - 0.5) * 6, m.pos.y - 2, 12, 12 * VIEW.squash, 0xf2eee4, 0.45)
        .setDepth(m.pos.y - 1);
      this.scene.tweens.add({
        targets: p,
        x: p.x - m.vel.x * 0.06 + (Math.random() - 0.5) * 10,
        y: p.y - 6 - Math.random() * 4,
        scale: 2 + Math.random() * 0.6,
        alpha: 0,
        duration: 420 + Math.random() * 160,
        ease: 'Quad.Out',
        onComplete: () => p.destroy(),
      });
    }
  }

  destroy() {
    this.root.destroy();
  }
}
