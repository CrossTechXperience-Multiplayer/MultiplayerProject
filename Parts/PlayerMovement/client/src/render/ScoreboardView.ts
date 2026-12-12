import Phaser from 'phaser';
import { BRAND } from '../game/worlds';
import type { ScoreEntry } from '../game/scoreboard';

export interface BoardRow {
  id: string;
  name: string;
  color: number;
  points: number;
}

const css = (c: number) => '#' + c.toString(16).padStart(6, '0');
const UI_DEPTH = 10_005;
const ROW_H = 34;

/**
 * Live scoreboard for the current round (top-left). Rows slide to their new
 * place when the ranking changes, and a score pulses when it goes up.
 */
export class LiveBoard {
  private root: Phaser.GameObjects.Container;
  private bg: Phaser.GameObjects.Rectangle;
  private rows = new Map<string, { c: Phaser.GameObjects.Container; pts: Phaser.GameObjects.Text; last: number }>();

  constructor(
    private scene: Phaser.Scene,
    title: string,
    private maxRows = 8,
  ) {
    this.bg = scene.add.rectangle(0, 0, 320, 60, 0x03070c, 0.72).setOrigin(0, 0).setStrokeStyle(2, BRAND.gold, 0.7);
    const t = scene.add.text(18, 14, title, { fontFamily: 'Cormorant, serif', fontSize: '26px', fontStyle: '700', color: BRAND.goldCss });
    this.root = scene.add.container(24, 24, [this.bg, t]).setDepth(UI_DEPTH);
  }

  update(rows: BoardRow[]) {
    const shown = rows.slice(0, this.maxRows);
    const seen = new Set<string>();
    shown.forEach((r, i) => {
      seen.add(r.id);
      let row = this.rows.get(r.id);
      const y = 56 + i * ROW_H;
      if (!row) {
        const dot = this.scene.add.circle(26, 0, 8, r.color);
        const name = this.scene.add.text(44, 0, r.name, { fontFamily: 'Inter, sans-serif', fontSize: '18px', fontStyle: '600', color: BRAND.creamCss }).setOrigin(0, 0.5);
        const pts = this.scene.add.text(300, 0, '0', { fontFamily: 'Inter, sans-serif', fontSize: '20px', fontStyle: '800', color: BRAND.creamCss }).setOrigin(1, 0.5);
        const c = this.scene.add.container(0, y + 14, [dot, name, pts]);
        this.root.add(c);
        row = { c, pts, last: -1 };
        this.rows.set(r.id, row);
      }
      if (Math.abs(row.c.y - (y + 14)) > 0.5) this.scene.tweens.add({ targets: row.c, y: y + 14, duration: 250, ease: 'Sine.Out' });
      if (r.points !== row.last) {
        row.pts.setText(String(r.points)).setColor(i === 0 && r.points > 0 ? BRAND.goldCss : BRAND.creamCss);
        if (row.last >= 0) this.scene.tweens.add({ targets: row.pts, scale: { from: 1.6, to: 1 }, duration: 300, ease: 'Back.Out' });
        row.last = r.points;
      }
    });
    for (const [id, row] of this.rows) {
      if (!seen.has(id)) {
        row.c.destroy();
        this.rows.delete(id);
      }
    }
    this.bg.height = 62 + shown.length * ROW_H;
  }

  destroy() {
    this.root.destroy();
  }
}

