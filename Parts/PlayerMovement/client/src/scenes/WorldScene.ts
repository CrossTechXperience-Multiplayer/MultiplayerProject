import Phaser from 'phaser';
import type { Vec } from '../game/PlayerMotion';
import { session } from '../game/session';
import { THEMES } from '../game/themes';
import { BRAND, WORLDS, type WorldDef } from '../game/worlds';
import { BALLOON, BalloonRound } from '../game/balloons';
import { scoreboard } from '../game/scoreboard';
import { buildThemeEnvironment, PLAY_AREA, WORLD_H, WORLD_W } from '../render/Environment';
import { BalloonView } from '../render/BalloonView';
import { FireRunes, type FireEvent } from '../game/fireRunes';
import { CoinView, RuneView, StunView, floatText, preloadFire } from '../render/FireRuneView';
import { LiveBoard, showResults, type BoardRow } from '../render/ScoreboardView';
import { PlayScene } from './PlayScene';

const INTRO_S = 1.2; // after the scene fades in
const COUNTDOWN_S = 3;
const RESULTS_S = 8;

type Phase = 'intro' | 'countdown' | 'play' | 'results';

/** Worlds that have fire rune jets in their balloon round. */
const FIRE_WORLDS = ['fantasy'];

/**
 * A themed world (look from game/themes.ts) running the "pop the balloon" mini-game:
 * intro → 3-2-1 → 45 s of popping → results card → back to the lobby.
 */
export class WorldScene extends PlayScene {
  private world!: WorldDef;
  private phase: Phase = 'intro';
  private phaseLeft = INTRO_S;
  private timerText!: Phaser.GameObjects.Text;
  private bigText!: Phaser.GameObjects.Text;
  private round!: BalloonRound;
  private balloonViews = new Map<number, BalloonView>();
  private board!: LiveBoard;
  // fire rune hazard (Fantasy world)
  private fire: FireRunes | null = null;
  private runeViews = new Map<number, RuneView>();
  private coinViews = new Map<number, CoinView>();
  private stunViews = new Map<string, StunView>();

  constructor() {
    super('world');
  }

  init(data: { worldId?: string }) {
    this.world = WORLDS.find((w) => w.id === data.worldId) ?? WORLDS[0];
    this.phase = 'intro';
    this.phaseLeft = INTRO_S;
    this.balloonViews.clear();
    this.runeViews.clear();
    this.coinViews.clear();
    this.stunViews.clear();
  }

  preload() {
    super.preload();
    preloadFire(this);
  }

  protected spawnPoint(): Vec {
    return { x: WORLD_W / 2, y: WORLD_H - 110 };
  }

  protected buildEnvironment() {
    const theme = THEMES[this.world.id] ?? THEMES.fantasy;
    this.obstacles = buildThemeEnvironment(this, theme, this.world.id);
    // balloons appear in the open middle of the world (props are kept out of PLAY_AREA)
    const area = { x: PLAY_AREA.x, y: PLAY_AREA.y, rx: PLAY_AREA.rx + 120, ry: PLAY_AREA.ry + 40, obstacles: this.obstacles };
    this.round = new BalloonRound(area);
    this.fire = FIRE_WORLDS.includes(this.world.id) ? new FireRunes(area, BALLOON.roundSeconds) : null;

    this.showBanner();
    this.board = new LiveBoard(this, 'BALLOON POP');
    this.board.update(this.rows());

    this.timerText = this.add
      .text(WORLD_W - 30, 26, '', { fontFamily: 'Inter, sans-serif', fontSize: '22px', fontStyle: '700', color: BRAND.creamCss, backgroundColor: '#03070Caa', padding: { x: 14, y: 8 } })
      .setOrigin(1, 0)
      .setDepth(10_001);
    this.bigText = this.add
      .text(WORLD_W / 2, WORLD_H / 2 - 40, '', { fontFamily: 'Inter, sans-serif', fontSize: '150px', fontStyle: '800', color: BRAND.creamCss, stroke: '#03070C', strokeThickness: 14 })
      .setOrigin(0.5)
      .setDepth(10_003)
      .setAlpha(0);

    this.input.keyboard!.on('keydown-P', () => (this.phase === 'play' ? (this.phaseLeft = 0) : this.goHome()));
  }

