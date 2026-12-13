import express from 'express';
import { createServer as createHttp } from 'node:http';
import { createServer as createHttps } from 'node:https';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Server } from 'socket.io';
import { freeSkin, type ClientToServer, type ServerToClient } from '@playercontrol/shared';
import { env } from './env.ts';
import { Game } from './game.ts';
import { Highscores } from './highscores.ts';
import { createLeaderboard } from './leaderboard.ts';
import { SlowPings } from './ping.ts';
import { loadOrCreateCert } from './tls.ts';

const here = dirname(fileURLToPath(import.meta.url)); // packages/server/dist
const app = express();
app.get('/api/config', (_req, res) => { res.json(env.client); });
// A skin nobody is wearing, so the phone's wheel starts on a free colour.
app.get('/api/free-skin', (_req, res) => { res.json({ skin: freeSkin(game.usedSkins()) }); });
app.use('/display', express.static(resolve(here, '../../display/dist')));
app.use(express.static(resolve(here, '../../controller/dist')));

const server = env.https === 'off' ? createHttp(app) : createHttps(await loadOrCreateCert(env.certDir), app);
// WebSocket only: no slow HTTP long-polling start, and no getting stuck on it on weak Wi-Fi.
const io = new Server<ClientToServer, ServerToClient>(server, { transports: ['websocket'] });
const slowPings = new SlowPings(env.pingWarnMs);
const leaderboard = createLeaderboard(env.leaderboard);
const highscores = new Highscores(env.leaderboard);
const game = new Game({
  ...env.game,
  verifyPortal: leaderboard.verify,
  onRound: (result, portalIds) => {
    highscores.recordRound(result);
    // fire-and-forget, never blocks the tick; re-read the board once the scores are in
    void leaderboard.submit(result, portalIds).then(() => highscores.refresh());
  },
});
console.log(`leaderboard ${leaderboard.enabled ? `on: ${env.leaderboard.url}` : 'off (LEADERBOARD_URL/LEADERBOARD_SECRET empty)'}`);

io.on('connection', (socket) => {
  socket.on('join', (msg) => {
    const res = game.join(socket.id, msg ?? {}, Date.now());
    if ('reason' in res) socket.emit('joinError', res);
    else {
      socket.emit('joined', res);
      const status = game.statusFor(socket.id);
      if (status) socket.emit('status', status);
      console.log(`join ${res.name} (${res.id})`);
    }
  });
  socket.on('aim', (msg) => { game.aim(socket.id, msg, Date.now()); });
  socket.on('joinDisplay', () => { void socket.join('display'); socket.emit('highscores', highscores.message(game.identities())); });
  socket.on('rtt', (lastMs, ack) => {
    if (typeof ack === 'function') ack();
    const p = game.playerOf(socket.id);
    const line = p && slowPings.report(p.id, p.name, lastMs, Date.now());
    if (line) console.log(line);
  });
  socket.on('disconnect', () => { game.disconnect(socket.id, Date.now()); });
});

// Fixed-rate tick: move players, broadcast state. volatile = drop instead of queueing, so lag cannot build up.
let last = performance.now();
setInterval(() => {
  const now = performance.now();
  game.step((now - last) / 1000, Date.now());
  last = now;
  io.to('display').volatile.emit('state', game.snapshot(Date.now()));
  for (const pop of game.takePops()) io.to('display').emit('pop', pop); // reliable: the effect must not be lost
  for (const fx of game.takeFx()) io.to('display').emit('fx', fx); // before the feels: a hit queues a stun buzz
  for (const f of game.takeFeels()) io.to(f.socketId).emit('feel', { kind: f.kind });
  for (const id of game.takeLeft()) { // left via the leave field: say goodbye, then drop the socket (no auto-reconnect)
    const s = io.sockets.sockets.get(id);
    s?.emit('left');
    s?.disconnect(true);
    console.log(`left ${id}`);
  }
}, 1000 / env.tickHz);

// Lobby highscore board: re-read the portal now and then, push to the display only when it changed.
void highscores.refresh();
setInterval(() => { void highscores.refresh(); }, env.leaderboard.refreshMs);
let lastBoard = '';
setInterval(() => {
  const msg = highscores.message(game.identities());
  const json = JSON.stringify(msg);
  if (json !== lastBoard) { lastBoard = json; io.to('display').emit('highscores', msg); }
}, 1000);

// Phone summaries (phase, timer, own points), twice a second.
setInterval(() => {
  for (const id of game.playerSockets()) {
    const status = game.statusFor(id);
    if (status) io.to(id).emit('status', status);
  }
}, 500);

server.listen(env.port, () => {
  const proto = env.https === 'off' ? 'http' : 'https';
  console.log(`Playercontrol on ${proto}://0.0.0.0:${env.port}  phone: /  display: /display/`);
});
