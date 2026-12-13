import Phaser from 'phaser';
import { WORLD_H, WORLD_W, type MatchState, type PropState } from '@playercontrol/shared';

/**
 * Art for the worlds the server can play (see server `match/layouts.ts`). Images live in
 * packages/display/public/worlds/<id>/. floor: covers the map; make it 16:9 (e.g. 1536x864 or 1920x1080),
 * other shapes are cropped, centred.
 * props: sprite per prop kind, standing on the footprint the server sends.
 */
const ART: Record<string, { floor: string; props: Partial<Record<PropState['kind'], string>> }> = {
  dreams: { floor: 'worlds/dreams/floor.webp', props: { bush: 'worlds/dreams/bush.webp' } },
};
const floorKey = (id: string) => `world-${id}-floor`;
const propKey = (id: string, kind: string) => `world-${id}-${kind}`;

/** Call from the scene's preload(). */
export function preloadWorlds(scene: Phaser.Scene): void {
  for (const [id, art] of Object.entries(ART)) {
    scene.load.image(floorKey(id), art.floor);
    for (const [kind, file] of Object.entries(art.props)) scene.load.image(propKey(id, kind), file);
  }
}

/** Draws the floor and props of the world being played (nothing in the lobby). */
export class WorldView {
  private worldId: string | null = null;
  private objects: Phaser.GameObjects.GameObject[] = [];

  constructor(private scene: Phaser.Scene) {}

  update(m: MatchState): void {
    const id = m.phase !== 'lobby' && m.world && ART[m.world.id] ? m.world.id : null;
    if (id === this.worldId) return;
    this.clear();
    this.worldId = id;
    if (!id) return;

    const floor = this.scene.add.image(WORLD_W / 2, WORLD_H / 2, floorKey(id)).setDepth(-0.5);
    floor.setScale(Math.max(WORLD_W / floor.width, WORLD_H / floor.height)); // cover (16:9 images fit exactly)
    this.objects.push(floor);
    for (const p of m.props) this.objects.push(this.prop(id, p));
  }

  /** A prop sprite standing on its footprint: its bottom edge meets the front of the footprint, so
   *  characters behind it are hidden and characters in front of it overlap it. */
  private prop(id: string, p: PropState): Phaser.GameObjects.GameObject {
    const x = p.x * WORLD_W, y = p.y * WORLD_H, r = p.r * WORLD_H;
    const key = propKey(id, p.kind);
    if (!this.scene.textures.exists(key)) return this.scene.add.ellipse(x, y, r * 2, r * 1.2, 0xffffff, 0.3).setDepth(y);
    return this.scene.add.image(x, y - r * 0.45, key).setDisplaySize(r * 2.3, r * 2.1).setDepth(y);
  }

  private clear(): void {
    this.objects.forEach((o) => o.destroy());
    this.objects = [];
  }
}
