import Phaser from 'phaser';
import { VIEW, WORLD_H, WORLD_W, type CoinState, type FxMsg, type MatchState, type PlayerState, type RuneState } from '@playercontrol/shared';

/**
 * Hazards on the big screen (fire runes, dropped coins, stun rings, "-2" / "+1").
 * Everything comes from the server: `MatchState.runes` / `coins`, `PlayerState.stunned` and `FxMsg`.
 * Art: packages/display/public/sprites/hazards/ (cut from the Meshy sheets in Parts/PlayerMovement).
 */
export function preloadHazards(scene: Phaser.Scene): void {
  const img = (k: string) => { if (!scene.textures.exists(k)) scene.load.image(k, `sprites/hazards/${k}.png`); };
  for (let i = 0; i < 3; i++) img(`rune-${i}`);
  for (let i = 0; i < 4; i++) img(`fire-${i}`);
  for (let i = 0; i < 4; i++) img(`stun-${i}`);
}

const RUNE_DEPTH = -0.2; // on the floor (floor image is -0.5), under characters and props
const RUNE_FRAME = { dark: 0, warn: 1, fire: 2 } as const;
const FIRE_SEQ = [0, 1, 2, 1, 2, 3]; // burst, tall, tall, flicker, smoke over the 1 s burn
const px = (x: number, y: number) => ({ x: x * WORLD_W, y: y * WORLD_H });

type RuneSprite = { base: Phaser.GameObjects.Image; pillar: Phaser.GameObjects.Image; size: number; appear: number };
type CoinSprite = { root: Phaser.GameObjects.Container; face: Phaser.GameObjects.Container; t: number };

export class HazardView {
  private runes = new Map<number, RuneSprite>();
  private coins = new Map<number, CoinSprite>();
  private stuns = new Map<string, Phaser.GameObjects.Image>();

  constructor(private scene: Phaser.Scene) {}

  update(m: MatchState | null, players: readonly PlayerState[], dt: number, nowMs: number): void {
    this.syncRunes(m?.phase === 'play' ? m.runes : [], nowMs / 1000);
    this.syncCoins(m?.phase === 'play' ? m.coins : [], dt, nowMs);
    this.syncStuns(players, nowMs / 1000);
  }

  /** One-off effects: "-2" on a hit, "+1" on a coin, a little shake when fire erupts. */
  fx(msg: FxMsg): void {
    const p = px(msg.x, msg.y);
    if (msg.kind === 'hit') {
      floatText(this.scene, p.x, p.y - 150, msg.lost ? `-${msg.lost}` : 'OUCH', '#ff5a3c', 40);
      this.scene.cameras.main.shake(140, 0.005);
    } else if (msg.kind === 'coin') {
      floatText(this.scene, p.x, p.y - 40, '+1', '#ffd23f', 28);
    } else {
      this.scene.cameras.main.shake(90, 0.0025);
    }
  }

  private syncRunes(list: readonly RuneState[], timeS: number): void {
    const live = new Set(list.map((r) => r.id));
    for (const [id, s] of this.runes) {
      if (live.has(id)) continue;
      this.runes.delete(id);
      this.scene.tweens.add({ targets: [s.base, s.pillar], alpha: 0, duration: 300, onComplete: () => { s.base.destroy(); s.pillar.destroy(); } });
    }
    for (const r of list) {
      const c = px(r.x, r.y);
      const size = (r.r * WORLD_H * 2) / 0.95; // the stone ring fills ~95% of the image
      let s = this.runes.get(r.id);
      if (!s) {
        s = {
          base: this.scene.add.image(c.x, c.y, 'rune-0').setDepth(RUNE_DEPTH),
          pillar: this.scene.add.image(c.x, c.y, 'fire-0').setOrigin(0.5, 1).setVisible(false),
          size, appear: 0,
        };
        this.runes.set(r.id, s);
      }
      // grow in when it appears or moves to a new spot
      const moved = Math.abs(s.base.x - c.x) > 1 || Math.abs(s.base.y - c.y) > 1;
      if (moved) s.appear = 0.2;
      s.appear = Math.min(1, s.appear + 0.08);
      const pulse = r.phase === 'warn' ? 1 + Math.sin(timeS * (10 + r.progress * 14)) * 0.05 : 1;
      const w = size * s.appear * pulse;
      s.base.setPosition(c.x, c.y).setTexture(`rune-${RUNE_FRAME[r.phase]}`).setDisplaySize(w, w * VIEW.squash);

      if (r.phase === 'fire') {
        const f = FIRE_SEQ[Math.min(FIRE_SEQ.length - 1, Math.floor(r.progress * FIRE_SEQ.length))]!;
        const h = size * 2.1;
        s.pillar.setVisible(true).setTexture(`fire-${f}`).setPosition(c.x, c.y + size * VIEW.squash * 0.12).setDepth(c.y + 1);
        s.pillar.setDisplaySize((h * s.pillar.width) / s.pillar.height, h);
      } else {
        s.pillar.setVisible(false);
      }
    }
  }

