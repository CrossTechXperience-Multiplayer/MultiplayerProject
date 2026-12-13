import Phaser from 'phaser';
import QRCode from 'qrcode';
import { io, type Socket } from 'socket.io-client';
import { WORLD_H, WORLD_W, type ClientConfig, type ClientToServer, type FxMsg, type HighscoresMsg, type MatchState, type PlayerState, type PopMsg, type ServerToClient } from '@playercontrol/shared';
import { Interpolator } from './interp.ts';
import { drawGrid, drawMarkers, drawTargets, mapRect, targetError } from './render.ts';
import { StageScene } from './stage.ts';
import './style.css';

const canvas = document.getElementById('map') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;
const info = document.getElementById('info')!;
const qr = document.getElementById('qr')!;

const cfg: ClientConfig = await fetch('/api/config').then((r) => r.json());
const joinUrl = cfg.publicUrl || `${location.origin}/`;
const QR_SCALE = 8; // image px per QR square
const qrImg = qr.querySelector('img') as HTMLImageElement;
qrImg.src = await QRCode.toDataURL(joinUrl, { margin: 2, scale: QR_SCALE });
/** About 18% of the screen high, but a whole number of device pixels per square, so every square is the same size. */
function sizeQr(): void {
  const squares = qrImg.naturalWidth / QR_SCALE, dpr = devicePixelRatio || 1;
  if (!squares) return;
  const perSquare = Math.max(1, Math.floor((innerHeight * 0.18 * dpr) / squares));
  qrImg.style.height = qrImg.style.width = `${(perSquare * squares) / dpr}px`;
}
qrImg.decode().then(sizeQr, () => {});
addEventListener('resize', sizeQr);
document.getElementById('url')!.textContent = joinUrl;

const interp = new Interpolator(cfg.interpDelayMs);
const socket: Socket<ServerToClient, ClientToServer> = io({ transports: ['websocket'] }); // server is WebSocket-only
let states = 0, stateRate = 0;
socket.on('connect', () => socket.emit('joinDisplay'));
let match: MatchState | null = null; // newest, not interpolated (timers and lists only)
const pops: PopMsg[] = [];
socket.on('state', (msg) => { interp.push(msg, Date.now()); match = msg.match; states++; });
socket.on('pop', (msg) => pops.push(msg));
let highscores: HighscoresMsg | null = null; // newest board, handed to the stage once
socket.on('highscores', (msg) => { highscores = msg; });
const fxs: FxMsg[] = [];
socket.on('fx', (msg) => fxs.push(msg));
setInterval(() => { stateRate = states; states = 0; }, 1000);

/** Interpolated server state, sampled once per animation frame and shared by the stage and the overlay. */
let players: PlayerState[] = [];

// Characters: Phaser canvas letterboxed to the map aspect (same rectangle as mapRect).
new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  backgroundColor: '#03070c',
  width: WORLD_W,
  height: WORLD_H,
  banner: false,
  scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
  scene: [new StageScene({ players: () => players, match: () => match, takePops: () => pops.splice(0), takeHighscores: () => { const h = highscores; highscores = null; return h; }, takeFx: () => fxs.splice(0) })],
});

/** Overlay canvas: markers (always on top, crisp at device resolution), grid, targets. Keys: f fullscreen, q QR, g grid, t accuracy targets, d debug info. */
const show = { qr: true, grid: false, targets: false, debug: false };
addEventListener('keydown', (e) => {
  if (e.key === 'f') void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen());
  if (e.key === 'q') show.qr = !show.qr;
  if (e.key === 'g') show.grid = !show.grid;
  if (e.key === 't') show.targets = !show.targets;
  if (e.key === 'd') show.debug = !show.debug;
});

function frame(): void {
  const dpr = devicePixelRatio || 1;
  const W = Math.round(innerWidth * dpr), H = Math.round(innerHeight * dpr);
  if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
  const r = mapRect(W, H);
  ctx.clearRect(0, 0, W, H);
  if (show.grid) drawGrid(ctx, r);
  if (show.targets) drawTargets(ctx, r);
  players = interp.sample(Date.now());
  drawMarkers(ctx, r); // on top, so characters never cover a marker

  qr.hidden = !show.qr || (match !== null && match.phase !== 'lobby'); // QR only in the lobby
  const lines = [`${players.length} player${players.length === 1 ? '' : 's'}`];
  if (show.targets) lines.push(...players.map((p) => `${p.name}: error ${(targetError(p) * 100).toFixed(1)}% of height`));
  if (show.debug) lines.push(`state ${stateRate}/s  interp ${cfg.interpDelayMs} ms  ${socket.connected ? 'connected' : 'offline'}`, 'keys: f q g t d');
  info.textContent = lines.join('\n');
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
