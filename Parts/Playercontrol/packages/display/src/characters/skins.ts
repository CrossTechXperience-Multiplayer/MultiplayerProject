import type Phaser from 'phaser';

/**
 * 2D character sprites in packages/display/public/sprites/ (from Parts/PlayerMovement). Make one with
 *   python Parts/PlayerMovement/tools/cutout.py <meshy-image.png> <id> [neckY crotchY]
 * then add it here. Give neckY + crotchY (rows in the input image) to also cut a
 * rig (head / body / two legs), and set rig: true: those characters really walk.
 * Players get a skin picked from their id (skinFor).
 */
export interface Skin {
  id: string;
  rig: boolean;
}

export const SKINS: Skin[] = [{ id: 'heroes', rig: true }];

/** Stable skin for a player id, so a player keeps the same look after a reconnect. */
export function skinFor(playerId: string): string | undefined {
  if (!SKINS.length) return undefined;
  let h = 0;
  for (const c of playerId) h = (h * 31 + c.charCodeAt(0)) | 0;
  return SKINS[Math.abs(h) % SKINS.length]!.id;
}

export const RIG_PARTS = ['legL', 'legR', 'body', 'head'] as const; // back to front
export type RigPart = (typeof RIG_PARTS)[number];
/** Pivot of each part, 0..1 of the (shared) part canvas. Body has none: it is the anchor. */
export type RigPivots = Record<Exclude<RigPart, 'body'>, [number, number]>;

export const skinKey = (id: string) => `skin-${id}`;
export const partKey = (id: string, part: RigPart) => `skin-${id}-${part}`;
export const rigKey = (id: string) => `rig-${id}`;

/** Call from a scene's preload(). Already loaded files are skipped. */
export function preloadSkins(scene: Phaser.Scene) {
  for (const s of SKINS) {
    if (!scene.textures.exists(skinKey(s.id))) scene.load.image(skinKey(s.id), `sprites/${s.id}.png`);
    if (!s.rig) continue;
    for (const part of RIG_PARTS) {
      if (!scene.textures.exists(partKey(s.id, part))) scene.load.image(partKey(s.id, part), `sprites/${s.id}_${part}.png`);
    }
    if (!scene.cache.json.exists(rigKey(s.id))) scene.load.json(rigKey(s.id), `sprites/${s.id}.rig.json`);
  }
}

/** The rig of a skin, if all its parts loaded. */
export function getRig(scene: Phaser.Scene, id: string): RigPivots | undefined {
  if (!scene.cache.json.exists(rigKey(id))) return undefined;
  if (!RIG_PARTS.every((p) => scene.textures.exists(partKey(id, p)))) return undefined;
  return scene.cache.json.get(rigKey(id)) as RigPivots;
}