  private syncCoins(list: readonly CoinState[], dt: number, nowMs: number): void {
    const live = new Set(list.map((c) => c.id));
    for (const [id, s] of this.coins) if (!live.has(id)) { s.root.destroy(); this.coins.delete(id); }
    for (const c of list) {
      let s = this.coins.get(c.id);
      if (!s) {
        const from = px(c.fromX, c.fromY), to = px(c.x, c.y);
        const shadow = this.scene.add.ellipse(0, 0, 26, 26 * VIEW.squash * 0.5, 0x000000, 0.35);
        const face = this.scene.add.container(0, -16, [
          this.scene.add.circle(0, 0, 13, 0xffc93c).setStrokeStyle(3, 0x8a5a00),
          this.scene.add.star(0, 0, 5, 3.5, 7.5, 0xfff1b0),
        ]);
        const root = this.scene.add.container(from.x, from.y, [shadow, face]);
        this.scene.tweens.add({ targets: root, x: to.x, y: to.y, duration: 380, ease: 'Quad.Out' }); // arc out of the fire
        this.scene.tweens.add({ targets: face, y: -70, duration: 190, yoyo: true, ease: 'Quad.Out' });
        s = { root, face, t: Math.random() * 6 };
        this.coins.set(c.id, s);
      }
      s.t += dt;
      s.root.setDepth(s.root.y);
      s.face.scaleX = Math.cos(s.t * 5); // fake spin
      const left = c.lifeS - c.ageS;
      s.root.setAlpha(left < 1.5 && Math.floor(nowMs / 120) % 2 === 0 ? 0.3 : 1);
    }
  }

  private syncStuns(players: readonly PlayerState[], timeS: number): void {
    const stunned = new Set(players.filter((p) => p.stunned).map((p) => p.id));
    for (const [id, img] of this.stuns) if (!stunned.has(id)) { img.destroy(); this.stuns.delete(id); }
    for (const p of players) {
      if (!p.stunned) continue;
      let img = this.stuns.get(p.id);
      if (!img) this.stuns.set(p.id, (img = this.scene.add.image(0, 0, 'stun-0').setDisplaySize(110, 86)));
      const c = px(p.x, p.y);
      img.setTexture(`stun-${Math.floor(timeS * 12) % 4}`).setPosition(c.x, c.y - 150).setDepth(c.y + 2);
    }
  }
}

function floatText(scene: Phaser.Scene, x: number, y: number, text: string, color: string, size: number): void {
  const t = scene.add
    .text(x, y, text, { fontFamily: 'system-ui, sans-serif', fontSize: `${size}px`, fontStyle: '800', color, stroke: '#03070C', strokeThickness: 6 })
    .setOrigin(0.5).setDepth(10_000).setScale(0.4);
  scene.tweens.add({ targets: t, scale: 1, duration: 160, ease: 'Back.Out' });
  scene.tweens.add({ targets: t, y: y - 70, alpha: 0, duration: 800, delay: 250, ease: 'Sine.In', onComplete: () => t.destroy() });
}
