import { VIEW, type Vec } from '@playercontrol/shared';

/** Distance on the floor: undo the 3/4 squash so a circle on the floor is a circle (world units). */
export const floorDist = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, (a.y - b.y) / VIEW.squash);

/** Random pick; rnd() in [0, 1). */
export const pick = <T>(arr: readonly T[], rnd: () => number): T => arr[Math.floor(rnd() * arr.length)]!;

/** Fisher-Yates shuffle (copy). */
export function shuffled<T>(arr: readonly T[], rnd: () => number): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}