  protected onTick(dt: number, now: number) {
    if (this.traveling) return;
    this.phaseLeft -= dt;
    for (const v of this.balloonViews.values()) v.update(dt);

    switch (this.phase) {
      case 'intro':
        this.timerText.setText('Get ready…');
        if (this.phaseLeft <= 0) this.setPhase('countdown', COUNTDOWN_S);
        break;

      case 'countdown': {
        const n = Math.ceil(this.phaseLeft);
        if (this.bigText.text !== String(n) && n > 0) this.flashBig(String(n), BRAND.creamCss);
        if (this.phaseLeft <= 0) {
          this.flashBig('POP!', BRAND.goldCss);
          this.round.start(now, this.roundPlayers());
          this.fire?.start(now);
          this.setPhase('play', BALLOON.roundSeconds);
        }
        break;
      }

      case 'play': {
        const pops = this.round.update(now, this.roundPlayers());
        for (const ev of pops) {
          const color = session.players.find((p) => p.id === ev.playerId)?.color ?? 0xffffff;
          this.balloonViews.get(ev.balloonId)?.pop(ev, color);
          this.views.get(ev.playerId)?.jump('big'); // celebrate the pop
          this.balloonViews.delete(ev.balloonId);
        }
        for (const b of this.round.balloons) {
          if (!this.balloonViews.has(b.id)) this.balloonViews.set(b.id, new BalloonView(this, b));
        }
        const fireChanged = this.fire ? this.tickFire(dt, now) : false;
        if (pops.length || fireChanged) this.board.update(this.rows());

        const left = Math.max(0, Math.ceil(this.phaseLeft));
        this.timerText.setText(`0:${String(left).padStart(2, '0')}`).setColor(left <= 10 ? '#ff6b6b' : BRAND.creamCss);
        if (left <= 5 && left > 0 && this.bigText.text !== String(left)) this.flashBig(String(left), '#ff6b6b', 0.5);
        if (this.phaseLeft <= 0) this.endRound();
        break;
      }

      case 'results':
        this.timerText.setText(`Back to the hub in ${Math.max(0, Math.ceil(this.phaseLeft))}s`).setColor(BRAND.creamCss);
        if (this.phaseLeft <= 0) this.goHome();
        break;
    }
  }

  /** Fire runes: advance, react to hits / coins, keep the views in sync. Returns true if scores changed. */
  private tickFire(dt: number, now: number): boolean {
    const fire = this.fire!;
    const events = fire.update(dt, now, this.roundPlayers(), this.round.balloons, (id) => this.round.scoreOf(id), (id, d) => this.round.addPoints(id, d));
    let changed = false;
    for (const ev of events) changed = this.onFireEvent(ev, now) || changed;

    const timeS = now / 1000;
    for (const v of this.runeViews.values()) v.update(timeS);
    for (const v of this.coinViews.values()) v.update(dt, now);
    for (const p of session.players) {
      const stunned = (p.stunnedUntil ?? 0) > now;
      let sv = this.stunViews.get(p.id);
      if (stunned && !sv) this.stunViews.set(p.id, (sv = new StunView(this)));
      if (!stunned && sv) {
        sv.destroy();
        this.stunViews.delete(p.id);
        sv = undefined;
      }
      sv?.update(p.motion.pos.x, p.motion.pos.y, timeS);
    }
    return changed;
  }

  private onFireEvent(ev: FireEvent, now: number): boolean {
    switch (ev.kind) {
      case 'spawn':
        this.runeViews.set(ev.rune.id, new RuneView(this, ev.rune));
        return false;
      case 'move':
        this.runeViews.get(ev.rune.id)?.moved();
        return false;
      case 'remove':
        this.runeViews.get(ev.runeId)?.destroy();
        this.runeViews.delete(ev.runeId);
        return false;
      case 'ignite':
        this.cameras.main.shake(90, 0.0025);
        return false;
      case 'hit': {
        const p = session.players.find((pl) => pl.id === ev.playerId);
        if (p) p.stunnedUntil = ev.stunUntilMs;
        this.views.get(ev.playerId)?.hurt(ev.safeUntilMs);
        floatText(this, ev.at.x, ev.at.y - 150, ev.lost ? `-${ev.lost}` : 'OUCH', '#ff5a3c', 40);
        for (const c of ev.coins) this.coinViews.set(c.id, new CoinView(this, c));
        this.cameras.main.shake(140, 0.005);
        return ev.lost > 0;
      }
      case 'coin': {
        this.coinViews.get(ev.coin.id)?.destroy();
        this.coinViews.delete(ev.coin.id);
        floatText(this, ev.coin.x, ev.coin.y - 40, '+1', '#ffd23f', 28);
        return true;
      }
      case 'coinExpired':
        this.coinViews.get(ev.coinId)?.destroy();
        this.coinViews.delete(ev.coinId);
        return false;
    }
  }

