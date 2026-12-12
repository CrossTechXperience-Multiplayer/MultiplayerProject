import Phaser from 'phaser';
import { WORLD_H, WORLD_W } from './render/Environment';
import { HubScene } from './scenes/HubScene';
import { WorldScene } from './scenes/WorldScene';
import { joinPhonePlayer, leavePlayer } from './input/PhoneSource';

// Wait for the brand fonts so Phaser text doesn't render in a fallback font.
await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 2000))]);
await Promise.all([document.fonts.load('700 34px Cormorant'), document.fonts.load('600 18px Inter')]).catch(() => {});

const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  backgroundColor: '#03070c',
  width: WORLD_W,
  height: WORLD_H,
  scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
  scene: [HubScene, WorldScene],
});

// dev only: lets you poke at the game from the browser console (window.game)
// and lets you fake a phone player:  const p = lumora.joinPhonePlayer('Test'); p.source.push(0.3, 0.7)
if (import.meta.env.DEV) Object.assign(window, { game, lumora: { joinPhonePlayer, leavePlayer } });
