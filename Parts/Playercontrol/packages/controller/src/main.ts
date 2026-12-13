import { io, type Socket } from 'socket.io-client';
import { AutoZoom, DEFAULT_AUTO_ZOOM, SKINS, isSkin, type ClientConfig, type ClientToServer, type ServerToClient, type StatusMsg } from '@playercontrol/shared';
import { onEachFrame, startCamera, type Camera } from './camera.ts';
import { GyroIntegrator, requestMotionPermission } from './motion.ts';
import { AIM_SEND, AimSender, PingStats } from './aimSend.ts';
import { LostTracking, buzz, setHaptics, statusBuzz } from './haptics.ts';
import { drawOverlay } from './overlay.ts';
import { showLandscapeHint, tryLockLandscape } from './orientation.ts';
import { AimTracker, type TrackResult } from './tracker.ts';
import './style.css';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const video = $<HTMLVideoElement>('video'), overlay = $<HTMLCanvasElement>('overlay');
const ID_KEY = 'playercontrol.playerId', NAME_KEY = 'playercontrol.name', SKIN_KEY = 'playercontrol.skin';

/** One line on the phone: what's happening and your points. */
function statusLine(s: StatusMsg): string {
  if (s.leaving !== null) return `Leaving in ${s.leaving}… step off the red field to stay`;
  const total = s.rank ? ` · overall #${s.rank} (${s.total} pts)` : '';
  switch (s.phase) {
    case 'lobby': return `Lobby: stand on a portal to vote${s.timeLeft !== null ? ` · ${s.timeLeft} s` : ''}${total}`;
    case 'intro':
    case 'countdown': return `Get ready: ${s.world ?? ''} · Balloon Pop`;
    case 'play': return `Pop balloons! ${s.timeLeft ?? ''} s · your points: ${s.points}`;
    case 'results': return `Round over · you scored ${s.points}${total}`;
  }
}

const cfg: ClientConfig = await fetch('/api/config').then((r) => r.json());
$<HTMLInputElement>('name').value = localStorage.getItem(NAME_KEY) ?? '';

// Came from the player portal (Parts/PlayerPortal)? Its signed token puts our rounds on the leaderboard.
const portal = new URLSearchParams(location.search).get('portal') ?? undefined;
const portalName = portal ? portalNickname(portal) : '';
if (portalName) $<HTMLInputElement>('name').value = portalName.slice(0, 16);
if (cfg.leaderboardUrl) {
  const link = $<HTMLAnchorElement>('board');
  link.href = `${cfg.leaderboardUrl.replace(/\/+$/, '')}/${portal ? '#results' : '#board'}`;
  link.hidden = false;
}

/** Nickname inside a portal token (display only; the server verifies the signature). */
function portalNickname(token: string): string {
  try {
    const b64 = token.split('.')[0]!.replace(/-/g, '+').replace(/_/g, '/');
    const json = new TextDecoder().decode(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)));
    const nick = (JSON.parse(json) as { nickname?: unknown }).nickname;
    return typeof nick === 'string' ? nick : '';
  } catch {
    return '';
  }
}

let joining = false; // one player per phone: ignore further taps while the camera starts or after joining