  private endRound() {
    // hazards off: runes fade, leftover coins vanish, nobody stays stunned
    for (const v of this.runeViews.values()) v.destroy();
    for (const v of this.coinViews.values()) v.destroy();
    for (const v of this.stunViews.values()) v.destroy();
    this.runeViews.clear();
    this.coinViews.clear();
    this.stunViews.clear();
    this.fire = null;
    for (const p of session.players) p.stunnedUntil = 0;

    // let the remaining balloons float away
    for (const v of this.balloonViews.values()) {
      this.tweens.add({ targets: v.root, y: v.root.y - 700, alpha: 0, duration: 1400, ease: 'Sine.In', onComplete: () => v.destroy() });
    }
    this.balloonViews.clear();

    const rows = this.rows();
    scoreboard.recordRound(
      {
        game: 'balloons',
        worldId: this.world.id,
        endedAt: Date.now(),
        scores: rows.map((r) => ({ playerId: r.id, name: r.name, points: r.points })),
        pops: [...this.round.pops],
      },
      session.players,
    );
    this.board.destroy();
    this.bigText.setAlpha(0);
    showResults(this, rows, scoreboard.ranking());
    this.setPhase('results', RESULTS_S);
  }

  /** This round's ranking, with names and colours. */
  private rows(): BoardRow[] {
    const byId = new Map(session.players.map((p) => [p.id, p]));
    const ranked = this.round.started ? this.round.ranking() : session.players.map((p) => ({ id: p.id, points: 0 }));
    return ranked.map((r) => {
      const p = byId.get(r.id);
      const name = p?.name ?? this.round.pops.find((e) => e.playerId === r.id)?.playerName ?? '?';
      return { id: r.id, name, color: p?.color ?? 0x888888, points: r.points };
    });
  }

  private roundPlayers() {
    return session.players.map((p) => ({ id: p.id, name: p.name, pos: p.motion.pos }));
  }

  private setPhase(p: Phase, seconds: number) {
    this.phase = p;
    this.phaseLeft = seconds;
  }

  /** Big centre text that punches in and fades. */
  private flashBig(text: string, color: string, alpha = 1) {
    this.tweens.killTweensOf(this.bigText);
    this.bigText.setText(text).setColor(color).setAlpha(alpha).setScale(1.6);
    this.tweens.add({ targets: this.bigText, scale: 1, duration: 300, ease: 'Back.Out' });
    this.tweens.add({ targets: this.bigText, alpha: 0, duration: 400, delay: 550 });
  }

  protected hudStatus() {
    return `world: ${this.world.name}   ·   balloons popped: ${this.round?.pops.length ?? 0}`;
  }

  private goHome() {
    this.travelTo('hub', {}, { x: WORLD_W / 2, y: WORLD_H / 2 }, BRAND.bg);
  }

  /** "Welcome to FANTASY" card that slides in, then fades away. */
  private showBanner() {
    const c = this.add.container(WORLD_W / 2, 150).setDepth(10_002).setAlpha(0);
    const bg = this.add.rectangle(0, 0, 760, 150, 0x03070c, 0.72).setStrokeStyle(2, BRAND.gold, 0.8);
    const small = this.add.text(0, -44, 'WELCOME TO', { fontFamily: 'Inter, sans-serif', fontSize: '18px', fontStyle: '600', color: BRAND.goldCss }).setOrigin(0.5);
    const name = this.add
      .text(0, 2, this.world.name.toUpperCase(), { fontFamily: 'Cormorant, serif', fontSize: '64px', fontStyle: '700', color: BRAND.creamCss })
      .setOrigin(0.5);
    const hint = this.fire ? 'Pop balloons. Dodge the fire runes!' : 'Walk into the balloons to pop them!';
    const tag = this.add.text(0, 48, hint, { fontFamily: 'Inter, sans-serif', fontSize: '20px', fontStyle: '600', color: BRAND.goldCss }).setOrigin(0.5);
    c.add([bg, small, name, tag]);
    c.y = 120;
    this.tweens.add({ targets: c, alpha: 1, y: 150, duration: 700, delay: 200, ease: 'Back.Out' });
    this.tweens.add({ targets: c, alpha: 0, y: 130, duration: 600, delay: 4200, ease: 'Sine.In' });
  }
}
