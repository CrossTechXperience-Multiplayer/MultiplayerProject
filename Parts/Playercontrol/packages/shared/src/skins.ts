/**
 * The characters players can pick on the phone. Shared by phone (picker), server (validation)
 * and display (drawing). The images live in packages/display/public/sprites/<id>.png
 * (+ <id>_head/body/legL/legR.png and <id>.rig.json when rig is true), made with
 *   python Parts/PlayerMovement/tools/cutout.py <image.png> <id> [neckY crotchY]
 * Add a character: put its files in sprites/ and add a line here.
 */
export type SkinInfo = {
  id: string;
  /** Shown under the card on the phone. */
  name: string;
  /** true = cut into head / body / legs, so the legs really walk. */
  rig: boolean;
};

/** The 10 default skins: the original hero in 10 suit colours (suit + mask recoloured). New characters go after them. */
export const SKINS: SkinInfo[] = [
  { id: 'heroes', name: 'Blue Hero', rig: true },
  { id: 'hero-red', name: 'Red Hero', rig: true },
  { id: 'hero-orange', name: 'Orange Hero', rig: true },
  { id: 'hero-gold', name: 'Gold Hero', rig: true },
  { id: 'hero-lime', name: 'Lime Hero', rig: true },
  { id: 'hero-green', name: 'Green Hero', rig: true },
  { id: 'hero-teal', name: 'Teal Hero', rig: true },
  { id: 'hero-navy', name: 'Navy Hero', rig: true },
  { id: 'hero-purple', name: 'Purple Hero', rig: true },
  { id: 'hero-pink', name: 'Pink Hero', rig: true },
];

export const isSkin = (id: unknown): id is string => typeof id === 'string' && SKINS.some((s) => s.id === id);

/**
 * A random skin nobody in `used` wears yet (so new players look different); any random one once all are taken.
 * rnd() in [0, 1).
 */
export function freeSkin(used: ReadonlySet<string>, rnd: () => number = Math.random): string {
  const free = SKINS.filter((s) => !used.has(s.id));
  const from = free.length ? free : SKINS;
  return from[Math.floor(rnd() * from.length)]!.id;
}

/** Stable pick for a player id (fallback only; joins use freeSkin). */
export function skinFor(playerId: string): string {
  let h = 0;
  for (const c of playerId) h = (h * 31 + c.charCodeAt(0)) | 0;
  return SKINS[Math.abs(h) % SKINS.length]!.id;
}