// Character wheel: arrows (or swipe) flip through SKINS. It starts on the character this phone chose last time,
// else on a colour nobody in the game is wearing (asked from the server), so new players look different.
const skinUrl = (id: string) => `/display/sprites/${id}.png`;
for (const s of SKINS) new Image().src = skinUrl(s.id); // preload, so flipping is instant
let skinIdx = 0;
let skinPicked = false; // true once the player used the arrows: then the server keeps it even if someone has it
const saved = localStorage.getItem(SKIN_KEY);
if (isSkin(saved)) { skinIdx = SKINS.findIndex((s) => s.id === saved); skinPicked = true; }
else {
  skinIdx = Math.floor(Math.random() * SKINS.length); // shown at once, then replaced by the server's free pick
  void fetch('/api/free-skin').then((r) => r.json()).then((j: { skin?: string }) => {
    if (!skinPicked && isSkin(j.skin)) showSkin(SKINS.findIndex((s) => s.id === j.skin), 0);
  }).catch(() => {});
}
function showSkin(i: number, dir: -1 | 0 | 1): void {
  skinIdx = (i + SKINS.length) % SKINS.length;
  const s = SKINS[skinIdx]!;
  const img = $<HTMLImageElement>('skinImg');
  img.src = skinUrl(s.id);
  $('skinName').textContent = s.name;
  $('skinCount').textContent = `${skinIdx + 1} / ${SKINS.length}`;
  if (dir) { // slide in from the side we're moving to
    img.classList.remove('slide-l', 'slide-r');
    void img.offsetWidth;
    img.classList.add(dir > 0 ? 'slide-r' : 'slide-l');
  }
}
function stepSkin(dir: -1 | 1): void {
  skinPicked = true;
  showSkin(skinIdx + dir, dir);
}
$('skinPrev').addEventListener('click', () => stepSkin(-1));
$('skinNext').addEventListener('click', () => stepSkin(1));
let swipeX: number | null = null; // swipe left / right on the character
$('skinView').addEventListener('pointerdown', (e) => { swipeX = e.clientX; });
$('skinView').addEventListener('pointerup', (e) => {
  if (swipeX !== null && Math.abs(e.clientX - swipeX) > 40) stepSkin(e.clientX < swipeX ? 1 : -1);
  swipeX = null;
});
showSkin(skinIdx, 0);
const currentSkin = () => SKINS[skinIdx]!.id;

$<HTMLFormElement>('join').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (joining) return;
  joining = true;
  const button = $<HTMLFormElement>('join').querySelector('button');
  if (button) button.disabled = true;
  const name = $<HTMLInputElement>('name').value.trim();
  localStorage.setItem(NAME_KEY, name);
  if (skinPicked) localStorage.setItem(SKIN_KEY, currentSkin()); // remember only a real choice
  const motion = requestMotionPermission(); // must start inside the user gesture (iOS)
  let camera: Camera;
  try {
    camera = await startCamera(video, cfg.camera);
  } catch (err) {
    $('error').textContent = `Camera failed: ${(err as Error).message}. Is the page on HTTPS?`;
    joining = false; // let them try again
    if (button) button.disabled = false;
    return;
  }
  const gyro = new GyroIntegrator();
  if (await motion) gyro.start();
  $('join').hidden = true;
  $('play').hidden = false;
  showLandscapeHint($('turn'));
  tryLockLandscape();
  void navigator.wakeLock?.request('screen').catch(() => {});
  run(name, currentSkin(), skinPicked, camera, gyro);
});

const ms = (v: number | null) => (v === null ? '-' : `${v.toFixed(0)} ms`);

const CROSSHAIR = { none: '#f33', all: '#3f3', some: '#fd3', gyro: '#39f' };

