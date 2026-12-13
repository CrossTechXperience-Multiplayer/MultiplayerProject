/** Socket.IO message contracts shared by server, phone and display. See docs/API.md. */

export type JoinMsg = {
  name: string;
  /** Previous player id, to reclaim the player after a reconnect. */ rejoinId?: string;
  /** Signed token from Parts/PlayerPortal (`?portal=` on the phone URL): puts this player's rounds on the leaderboard. */ portal?: string;
  /** Character on the phone's wheel (an id from SKINS). Missing or unknown = a free one. */ skin?: string;
  /** true = the player chose it with the arrows; false = the random default the phone showed (swapped for a free one if taken). */
  skinPicked?: boolean;
};
export type JoinedMsg = { id: string; color: string; name: string; skin: string };
export type JoinErrorMsg = { reason: string };
/** Aim point in map space. conf 0..1 (visible markers / 4). t = phone time in ms. */
export type AimMsg = { x: number; y: number; conf: number; t: number };

/** x, y: character feet in map space. vx, vy: velocity in map space per second (for the walk animation). */
/**
 * leave = 0..1, how far the leave-field timer has run (0 = not on it).
 * ax, ay = where the phone points right now (map space, raw aim, not the walk target), null while it has no fresh aim.
 */
export type PlayerState = { id: string; name: string; color: string; skin: string; /** hit by a hazard, can't move */ stunned: boolean; x: number; y: number; vx: number; vy: number; conf: number; leave: number; ax: number | null; ay: number | null };
/** Game phases: lobby (vote) -> intro -> countdown -> play (balloons) -> results -> lobby. */
export type Phase = 'lobby' | 'intro' | 'countdown' | 'play' | 'results';
export type WorldInfo = { id: string; name: string; tagline: string; color: string };
/** A portal pad in the lobby. x, y = centre, rx, ry = pad radii, all map space. */
export type PortalState = { world: WorldInfo; x: number; y: number; rx: number; ry: number; votes: number; leading: boolean };
/** A round balloon: x, y = its centre, r = radius as a fraction of map height. Pops when a character's body touches it. */
export type BalloonState = { id: number; x: number; y: number; r: number; kind: 'normal' | 'gold'; color: string; points: number };
/** A prop in a world: characters walk around its round footprint. */
export type PropState = { kind: 'bush'; x: number; y: number; r: number };
/** A fire rune on the floor (hazard). x, y = centre, r = danger radius in map heights; progress = 0..1 through its phase. */
export type RuneState = { id: number; x: number; y: number; r: number; phase: 'dark' | 'warn' | 'fire'; progress: number };
/** A dropped gold coin (lost points) anyone can pick up. fromX/fromY = where it flew out from. ageS = seconds since dropped. */
export type CoinState = { id: number; x: number; y: number; fromX: number; fromY: number; ageS: number; lifeS: number };
/** One-off effects for the display (sent reliably). x, y in map space. */
export type FxMsg =
  | { kind: 'hit'; playerId: string; lost: number; x: number; y: number }
  | { kind: 'coin'; playerId: string; x: number; y: number }
  | { kind: 'ignite'; x: number; y: number };
export type RoundScore = { playerId: string; name: string; color: string; points: number };
/** Totals across all rounds since the server started (leaderboard comes later). */
export type TotalScore = { playerId: string; name: string; color: string; total: number; pops: number; gold: number; rounds: number; wins: number; best: number };
export type MatchState = {
  phase: Phase;
  /** Seconds left in this phase; in the lobby the vote timer, null while nobody votes. */
  timeLeft: number | null;
  /** Lobby: the world that won; other phases: the world being played. */
  world: WorldInfo | null;
  portals: PortalState[];
  balloons: BalloonState[];
  /** Props of the world being played (bushes, round obstacles). x, y = footprint centre, r = footprint radius in map heights. */
  props: PropState[];
  /** Hazards of the world being played (play phase only). */
  runes: RuneState[];
  coins: CoinState[];
  /** This round, best first (play and results). */
  scores: RoundScore[];
  totals: TotalScore[];
  /**
   * Who wears a crown: a round's winners (most points, ties all win, 0 points never) keep it through the next round
   * they play, until that round ends. Can be knocked off earlier (Match.knockCrown).
   */
  crowned: string[];
};

/** t = server time in ms when the state was produced. */
export type StateMsg = { t: number; players: PlayerState[]; match: MatchState };
/** A balloon was popped (sent reliably to the display, for the effect). x, y in map space. */
export type PopMsg = { balloonId: number; playerId: string; kind: 'normal' | 'gold'; color: string; points: number; x: number; y: number };
/** Per-player summary for the phone (~2/s and on phase changes). */
/** One row of the lobby highscore board. playerId = the game player it belongs to, when connected now. */
export type HighscoreRow = { rank: number; name: string; points: number; playerId: string | null };
/** Lobby highscore board: the PlayerPortal leaderboard (source 'portal') or this server's best rounds today ('local'). */
export type HighscoresMsg = { title: string; source: 'portal' | 'local'; rows: HighscoreRow[] };

/** leaving = whole seconds until this player leaves (standing on the leave field), else null. */
/** What a phone should feel (vibration). `stun` is reserved for the fire runes. */
export type FeelKind = 'pop' | 'gold' | 'crown' | 'uncrown' | 'stun';
export type FeelMsg = { kind: FeelKind };

export type StatusMsg = { phase: Phase; timeLeft: number | null; world: string | null; points: number; total: number; rank: number | null; players: number; leaving: number | null };

export type ClientToServer = {
  join: (msg: JoinMsg) => void;
  aim: (msg: AimMsg) => void;
  joinDisplay: () => void;
  /** Round-trip time probe: server acks immediately. `lastMs` = the phone's previous ping (null at first), logged by the server when slow. */
  rtt: (lastMs: number | null, ack: () => void) => void;
};

export type ServerToClient = {
  joined: (msg: JoinedMsg) => void;
  joinError: (msg: JoinErrorMsg) => void;
  state: (msg: StateMsg) => void;
  pop: (msg: PopMsg) => void;
  fx: (msg: FxMsg) => void;
  status: (msg: StatusMsg) => void;
  /** To the display: on join and whenever the board changes. */
  highscores: (msg: HighscoresMsg) => void;
  /** To a phone whose player stood on the leave field long enough: it is out of the game (the server then disconnects it). */
  left: () => void;
  /** To one phone: something happened to its player that it should feel (vibration). */
  feel: (msg: FeelMsg) => void;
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
  /** first = gyro-first aim (gyro moves the aim at once, camera corrects); latencyMs = starting camera delay (re-learned while playing). */
  gyro: { maxMs: number; first: boolean; latencyMs: number };
  /** URL for the QR code; empty = display's own origin. */
  publicUrl: string;
  /** Leaderboard page (Parts/PlayerPortal) for the phone's link; empty = no link. */
  leaderboardUrl: string;
};
