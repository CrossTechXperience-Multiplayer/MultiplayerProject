import { describe, expect, it, vi } from 'vitest';
import { MARKER_KEEPOUT, WALK_BOUNDS } from '@playercontrol/shared';

vi.mock('phaser', () => ({ default: {} }));
const { BOARD, rowAt } = await import('./highscoreView.ts');

describe('highscore board', () => {
  const bottom = BOARD.y + BOARD.head + BOARD.row * BOARD.rows;
  it('every row can be stood on: inside the walk area, clear of the markers', () => {
    expect(BOARD.x).toBeGreaterThan(WALK_BOUNDS.minX);
    expect(BOARD.x + BOARD.w).toBeLessThan(WALK_BOUNDS.maxX);
    expect(BOARD.y + BOARD.head).toBeGreaterThan(WALK_BOUNDS.minY);
    expect(bottom).toBeLessThan(WALK_BOUNDS.maxY);
    for (const k of MARKER_KEEPOUT) {
      const overlap = BOARD.x < k.maxX && BOARD.x + BOARD.w > k.minX && BOARD.y < k.maxY && bottom > k.minY;
      expect(overlap).toBe(false);
    }
  });
  it('finds the row under the feet', () => {
    const y0 = BOARD.y + BOARD.head;
    expect(rowAt(BOARD.x + 10, y0 + 1)).toBe(0);
    expect(rowAt(BOARD.x + 10, y0 + BOARD.row * 9.5)).toBe(9);
    expect(rowAt(BOARD.x + 10, BOARD.y + 5)).toBe(-1); // header
    expect(rowAt(BOARD.x - 5, y0 + 1)).toBe(-1);
    expect(rowAt(BOARD.x + 10, bottom + 1)).toBe(-1);
  });
});