function run(name: string, skin: string, skinPicked: boolean, camera: Camera, gyro: GyroIntegrator): void {
  const socket: Socket<ServerToClient, ClientToServer> = io({ transports: ['websocket'] }); // no long-polling: faster start, no getting stuck on weak Wi-Fi
  const tracker = new AimTracker(cfg.processWidth, cfg.filter, cfg.gyro, cfg.zoom.roiMargin);
  // gyro-first: every gyro sample moves the aim at once (~5 ms old) instead of waiting for a camera frame
  gyro.onSample = (t, rot) => { tracker.gyroSample(t, rot); if (tracker.gyroFirstOn) useAim(performance.now()); };
  tracker.roi.enabled = cfg.zoom.roi;
  const zr = camera.zoomRange;
  let camZoomOn = cfg.zoom.camera && !!zr;
  const autoZoom = zr ? new AutoZoom({ ...DEFAULT_AUTO_ZOOM, target: cfg.zoom.target, min: zr.min, max: Math.min(zr.max, cfg.zoom.max) }) : null;
  const stats = { frames: 0, sent: 0, fps: 0, sendRate: 0, detectMs: 0, skipped: 0, skipRate: 0 };
  const pings = new PingStats();
  const sender = new AimSender({ hz: cfg.aimHz, ...AIM_SEND });
  let last: TrackResult | null = null;
  let lastStatus: StatusMsg | null = null;
  // Dark screen hint: "look at the big screen" while aiming at it, "point at it" while the markers are lost.
  const tracking = new LostTracking();
  const showLost = (lost: boolean) => {
    $('darkHint').textContent = lost ? '📷 Point at the big screen' : 'Look at the big screen 👀';
    $('dark').classList.toggle('lost', lost);
  };
  showLost(true);

  // Join (and re-join after reconnect, reclaiming the same player within the grace period).
  socket.on('connect', () => {
    $('conn').textContent = 'connected';
    $('darkNote').textContent = '';
    socket.emit('join', { name, skin, skinPicked, rejoinId: sessionStorage.getItem(ID_KEY) ?? undefined, portal });
  });
  socket.on('disconnect', () => { $('conn').textContent = $('darkNote').textContent = 'reconnecting…'; });
  socket.on('joined', (j) => {
    sessionStorage.setItem(ID_KEY, j.id);
    $('chip').style.background = j.color;
    $('who').textContent = j.name;
    $('darkChip').style.background = j.color;
    $('darkName').textContent = j.name;
  });
  socket.on('joinError', (e) => { $('conn').textContent = $('darkNote').textContent = e.reason; });
  socket.on('status', (s) => {
    $('game').textContent = statusLine(s);
    const b = statusBuzz(lastStatus, s);
    if (b) buzz(b);
    lastStatus = s;
  });
  socket.on('feel', (f) => { buzz(f.kind); });
  // Stood on the leave field: out of the game. Stop the camera and say goodbye (reload to play again).
  socket.on('left', () => {
    sessionStorage.removeItem(ID_KEY);
    socket.disconnect();
    (video.srcObject as MediaStream | null)?.getTracks().forEach((t) => t.stop());
    $('play').hidden = true;
    $('bye').hidden = false;
  });

  onEachFrame(video, () => {
    const now = performance.now();
    last = tracker.process(video, now, gyro.take());
    if (last && autoZoom && camZoomOn) {
      const z = autoZoom.next(now, camera.zoom, last.screen?.fraction ?? null, last.screen?.markers ?? 0);
      if (z !== null) void camera.setZoom(z);
    }
    stats.frames++;
    if (last) stats.detectMs = stats.detectMs * 0.9 + last.detectMs * 0.1;
    useAim(now);
    if (!$('debug').hidden) drawOverlay(overlay, last);
  });

  /** Crosshair, lost hint and sending, for the aim now (called per camera frame and per gyro sample). */
  function useAim(now: number): void {
    const aim = tracker.current(now);
    const change = tracking.update(!!aim, now);
    if (change) showLost(change === 'lost');
    if (change === 'lost') buzz('lost');
    $('crosshair').style.color = $('crosshair').style.borderColor =
      !aim ? CROSSHAIR.none : aim.source === 'gyro' ? CROSSHAIR.gyro : aim.conf === 1 ? CROSSHAIR.all : CROSSHAIR.some;
    // Only the newest aim matters: while the previous one is still waiting to go out (slow network), skip this
    // one instead of queueing it; the next frame sends a fresher one. Volatile = dropped, never buffered.
    const waiting = socket.io.engine?.writeBuffer.length ?? 0;
    if (aim && socket.connected && waiting > 0) stats.skipped++;
    else if (aim && socket.connected && sender.take(aim, now)) {
      socket.volatile.emit('aim', { x: aim.x, y: aim.y, conf: aim.conf, t: Date.now() });
      stats.sent++;
    }
  }

  setInterval(() => {
    stats.fps = stats.frames; stats.sendRate = stats.sent; stats.skipRate = stats.skipped; stats.frames = stats.sent = stats.skipped = 0;
    const t0 = performance.now();
    if (socket.connected) socket.emit('rtt', pings.last, () => { pings.add(performance.now() - t0); });
    renderStats();
  }, 1000);

  function renderStats(): void {
    if ($('debug').hidden) return;
    const a = tracker.current(performance.now());
    const gf = tracker.gyroFirst;
    const m = tracker.gyroFirstOn ? gf.model : tracker.fusion.model;
    $('stats').textContent = [
      camera.describe(),
      `gyro ${gyro.available ? 'on' : 'off'}  model ${m.ready ? 'ready' : 'learning'} (${m.samples})  src ${a?.source ?? '-'}`,
      tracker.gyroFirstOn ? `gyro first: ${gf.fused ? 'active' : 'camera only (learning / no gyro)'}  camera delay ${gf.latencyMs.toFixed(0)} ms${gf.opts.autoLatency ? ' (auto)' : ''}` : 'gyro first: off',
      last ? `region ${last.detection.mode} ${last.detection.region.w.toFixed(0)}x${last.detection.region.h.toFixed(0)} @${last.detection.scale.toFixed(2)}  marker ${last.markerPx.toFixed(0)}px  screen ${last.screen ? `${(last.screen.fraction * 100).toFixed(0)}%` : '-'}` : 'region -',
      `fps ${stats.fps}  detect ${stats.detectMs.toFixed(1)} ms`,
      `markers [${last?.markers.map((m) => m.id).join(', ') ?? ''}]  conf ${a ? a.conf.toFixed(2) : '-'}`,
      `aim ${a ? `${a.x.toFixed(3)}, ${a.y.toFixed(3)}` : '-'}`,
      `sent ${stats.sendRate}/s  skipped ${stats.skipRate}/s  ping ${ms(pings.last)} (max ${ms(pings.max)} last 10 s)`,
      latencyLine(),
    ].join('\n');
  }

  /** Average added delay after the camera frame: detect + send wait + net + tick wait + display interp. Camera/screen lag not included. */
  function latencyLine(): string {
    const parts = {
      detect: stats.detectMs, send: 500 / cfg.aimHz, net: (pings.last ?? 0) / 2,
      tick: 500 / cfg.tickHz, interp: cfg.interpDelayMs,
    };
    const sum = Object.values(parts).reduce((a, b) => a + b, 0);
    return `delay ≈ ${sum.toFixed(0)} ms (${Object.entries(parts).map(([k, v]) => `${k} ${v.toFixed(0)}`).join(' + ')}) + camera`;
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
  // Zoom switches (debug panel), for comparing with/without.
  const roiBox = $<HTMLInputElement>('zoomRoi'), camBox = $<HTMLInputElement>('zoomCam');
  // Gyro first: on/off and camera delay (auto = keeps re-learning it while playing; moving the slider turns auto off).
  const gfBox = $<HTMLInputElement>('gyroFirst'), lat = $<HTMLInputElement>('camLatency'), autoBox = $<HTMLInputElement>('autoLatency');
  const latOut = lat.nextElementSibling as HTMLElement;
  gfBox.checked = tracker.gyroFirstOn;
  gfBox.addEventListener('change', () => { tracker.gyroFirstOn = gfBox.checked; });
  const showLatency = () => { lat.value = String(Math.round(tracker.gyroFirst.latencyMs)); latOut.textContent = `${lat.value} ms`; };
  showLatency();
  setInterval(() => { if (!$('debug').hidden && autoBox.checked) showLatency(); }, 500);
  lat.addEventListener('input', () => {
    tracker.gyroFirst.latencyMs = Number(lat.value); latOut.textContent = `${lat.value} ms`;
    autoBox.checked = tracker.gyroFirst.opts.autoLatency = false;
  });
  autoBox.addEventListener('change', () => { tracker.gyroFirst.opts.autoLatency = autoBox.checked; });
  const hapticsBox = $<HTMLInputElement>('haptics');
  hapticsBox.addEventListener('change', () => { setHaptics(hapticsBox.checked); });
  roiBox.checked = tracker.roi.enabled;
  roiBox.addEventListener('change', () => { tracker.roi.enabled = roiBox.checked; });
  camBox.checked = camZoomOn;
  camBox.disabled = !zr;
  if (!zr) $('zoomCamRow').append(' (not supported)');
  camBox.addEventListener('change', () => {
    camZoomOn = camBox.checked;
    if (!camZoomOn && zr) void camera.setZoom(zr.min);
  });
  if (camera.exposureRange) {
    const input = $<HTMLInputElement>('exposure'), out = input.nextElementSibling as HTMLElement;
    Object.assign(input, { min: String(camera.exposureRange.min), max: String(camera.exposureRange.max), value: String(cfg.camera.exposureComp) });
    out.textContent = input.value;
    $('exposureRow').hidden = false;
    input.addEventListener('input', () => { out.textContent = input.value; void camera.setExposure(Number(input.value)); });
  }
  $('debugToggle').addEventListener('click', () => {
    $('debug').hidden = !$('debug').hidden;
    $('play').classList.toggle('debug', !$('debug').hidden); // debug = camera view back
    if ($('debug').hidden) drawOverlay(overlay, null);
    renderStats();
  });
}
