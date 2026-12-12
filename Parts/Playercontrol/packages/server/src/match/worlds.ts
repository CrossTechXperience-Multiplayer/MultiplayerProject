import type { WorldInfo } from '@playercontrol/shared';

/** Lumora's worlds (from Parts/PlayerMovement `game/worlds.ts`). Original names only: no franchise characters. */
export const WORLDS: readonly WorldInfo[] = [
  { id: 'anime', name: 'Anime', tagline: 'Just one more episode.', color: '#ff5a7a' },
  { id: 'dark', name: 'Dark', tagline: 'Best enjoyed after midnight.', color: '#8b5cff' },
  { id: 'adventure', name: 'Adventure', tagline: 'Leave the map at home.', color: '#3ddc84' },
  { id: 'dreams', name: 'Dreams', tagline: 'Soft landings guaranteed.', color: '#ffa8e0' },
  { id: 'heroes', name: 'Heroes', tagline: 'Capes sold separately.', color: '#e63946' },
  { id: 'fantasy', name: 'Fantasy', tagline: 'Hoard responsibly.', color: '#d8a84e' },
  { id: 'cartoons', name: 'Cartoons', tagline: 'Saturday morning, any day.', color: '#ffd23f' },
  { id: 'reel', name: 'Reel World', tagline: 'Lights, camera, collect.', color: '#f28c28' },
  { id: 'galactic', name: 'Galactic', tagline: 'Hyperspace not included.', color: '#4cc9f0' },
  { id: 'gaming', name: 'Gaming', tagline: 'Save point reached.', color: '#8ae234' },
];
