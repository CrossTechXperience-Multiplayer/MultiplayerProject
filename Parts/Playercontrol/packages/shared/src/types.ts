/** Socket.IO message contracts shared by server, phone and display. See docs/API.md. */

export type JoinMsg = { name: string; /** Previous player id, to reclaim the player after a reconnect. */ rejoinId?: string };
export type JoinedMsg = { id: string; color: string; name: string };
export type JoinErrorMsg = { reason: string };
/** Aim point in map space. conf 0..1 (visible markers / 4). t = phone time in ms. */
export type AimMsg = { x: number; y: number; conf: number; t: number };

/** x, y: character feet in map space. vx, vy: velocity in map space per second (for the walk animation). */
export type PlayerState = { id: string; name: string; color: string; x: number; y: number; vx: number; vy: number; conf: number };
/** t = server time in ms when the state was produced. */
export type StateMsg = { t: number; players: PlayerState[] };

export type ClientToServer = {
  join: (msg: JoinMsg) => void;
  aim: (msg: AimMsg) => void;
  joinDisplay: () => void;
  /** Round-trip time probe: server acks immediately. */
  rtt: (ack: () => void) => void;
};

export type ServerToClient = {
  joined: (msg: JoinedMsg) => void;
  joinError: (msg: JoinErrorMsg) => void;
  state: (msg: StateMsg) => void;
};

/** Runtime settings served at GET /api/config. */
export type ClientConfig = {
  aimHz: number;
  /** Server state broadcasts per second (for the phone's latency estimate). */
  tickHz: number;
  processWidth: number;
  filter: { minCutoff: number; beta: number; dCutoff: number };
  interpDelayMs: number;
  /** Requested camera frame rate and exposure compensation (EV, negative = shorter exposure, less blur). */
  camera: { width: number; height: number; frameRate: number; exposureComp: number };
  /**
   * roi: detection zoom (analyse only the area around the screen, up to full camera resolution).
   * camera: automatic real camera zoom (Android Chrome) so the screen fills ~target of the frame, up to max.
   */
  zoom: { roi: boolean; camera: boolean; target: number; max: number; roiMargin: number };
  /** Gyro bridging: keep the aim moving from the gyroscope for at most maxMs after markers are lost. 0 = off. */
  gyro: { maxMs: number };
  /** URL for the QR code; empty = display's own origin. */
  publicUrl: string;
};
