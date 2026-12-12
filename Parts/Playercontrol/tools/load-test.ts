/**
 * Simulate N phones sending aim at AIM_HZ plus one display, and report state rate and lag.
 * Run on the server machine (state age uses the local clock).
 * Usage: npm run load-test -- [--url https://localhost:8443] [--phones 20] [--seconds 30] [--hz 30]
 */
import { io, type Socket } from 'socket.io-client';
import type { ClientToServer, ServerToClient } from '../packages/shared/src/index.ts';

const arg = (k: string, d: string) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1]! : d; };
const url = arg('url', 'https://localhost:8443');
const phones = Number(arg('phones', '20')), seconds = Number(arg('seconds', '30')), hz = Number(arg('hz', '30'));
const opts = { rejectUnauthorized: false, transports: ['websocket'] }; // self-signed cert is fine for a test
type S = Socket<ServerToClient, ClientToServer>;

const sockets: S[] = [];
for (let i = 0; i < phones; i++) {
  const s: S = io(url, opts);
  s.on('connect', () => s.emit('join', { name: `bot${i}` }));
  s.on('joinError', (e) => console.error(`bot${i}: ${e.reason}`));
  const timer = setInterval(() => {
    if (!s.connected) return;
    const a = Date.now() / 1000 + i; // each bot circles the map
    s.volatile.emit('aim', { x: 0.5 + 0.3 * Math.cos(a), y: 0.5 + 0.3 * Math.sin(a), conf: 1, t: Date.now() });
  }, 1000 / hz);
  s.on('disconnect', () => clearInterval(timer));
  sockets.push(s);
}

const display: S = io(url, opts);
const ages: number[] = [], gaps: number[] = [];
let lastRecv = 0, maxPlayers = 0;
display.on('connect', () => display.emit('joinDisplay'));
display.on('state', (m) => {
  const now = Date.now();
  ages.push(now - m.t);
  if (lastRecv) gaps.push(now - lastRecv);
  lastRecv = now;
  maxPlayers = Math.max(maxPlayers, m.players.length);
});

const pct = (a: number[], p: number) => [...a].sort((x, y) => x - y)[Math.floor((a.length - 1) * p)] ?? NaN;
setTimeout(() => {
  const half = ages.length >> 1; // compare first and second half to detect lag build-up
  const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length;
  console.log(JSON.stringify({
    phones, seconds, playersSeen: maxPlayers,
    stateRate: +(ages.length / seconds).toFixed(1),
    stateAgeMs: { p50: pct(ages, 0.5), p95: pct(ages, 0.95), max: Math.max(...ages) },
    gapMs: { p50: pct(gaps, 0.5), p95: pct(gaps, 0.95), max: Math.max(...gaps) },
    lagBuildUpMs: +(mean(ages.slice(half)) - mean(ages.slice(0, half))).toFixed(2),
  }, null, 2));
  for (const s of [...sockets, display]) s.close();
}, seconds * 1000);
