import { io, type Socket } from 'socket.io-client';
import type { ClientConfig, ClientToServer, ServerToClient } from '@playercontrol/shared';
import { onEachFrame, startCamera, type Camera } from './camera.ts';
import { GyroIntegrator, requestMotionPermission } from './motion.ts';
import { drawOverlay } from './overlay.ts';
import { AimTracker, type TrackResult } from './tracker.ts';
import './style.css';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const video = $<HTMLVideoElement>('video'), overlay = $<HTMLCanvasElement>('overlay');
const ID_KEY = 'playercontrol.playerId', NAME_KEY = 'playercontrol.name';

const cfg: ClientConfig = await fetch('/api/config').then((r) => r.json());
$<HTMLInputElement>('name').value = localStorage.getItem(NAME_KEY) ?? '';

$<HTMLFormElement>('join').addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = $<HTMLInputElement>('name').value.trim();
  localStorage.setItem(NAME_KEY, name);
  const motion = requestMotionPermission(); // must start inside the user gesture (iOS)
  let camera: Camera;
  try {
    camera = await startCamera(video, cfg.camera);
  } catch (err) {
    $('error').textContent = `Camera failed: ${(err as Error).message}. Is the page on HTTPS?`;
    return;
  }
  const gyro = new GyroIntegrator();
  if (await motion) gyro.start();
  $('join').hidden = true;
  $('play').hidden = false;
  void navigator.wakeLock?.request('screen').catch(() => {});
  run(name, camera, gyro);
});

const CROSSHAIR = { none: '#f33', all: '#3f3', some: '#fd3', gyro: '#39f' };

function run(name: string, camera: Camera, gyro: GyroIntegrator): void {
  const socket: Socket<ServerToClient, ClientToServer> = io();
  const tracker = new AimTracker(cfg.processWidth, cfg.filter, cfg.gyro.maxMs);
  const stats = { frames: 0, sent: 0, fps: 0, sendRate: 0, detectMs: 0, rtt: NaN };
  let last: TrackResult | null = null;
  let lastSent = 0;

  // Join (and re-join after reconnect, reclaiming the same player within the grace period).
  socket.on('connect', () => {
    $('conn').textContent = 'connected';
    socket.emit('join', { name, rejoinId: sessionStorage.getItem(ID_KEY) ?? undefined });
  });
  socket.on('disconnect', () => { $('conn').textContent = 'reconnecting…'; });
  socket.on('joined', (j) => {
    sessionStorage.setItem(ID_KEY, j.id);
    $('chip').style.background = j.color;
    $('who').textContent = j.name;
  });
  socket.on('joinError', (e) => { $('conn').textContent = e.reason; });

  onEachFrame(video, () => {
    const now = performance.now();
    last = tracker.process(video, now, gyro.take());
    stats.frames++;
    if (last) stats.detectMs = stats.detectMs * 0.9 + last.detectMs * 0.1;
    const aim = last?.aim;
    $('crosshair').style.color = $('crosshair').style.borderColor =
      !aim ? CROSSHAIR.none : aim.source === 'gyro' ? CROSSHAIR.gyro : aim.conf === 1 ? CROSSHAIR.all : CROSSHAIR.some;
    if (aim && socket.connected && now - lastSent >= 1000 / cfg.aimHz) {
      socket.volatile.emit('aim', { x: aim.x, y: aim.y, conf: aim.conf, t: Date.now() });
      lastSent = now;
      stats.sent++;
    }
    if (!$('debug').hidden) drawOverlay(overlay, last);
  });

  setInterval(() => {
    stats.fps = stats.frames; stats.sendRate = stats.sent; stats.frames = stats.sent = 0;
    const t0 = performance.now();
    if (socket.connected) socket.emit('rtt', () => { stats.rtt = performance.now() - t0; });
    renderStats();
  }, 1000);

  function renderStats(): void {
    if ($('debug').hidden) return;
    const a = last?.aim;
    const m = tracker.fusion.model;
    $('stats').textContent = [
      camera.describe(),
      `gyro ${gyro.available ? 'on' : 'off'}  model ${m.ready ? 'ready' : 'learning'} (${m.samples})  src ${a?.source ?? '-'}`,
      `fps ${stats.fps}  detect ${stats.detectMs.toFixed(1)} ms  frame ${last?.width ?? '-'}x${last?.height ?? '-'}`,
      `markers [${last?.markers.map((m) => m.id).join(', ') ?? ''}]  conf ${a ? a.conf.toFixed(2) : '-'}`,
      `aim ${a ? `${a.x.toFixed(3)}, ${a.y.toFixed(3)}` : '-'}`,
      `sent ${stats.sendRate}/s  rtt ${Number.isNaN(stats.rtt) ? '-' : stats.rtt.toFixed(0)} ms`,
    ].join('\n');
  }

  // Debug panel: toggle + live filter tuning.
  const filter = { ...cfg.filter };
  for (const key of ['minCutoff', 'beta'] as const) {
    const input = $<HTMLInputElement>(key), out = input.nextElementSibling as HTMLElement;
    input.value = String(filter[key]); out.textContent = input.value;
    input.addEventListener('input', () => {
      filter[key] = Number(input.value); out.textContent = input.value;
      tracker.setFilter(filter);
    });
  }
  if (camera.exposureRange) {
    const input = $<HTMLInputElement>('exposure'), out = input.nextElementSibling as HTMLElement;
    Object.assign(input, { min: String(camera.exposureRange.min), max: String(camera.exposureRange.max), value: String(cfg.camera.exposureComp) });
    out.textContent = input.value;
    $('exposureRow').hidden = false;
    input.addEventListener('input', () => { out.textContent = input.value; void camera.setExposure(Number(input.value)); });
  }
  $('debugToggle').addEventListener('click', () => {
    $('debug').hidden = !$('debug').hidden;
    if ($('debug').hidden) drawOverlay(overlay, null);
    renderStats();
  });
}
