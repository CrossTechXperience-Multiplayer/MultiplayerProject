import { MOTION, type ClientConfig } from '@playercontrol/shared';
import { parsePeriod } from './highscores.ts';

const bool = (key: string, fallback: boolean): boolean => {
  const raw = process.env[key]?.trim().toLowerCase();
  return raw ? !['off', '0', 'false', 'no'].includes(raw) : fallback;
};

const num = (key: string, fallback: number): number => {
  const raw = process.env[key];
  const v = Number(raw);
  return raw !== undefined && raw !== '' && Number.isFinite(v) ? v : fallback;
};

/** All server and client tunables, read once from the environment (.env via compose). */
export const env = {
  port: num('PORT', 8443),
  https: process.env.HTTPS === 'off' ? ('off' as const) : ('self-signed' as const),
  certDir: process.env.CERT_DIR || './certs',
  tickHz: num('TICK_HZ', 60),
  /** Log a phone whose ping (round trip) is above this, at most once per 10 s per phone. */
  pingWarnMs: num('PING_WARN_MS', 150),
  game: {
    maxPlayers: num('MAX_PLAYERS', 20),
    motion: { ...MOTION, maxSpeed: num('MOVE_SPEED', MOTION.maxSpeed), acceleration: num('MOVE_ACCEL', MOTION.acceleration) },
    aimTimeoutMs: num('AIM_TIMEOUT_MS', 1000),
    graceMs: num('RECONNECT_GRACE_MS', 5000),
  },
  /** Parts/PlayerPortal: finished rounds are POSTed to LEADERBOARD_URL/api/finish. Empty URL or secret = off. */
  leaderboard: {
    url: process.env.LEADERBOARD_URL || '',
    secret: process.env.LEADERBOARD_SECRET || '',
    room: process.env.LEADERBOARD_ROOM || '',
    timeoutMs: num('LEADERBOARD_TIMEOUT_MS', 3000),
    /** Lobby highscore board: portal period (weekly | monthly | all-time) and how often it is re-read. */
    period: parsePeriod(process.env.HIGHSCORE_PERIOD),
    refreshMs: num('HIGHSCORE_REFRESH_MS', 15000),
    /** Local board (no portal) is saved here; empty = memory only. */
    file: process.env.HIGHSCORE_FILE ?? './data/highscores.json',
  },
  client: {
    aimHz: num('AIM_HZ', 20),
    tickHz: num('TICK_HZ', 60),
    processWidth: num('PROCESS_WIDTH', 640),
    filter: { minCutoff: num('FILTER_MIN_CUTOFF', 2), beta: num('FILTER_BETA', 5), dCutoff: num('FILTER_D_CUTOFF', 1) },
    interpDelayMs: num('INTERP_DELAY_MS', 35),
    camera: {
      width: num('CAMERA_WIDTH', 1920), height: num('CAMERA_HEIGHT', 1080),
      frameRate: num('CAMERA_FPS', 60), exposureComp: num('CAMERA_EXPOSURE_COMP', -1.5),
    },
    zoom: {
      roi: bool('ZOOM_ROI', true), camera: bool('ZOOM_CAMERA', true),
      target: num('ZOOM_TARGET', 0.4), max: num('ZOOM_MAX', 3), roiMargin: num('ROI_MARGIN', 0.25),
    },
    gyro: { maxMs: num('GYRO_MAX_MS', 1000), first: bool('GYRO_FIRST', true), latencyMs: num('CAMERA_LATENCY_MS', 70) },
    publicUrl: process.env.PUBLIC_URL || '',
    leaderboardUrl: process.env.LEADERBOARD_PUBLIC_URL || '',
  } satisfies ClientConfig,
};
