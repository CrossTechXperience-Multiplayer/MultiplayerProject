import { describe, expect, it } from 'vitest';
import { OneEuroFilter } from './oneEuro.ts';

const std = (a: number[]) => { const m = a.reduce((s, v) => s + v, 0) / a.length; return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / a.length); };

describe('OneEuroFilter', () => {
  it('passes a constant through', () => {
    const f = new OneEuroFilter({ minCutoff: 1, beta: 5, dCutoff: 1 });
    for (let i = 0; i < 30; i++) expect(f.filter(0.5, i / 30)).toBeCloseTo(0.5, 9);
  });

  it('reduces jitter on a still target', () => {
    const f = new OneEuroFilter({ minCutoff: 1, beta: 5, dCutoff: 1 });
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 0.01;
    const raw: number[] = [], out: number[] = [];
    for (let i = 0; i < 300; i++) { const v = 0.5 + rnd(); raw.push(v); out.push(f.filter(v, i / 30)); }
    expect(std(out.slice(30))).toBeLessThan(std(raw.slice(30)) / 2);
  });

  it('higher beta lags less on fast motion', () => {
    const lag = (beta: number) => {
      const f = new OneEuroFilter({ minCutoff: 1, beta, dCutoff: 1 });
      let v = 0, out = 0;
      for (let i = 0; i < 30; i++) { v = i / 30; out = f.filter(v, i / 30); }
      return v - out;
    };
    expect(lag(10)).toBeLessThan(lag(0));
  });

  it('reset restarts from the next value', () => {
    const f = new OneEuroFilter({ minCutoff: 1, beta: 0, dCutoff: 1 });
    f.filter(0, 0); f.filter(0, 0.1); f.reset();
    expect(f.filter(1, 0.2)).toBe(1);
  });
});
