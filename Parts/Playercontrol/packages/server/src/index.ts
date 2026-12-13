import express from 'express';
import { request as proxyRequest, createServer as createHttp } from 'node:http';
import { createServer as createHttps } from 'node:https';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Server } from 'socket.io';
import type { ClientToServer, ServerToClient } from '@playercontrol/shared';
import { env } from './env.ts';
import { Game } from './game.ts';
import { Highscores } from './highscores.ts';
import { createLeaderboard } from './leaderboard.ts';
import { loadOrCreateCert } from './tls.ts';

const here = dirname(fileURLToPath(import.meta.url)); // packages/server/dist
const app = express();
app.get('/api/config', (_req, res) => { res.json(env.client); });
app.use('/display', express.static(resolve(here, '../../display/dist')));
if (process.env.INTEGRATED === '1') {
  // Keep the entry page, session cookie and controller on one HTTPS origin.
  app.use((req, res, next) => {
    if (!/^\/(portal\/|art\/[a-f0-9]+\.svg|style\.css|app\.js|api\/(me|result|leaderboard|guest|register|login|logout))$/.test(req.path)) return next();
    const path = req.path === '/portal/' ? '/' : req.originalUrl;
    const upstream = proxyRequest(env.leaderboard.url + path, {
      method: req.method,
      headers: { cookie: req.headers.cookie || '', 'content-type': req.headers['content-type'] || '', 'x-client-ip': req.socket.remoteAddress || '' },
    }, reply => {
      res.writeHead(reply.statusCode || 502, reply.headers);
      reply.pipe(res);
    });
    upstream.on('error', () => { if (!res.headersSent) res.status(502).json({ error: 'Player service unavailable' }); else res.end(); });
    req.pipe(upstream);
  });
}
app.use(express.static(resolve(here, '../../controller/dist')));

const server = env.https === 'off' ? createHttp(app) : createHttps(await loadOrCreateCert(env.certDir), app);
const io = new Server<ClientToServer, ServerToClient>(server);
const leaderboard = createLeaderboard(env.leaderboard);
const highscores = new Highscores(env.leaderboard);
const game = new Game({
  ...env.game,
  verifyPortal: leaderboard.verify,
  onRound: (result, portalIds) => {
    if (!leaderboard.enabled) highscores.recordRound(result);
    // fire-and-forget, never blocks the tick; re-read the board once the scores are in
    void leaderboard.submit(result, portalIds, (portalId, success) => {
      for (const player of game.players.values()) {
        if (player.portalId === portalId && player.socketId) io.to(player.socketId).emit('roundSaved', success);
      }
    }).then(() => highscores.refresh());
  },
});
console.log(`leaderboard ${leaderboard.enabled ? `on: ${env.leaderboard.url}` : 'off (LEADERBOARD_URL/LEADERBOARD_SECRET empty)'}`);

io.on('connection', (socket) => {
  socket.on('join', (msg) => {
    if (process.env.INTEGRATED === '1' && !leaderboard.verify(msg?.portal, Date.now())) {
      socket.emit('joinError', { reason: 'Session expired. Scan the lobby QR again.' });
      return;
    }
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