/** End-of-round card: this round's ranking next to the overall scoreboard. */
export function showResults(scene: Phaser.Scene, round: BoardRow[], overall: ScoreEntry[]) {
  const W = 1180;
  const H = 640;
  const c = scene.add.container(scene.scale.width / 2, scene.scale.height / 2).setDepth(UI_DEPTH + 10).setAlpha(0).setScale(0.9);
  const dim = scene.add.rectangle(0, 0, scene.scale.width * 2, scene.scale.height * 2, 0x03070c, 0.55);
  const bg = scene.add.rectangle(0, 0, W, H, 0x03070c, 0.92).setStrokeStyle(3, BRAND.gold, 0.9);
  c.add([dim, bg]);

  const winner = round[0];
  const tied = winner && round.filter((r) => r.points === winner.points).length > 1;
  const headline =
    !winner || winner.points === 0
      ? 'No balloons popped!'
      : tied
        ? "It's a tie!"
        : `${winner.name} ${winner.name === 'You' ? 'win' : 'wins'} the round!`;
  c.add(scene.add.text(0, -H / 2 + 50, "TIME'S UP", { fontFamily: 'Inter, sans-serif', fontSize: '20px', fontStyle: '700', color: BRAND.goldCss }).setOrigin(0.5));
  c.add(
    scene.add
      .text(0, -H / 2 + 92, headline, { fontFamily: 'Cormorant, serif', fontSize: '52px', fontStyle: '700', color: winner && winner.points > 0 ? css(winner.color) : BRAND.creamCss })
      .setOrigin(0.5),
  );

  const column = (x: number, title: string, rows: { name: string; color: number; main: string; sub?: string }[]) => {
    c.add(scene.add.text(x, -H / 2 + 160, title, { fontFamily: 'Inter, sans-serif', fontSize: '18px', fontStyle: '700', color: BRAND.goldCss }).setOrigin(0.5));
    c.add(scene.add.rectangle(x, -H / 2 + 182, 460, 2, BRAND.gold, 0.5));
    rows.slice(0, 8).forEach((r, i) => {
      const y = -H / 2 + 214 + i * 48;
      const medal = ['#D8A84E', '#C9CED6', '#C47A3D'][i];
      c.add(scene.add.text(x - 220, y, `${i + 1}`, { fontFamily: 'Inter, sans-serif', fontSize: '22px', fontStyle: '800', color: medal ?? BRAND.creamCss }).setOrigin(0, 0.5));
      c.add(scene.add.circle(x - 180, y, 10, r.color));
      c.add(scene.add.text(x - 160, y, r.name, { fontFamily: 'Inter, sans-serif', fontSize: '22px', fontStyle: '600', color: BRAND.creamCss }).setOrigin(0, 0.5));
      c.add(scene.add.text(x + 225, y, r.main, { fontFamily: 'Inter, sans-serif', fontSize: '24px', fontStyle: '800', color: BRAND.creamCss }).setOrigin(1, 0.5));
      if (r.sub) c.add(scene.add.text(x + 225, y + 18, r.sub, { fontFamily: 'Inter, sans-serif', fontSize: '12px', color: '#9aa3ad' }).setOrigin(1, 0.5));
    });
  };

  column(-280, 'THIS ROUND', round.map((r) => ({ name: r.name, color: r.color, main: `${r.points}` })));
  column(
    280,
    'OVERALL',
    overall.map((e) => ({ name: e.name, color: e.color, main: `${e.total}`, sub: `${e.pops} pops · ${e.wins} wins` })),
  );

  scene.tweens.add({ targets: c, alpha: 1, scale: 1, duration: 450, ease: 'Back.Out' });
  return c;
}

/** Small "top poppers" board for the lobby (bottom-right, clear of the portals). Shows nothing until a round has been played. */
export function showHubBoard(scene: Phaser.Scene, overall: ScoreEntry[]) {
  if (!overall.length) return;
  const rows = overall.slice(0, 5);
  const h = 58 + rows.length * 30;
  const c = scene.add.container(scene.scale.width - 24 - 280, scene.scale.height - 24 - h).setDepth(UI_DEPTH);
  c.add(scene.add.rectangle(0, 0, 280, h, 0x03070c, 0.7).setOrigin(0, 0).setStrokeStyle(2, BRAND.gold, 0.6));
  c.add(scene.add.text(16, 12, 'TOP POPPERS', { fontFamily: 'Cormorant, serif', fontSize: '24px', fontStyle: '700', color: BRAND.goldCss }));
  rows.forEach((e, i) => {
    const y = 62 + i * 30;
    c.add(scene.add.circle(24, y, 7, e.color));
    c.add(scene.add.text(40, y, `${i + 1}. ${e.name}`, { fontFamily: 'Inter, sans-serif', fontSize: '17px', fontStyle: '600', color: BRAND.creamCss }).setOrigin(0, 0.5));
    c.add(scene.add.text(262, y, String(e.total), { fontFamily: 'Inter, sans-serif', fontSize: '18px', fontStyle: '800', color: i === 0 ? BRAND.goldCss : BRAND.creamCss }).setOrigin(1, 0.5));
  });
}
