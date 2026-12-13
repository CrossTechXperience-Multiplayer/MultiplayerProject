import Phaser from 'phaser';
import { VIEW } from '../game/view';
import { MOTION, type PlayerMotion } from '../game/PlayerMotion';
import { BRAND } from '../game/worlds';
import { getRig, partKey, skinKey, type RigPivots } from '../game/skins';

/** On-screen height of a sprite character, in px. */
const SPRITE_H = 125;

/** Animation feel. All the "juice" numbers in one place. */
const ANIM = {
  strideRadPerPx: 0.055, // walk phase per px travelled (one step every ~57 px)
  lean: 0.14, // lean into the direction of travel at full speed (rad)
  legLift: 14, // rig: how high a foot lifts (part-canvas px)
  legSwing: 0.12, // rig: foot swings outward while lifted (rad)
  idleSway: 0.03, // gentle side-to-side sway when standing (rad)
  springK: 320, // squash spring stiffness
  springDamp: 13, // squash spring damping
  hopAfterWalk: 0.8, // small hop on arrival, only after walking at least this long (s)
  runFrom: 0.65, // above this fraction of max speed the walk blends into a run
  jump: {
    hop: { height: 16, time: 0.36, crouch: 0 }, // little arrival hop
    big: { height: 46, time: 0.62, crouch: 0.14 }, // celebration jump (e.g. after popping a balloon)
  },
  dustSpeed: 140, // dust puffs at footsteps above this speed (px/s)
};

