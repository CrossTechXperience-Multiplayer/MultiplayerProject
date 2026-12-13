/** Lumora's worlds (from shop.visitlumora.com). Original visuals only: no franchise characters. */
export interface WorldDef {
  id: string;
  name: string;
  tagline: string;
  color: number;
}

export const WORLDS: WorldDef[] = [
  { id: 'anime', name: 'Anime', tagline: 'Just one more episode.', color: 0xff5a7a },
  { id: 'dark', name: 'Dark', tagline: 'Best enjoyed after midnight.', color: 0x8b5cff },
  { id: 'adventure', name: 'Adventure', tagline: 'Leave the map at home.', color: 0x3ddc84 },
  { id: 'dreams', name: 'Dreams', tagline: 'Soft landings guaranteed.', color: 0xffa8e0 },
  { id: 'heroes', name: 'Heroes', tagline: 'Capes sold separately.', color: 0xe63946 },
  { id: 'fantasy', name: 'Fantasy', tagline: 'Hoard responsibly.', color: 0xd8a84e },
  { id: 'cartoons', name: 'Cartoons', tagline: 'Saturday morning, any day.', color: 0xffd23f },
  { id: 'real', name: 'Real World', tagline: 'Lights, camera, collect.', color: 0xf28c28 },
  { id: 'galactic', name: 'Galactic', tagline: 'Hyperspace not included.', color: 0x4cc9f0 },
  { id: 'gaming', name: 'Gaming', tagline: 'Save point reached.', color: 0x8ae234 },
];

/** Lumora brand colours. */
export const BRAND = {
  bg: 0x03070c,
  gold: 0xd8a84e,
  cream: 0xf2eee4,
  goldCss: '#D8A84E',
  creamCss: '#F2EEE4',
};

/** Distinct, bright player colours that read well on the dark background. */
export const PLAYER_COLORS = [
  0x4cc9f0, 0xff5a7a, 0x8ae234, 0xffd23f, 0xb084ff, 0xff9f43, 0x2ee6c5, 0xff7ad9, 0xe8e8e8, 0x5b8cff,
];
