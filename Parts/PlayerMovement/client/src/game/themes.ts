import type { PropKind } from '../render/props';

/**
 * One config per Lumora world. Adding a world = adding an entry here.
 * Everything is original art drawn in code: inspired by the genre, no franchise characters.
 */

export type Backdrop = 'castles' | 'mountains' | 'sunset' | 'spooky' | 'clouds' | 'skyline' | 'hills' | 'stage' | 'planets' | 'synthwave';
export type ParticleKind = 'motes' | 'petals' | 'fireflies' | 'bubbles' | 'embers' | 'confetti' | 'dust' | 'stars' | 'pixels';

export interface Theme {
  sky: [top: number, bottom: number];
  floor: [back: number, front: number];
  gridColor: number;
  gridAlpha: number;
  backdrop: Backdrop;
  /** Props scattered around the edges: [kind, colour, weight]. */
  props: [PropKind, number, number][];
  propCount: number;
  particles: { kind: ParticleKind; color: number };
  /** Big prop in the middle that everyone walks around. */
  centerpiece?: [PropKind, number, number /* scale */];
  /** Props placed in a ring around the centerpiece: [kind, colour, count]. */
  ring?: [PropKind, number, number];
}

export const THEMES: Record<string, Theme> = {
  fantasy: {
    sky: [0x0e1838, 0x5b3f6e],
    floor: [0x1d3326, 0x132219],
    gridColor: 0xd8a84e,
    gridAlpha: 0.05,
    backdrop: 'castles',
    props: [
      ['pine', 0x2f6b47, 4],
      ['tree', 0x3f8a4f, 3],
      ['rock', 0x7d7a8c, 2],
      ['crystal', 0x5ee0d0, 2],
      ['lantern', 0xffc861, 2],
      ['mushroom', 0xc8463c, 1],
    ],
    propCount: 16,
    particles: { kind: 'motes', color: 0xffd98a },
    centerpiece: ['crystal', 0xd8a84e, 1.9],
    ring: ['lantern', 0xffc861, 6],
  },
  anime: {
    sky: [0x2b1a4a, 0xff8a8a],
    floor: [0x3a2440, 0x24162b],
    gridColor: 0xffc0d0,
    gridAlpha: 0.06,
    backdrop: 'sunset',
    props: [
      ['blossom', 0xffa8c8, 5],
      ['lantern', 0xff6b5a, 2],
      ['rock', 0x8b7f95, 1],
    ],
    propCount: 13,
    particles: { kind: 'petals', color: 0xffb6cf },
  },
  dark: {
    sky: [0x05030c, 0x2a1240],
    floor: [0x1a1224, 0x0e0914],
    gridColor: 0x8b5cff,
    gridAlpha: 0.06,
    backdrop: 'spooky',
    props: [
      ['deadtree', 0x2a2233, 3],
      ['grave', 0x6f6a80, 3],
      ['lantern', 0x8b5cff, 2],
      ['mushroom', 0x6b3fd8, 1],
    ],
    propCount: 15,
    particles: { kind: 'fireflies', color: 0xa8ff7a },
  },
  adventure: {
    sky: [0x163c5a, 0x6fc2a8],
    floor: [0x24442b, 0x17301d],
    gridColor: 0xffffff,
    gridAlpha: 0.03,
    backdrop: 'mountains',
    props: [
      ['tree', 0x4caf50, 3],
      ['pine', 0x2e7d4f, 3],
      ['rock', 0x8d8a7a, 2],
      ['mushroom', 0xe0533d, 1],
      ['flower', 0xffffff, 1],
    ],
    propCount: 16,
    particles: { kind: 'fireflies', color: 0xe8ff9a },
  },
  dreams: {
    sky: [0x3a2b6b, 0xffb3e6],
    floor: [0x4a3a70, 0x30264f],
    gridColor: 0xffffff,
    gridAlpha: 0.06,
    backdrop: 'clouds',
    props: [
      ['cloud', 0xfff0fb, 4],
      ['crystal', 0xff9de0, 2],
      ['lantern', 0xffe08a, 1],
    ],
    propCount: 12,
    particles: { kind: 'bubbles', color: 0xffffff },
    centerpiece: ['crystal', 0xb9a3ff, 1.6],
  },
  heroes: {
    sky: [0x0a1020, 0x46202e],
    floor: [0x22252e, 0x15171d],
    gridColor: 0xe63946,
    gridAlpha: 0.05,
    backdrop: 'skyline',
    props: [
      ['lantern', 0xffd166, 2],
      ['crate', 0x8a6a4a, 3],
      ['pillar', 0x7a7f8c, 1],
    ],
    propCount: 12,
    particles: { kind: 'embers', color: 0xff7b54 },
  },
  cartoons: {
    sky: [0x2a6fd6, 0x9adfff],
    floor: [0x3a9a46, 0x2a7a35],
    gridColor: 0xffffff,
    gridAlpha: 0.05,
    backdrop: 'hills',
    props: [
      ['flower', 0xff5a7a, 2],
      ['flower', 0x8b5cff, 2],
      ['tree', 0x6fd34f, 3],
      ['mushroom', 0xff3b3b, 2],
    ],
    propCount: 15,
    particles: { kind: 'confetti', color: 0xffffff },
  },
  real: {
    sky: [0x08080e, 0x2a1a10],
    floor: [0x2a1e16, 0x1a120d],
    gridColor: 0xf28c28,
    gridAlpha: 0.05,
    backdrop: 'stage',
    props: [
      ['spotlight', 0xffe6a8, 3],
      ['crate', 0x5a4636, 2],
    ],
    propCount: 9,
    particles: { kind: 'dust', color: 0xffe6b0 },
  },
  galactic: {
    sky: [0x02030a, 0x16204a],
    floor: [0x161c2c, 0x0c101a],
    gridColor: 0x4cc9f0,
    gridAlpha: 0.08,
    backdrop: 'planets',
    props: [
      ['planetoid', 0xb084ff, 1],
      ['planetoid', 0xff9f43, 1],
      ['crystal', 0x4cc9f0, 4],
      ['pillar', 0x58607a, 2],
    ],
    propCount: 12,
    particles: { kind: 'stars', color: 0xffffff },
    centerpiece: ['crystal', 0x4cc9f0, 1.7],
  },
  gaming: {
    sky: [0x120a2a, 0x4a1a6a],
    floor: [0x140f2e, 0x0a0718],
    gridColor: 0xff4fd8,
    gridAlpha: 0.22,
    backdrop: 'synthwave',
    props: [
      ['arcade', 0x8ae234, 2],
      ['arcade', 0x4cc9f0, 2],
      ['arcade', 0xff4fd8, 1],
      ['crate', 0xc77d3a, 2],
      ['crystal', 0x8ae234, 1],
    ],
    propCount: 12,
    particles: { kind: 'pixels', color: 0x8ae234 },
  },
};