/**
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
  private jumpT = -1; // 0..1 while jumping, -1 otherwise
  private jumpKind: keyof typeof ANIM.jump = 'hop';
  private queuedJump: keyof typeof ANIM.jump | null = null;
  private tuck = 0; // rig: how much the legs are tucked up (0..1), eased
  private run = 0; // 0 = walk, 1 = full run, eased
  private nextBlinkAt = 0;
  private blinkUntil = 0;
  private time = Math.random() * 1000;
  private hurtUntil = 0; // offset so characters don't breathe in sync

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

    this.label = scene.add
      .text(0, -top, name, { fontFamily: 'Inter, sans-serif', fontSize: '18px', fontStyle: '600', color: BRAND.creamCss, stroke: '#03070C', strokeThickness: 5 })
      .setOrigin(0.5, 1);
    this.lostIcon = scene.add
      .text(0, -top - 24, 'point at the screen', { fontFamily: 'Inter, sans-serif', fontSize: '13px', fontStyle: '600', color: '#03070C', backgroundColor: '#D8A84E', padding: { x: 6, y: 3 } })
      .setOrigin(0.5, 1)
      .setVisible(false);

    this.root = scene.add.container(0, 0, [...parts, this.body, this.label, this.lostIcon]);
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

  update(m: PlayerMotion, dt: number, nowMs: number) {
    this.time += dt;
    this.root.setPosition(m.pos.x, m.pos.y);
    this.root.setDepth(m.pos.y); // lower on screen = drawn in front

    const speed = m.speed;
    const speedNorm = Math.min(1, speed / MOTION.maxSpeed);
    const state = m.state;
    const walking = state === 'walk';

    // --- state changes: start = little stretch, stop = squash (or a happy hop after a real walk)
    if (walking && this.lastState === 'idle') {
      this.sqVel += 2.2;
      if (this.jumpT >= 0 && this.jumpKind === 'hop') this.jumpT = -1; // cancel the small hop, not a big jump
    }
    if (!walking && this.lastState === 'walk') {
      if (this.walkTime > ANIM.hopAfterWalk) this.jump('hop');
      else this.sqVel -= 3;
    }
    if (this.queuedJump && this.jumpT < 0) {
      this.jumpKind = this.queuedJump;
      this.queuedJump = null;
      this.jumpT = 0;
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
    // --- run: above runFrom the walk turns into a run (bigger steps, more lean, more dust)
    const runTarget = walking ? Phaser.Math.Clamp((speedNorm - ANIM.runFrom) / (1 - ANIM.runFrom), 0, 1) : 0;
    this.run += (runTarget - this.run) * (1 - Math.exp(-6 * dt));
    const run = this.run;

    if (stepIdx !== this.lastStep) {
      this.lastStep = stepIdx;
      if (speed > ANIM.dustSpeed) this.puff(m, stepIdx % 2 ? 12 : -12, run > 0.5 ? 2 : 1);
    }

    const hopPx = (this.mode === 'rig' ? 4 : this.mode === 'sprite' ? 11 : 7) * (1 + run * 0.8);
    const bob = walking ? Math.abs(step) * hopPx * Math.max(0.4, speedNorm) : 0;

    // --- jumps: crouch (anticipation) -> take off -> air -> land with a squash and dust
    let hopY = 0;
    let airborne = false;
    if (this.jumpT >= 0) {
      const J = ANIM.jump[this.jumpKind];
      this.jumpT += dt / J.time;
      const c = J.crouch;
      if (this.jumpT >= 1) {
        this.jumpT = -1;
        this.sqVel -= this.jumpKind === 'big' ? 4.5 : 3.4; // land with a squash
        this.puff(m, -14, this.jumpKind === 'big' ? 2 : 1);
        this.puff(m, 14, this.jumpKind === 'big' ? 2 : 1);
      } else if (this.jumpT < c) {
        this.sq = Math.min(this.sq, -0.16 * Math.sin((this.jumpT / c) * Math.PI * 0.5)); // crouch down
      } else {
        const a = (this.jumpT - c) / (1 - c); // 0..1 through the air
        hopY = Math.sin(a * Math.PI) * J.height;
        airborne = true;
        if (a < 0.2) this.sq = Math.max(this.sq, 0.1 * (1 - a / 0.2)); // stretch on take-off
      }
    }

    // --- squash & stretch spring
    this.sqVel += (-ANIM.springK * this.sq - ANIM.springDamp * this.sqVel) * dt;
    this.sq += this.sqVel * dt;
    const sq = Phaser.Math.Clamp(this.sq, -0.22, 0.18);

    // --- lean into movement, wobble per step, sway when idle
    this.lean += ((m.vel.x / MOTION.maxSpeed) * ANIM.lean * (1 + run * 0.7) - this.lean) * (1 - Math.exp(-8 * dt));
    const wobble = walking ? step * (this.mode === 'traveller' ? 0.13 : 0.06) * speedNorm * (1 + run * 0.5) : 0;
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

    if (this.mode === 'rig') this.animateRig(step, speedNorm, walking && !airborne, wobble, run, airborne, dt);
    if (this.mode === 'traveller') this.animateTraveller(m, step, walking, nowMs);

    // --- signal lost: fade a little and show a hint, so the player knows to point at the screen again
    const lost = m.signalLost(nowMs);
    this.lostIcon.setVisible(lost);
    // just hit: blink while the player is safe from another hit
    const hurt = nowMs < this.hurtUntil && Math.floor(nowMs / 90) % 2 === 0;
    this.body.setAlpha(hurt ? 0.3 : lost ? 0.6 : 1);
  }

  private animateRig(step: number, speedNorm: number, walking: boolean, wobble: number, run: number, airborne: boolean, dt: number) {
    const ease = 1 - Math.exp(-20 * dt);
    const lift = ANIM.legLift * Math.max(0.5, speedNorm) * (1 + run * 0.6);
    const swing = ANIM.legSwing * (1 + run * 0.8);
    const upL = walking ? Math.max(0, step) : 0;
    const upR = walking ? Math.max(0, -step) : 0;
    // in the air both feet tuck up and slightly inward
    this.tuck += ((airborne ? 1 : 0) - this.tuck) * (1 - Math.exp(-16 * dt));
    const tuckY = this.tuck * ANIM.legLift * 1.3;
    const legL = this.legL!;
    const legR = this.legR!;
    const head = this.head!;
    legL.y += (this.legBaseY - upL * lift - tuckY - legL.y) * ease;
    legR.y += (this.legBaseY - upR * lift - tuckY - legR.y) * ease;
    legL.rotation += (upL * swing - this.tuck * 0.18 - legL.rotation) * ease;
    legR.rotation += (-upR * swing + this.tuck * 0.18 - legR.rotation) * ease;
    // the head trails the body: counter-rotates a little and dips on each step
    // (never moves up from its rest spot, so no gap opens under the chin)
    const headTilt = walking ? -wobble * 0.9 : Math.sin(this.time * 0.9) * 0.035;
    head.rotation += (headTilt - head.rotation) * ease;
    head.y = this.headBaseY + (walking ? Math.abs(step) * 5 : Math.max(0, -this.sq) * 25);
  }

  private animateTraveller(m: PlayerMotion, step: number, walking: boolean, nowMs: number) {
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

  /** A little dust cloud at the feet that drifts back and fades. */
  private puff(m: PlayerMotion, dx: number, count: number) {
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

  /**
   * Make the character jump. 'big' = celebration jump with a crouch first, 'hop' = small hop.
   * A jump asked for while already jumping starts right after the current one lands.
   */
  jump(kind: keyof typeof ANIM.jump = 'big') {
    if (this.jumpT < 0) {
      this.jumpKind = kind;
      this.jumpT = 0;
    } else if (kind === 'big') {
      this.queuedJump = 'big';
    }
  }

  /** Blink until this scene time (ms), after a hazard hit. */
  hurt(untilMs: number) {
    this.hurtUntil = untilMs;
    this.sqVel -= 4; // knocked flat for a moment
  }

  destroy() {
    this.root.destroy();
  }
}
