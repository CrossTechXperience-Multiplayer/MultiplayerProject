import type { ClientConfig } from '@playercontrol/shared';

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
  tickHz: num('TICK_HZ', 30),
  game: {
    maxPlayers: num('MAX_PLAYERS', 20),
    maxSpeed: num('MAX_SPEED', 3),
    aimTimeoutMs: num('AIM_TIMEOUT_MS', 1000),
    graceMs: num('RECONNECT_GRACE_MS', 5000),
  },
  client: {
    aimHz: num('AIM_HZ', 20),
    processWidth: num('PROCESS_WIDTH', 640),
    filter: { minCutoff: num('FILTER_MIN_CUTOFF', 1), beta: num('FILTER_BETA', 5), dCutoff: num('FILTER_D_CUTOFF', 1) },
    interpDelayMs: num('INTERP_DELAY_MS', 60),
    camera: { frameRate: num('CAMERA_FPS', 60), exposureComp: num('CAMERA_EXPOSURE_COMP', -1.5) },
    gyro: { maxMs: num('GYRO_MAX_MS', 1000) },
    publicUrl: process.env.PUBLIC_URL || '',
  } satisfies ClientConfig,
};
