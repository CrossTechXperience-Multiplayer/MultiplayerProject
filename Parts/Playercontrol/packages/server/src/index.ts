import express from 'express';
import { createServer as createHttp } from 'node:http';
import { createServer as createHttps } from 'node:https';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Server } from 'socket.io';
import type { ClientToServer, ServerToClient } from '@playercontrol/shared';
import { env } from './env.ts';
import { Game } from './game.ts';
import { createLeaderboard } from './leaderboard.ts';
import { loadOrCreateCert } from './tls.ts';

const here = dirname(fileURLToPath(import.meta.url)); // packages/server/dist
const app = express();
app.get('/api/config', (_req, res) => { res.json(env.client); });
app.use('/display', express.static(resolve(here, '../../display/dist')));
app.use(express.static(resolve(here, '../../controller/dist')));

const server = env.https === 'off' ? createHttp(app) : createHttps(await loadOrCreateCert(env.certDir), app);
const io = new Server<ClientToServer, ServerToClient>(server);
const leaderboard = createLeaderboard(env.leaderboard);
const game = new Game({
  ...env.game,
  verifyPortal: leaderboard.verify,
  onRound: (result, portalIds) => { void leaderboard.submit(result, portalIds); }, // fire-and-forget, never blocks the tick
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
  socket.on('joinDisplay', () => { void socket.join('display'); });
  socket.on('rtt', (ack) => { if (typeof ack === 'function') ack(); });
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
}, 1000 / env.tickHz);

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
