import type { FloorCircle } from '@playercontrol/shared';

/**
 * Per-world layout for the balloon round. Only worlds listed here have art, so only they are offered
 * in the lobby (`PLAYABLE`). Adding a world = an entry here + its images in packages/display/public/worlds/<id>/.
 *
 * props: round obstacles on the floor (world units, 1920x1080). (x, y) = footprint centre, r = footprint
 * radius on the floor: characters walk around it, balloons never spawn in it. The display draws the sprite
 * standing on that footprint. Keep props clear of the markers, the spawn point (960, 760) and each other.
 */
export type Prop = FloorCircle & { kind: 'bush' };
export type WorldLayout = { props: readonly Prop[]; /** hazards in this world's balloon round */ hazards?: readonly 'fire'[] };

const bush = (x: number, y: number, r = 70): Prop => ({ kind: 'bush', x, y, r });

export const LAYOUTS: Readonly<Record<string, WorldLayout>> = {
  // Stone plaza with cherry blossom bushes.
  dreams: {
    props: [bush(520, 330), bush(1400, 330), bush(960, 450), bush(330, 620), bush(1590, 620), bush(640, 930), bush(1280, 930)],
    hazards: ['fire'], // fire runes (meant for Fantasy; on here until the Fantasy world has art)
  },
};

/** Worlds that can be voted for (they have a layout and art). */
export const PLAYABLE: readonly string[] = Object.keys(LAYOUTS);
