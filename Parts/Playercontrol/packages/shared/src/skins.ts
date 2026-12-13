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

export const SKINS: SkinInfo[] = [
  { id: 'heroes', name: 'Blue', rig: true },
  // colour variants of the same original hero (suit + mask recoloured)
  { id: 'hero-green', name: 'Green', rig: true },
  { id: 'hero-purple', name: 'Purple', rig: true },
  { id: 'hero-teal', name: 'Teal', rig: true },
];

export const isSkin = (id: unknown): id is string => typeof id === 'string' && SKINS.some((s) => s.id === id);

/** Default when a player didn't pick: stable for a player id, so it stays the same after a reconnect. */
export function skinFor(playerId: string): string {
  let h = 0;
  for (const c of playerId) h = (h * 31 + c.charCodeAt(0)) | 0;
  return SKINS[Math.abs(h) % SKINS.length]!.id;
}
