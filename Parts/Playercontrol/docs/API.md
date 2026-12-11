# Playercontrol API

Phone aims its camera at the display, finds the 4 ArUco markers, computes where the crosshair points on the map, and the server moves that player's dot there.

## Run

```bash
cp .env.example .env        # adjust if needed
docker compose up -d --build
```

| URL | What |
|---|---|
| `https://<host>:8443/` | Phone page (QR code on the display links here) |
| `https://<host>:8443/display/` | Big screen. Open it via the LAN IP (or set `PUBLIC_URL`) so the QR code is reachable |
| `GET /api/config` | `ClientConfig` JSON for the pages |

- `HTTPS=self-signed`: the server makes a certificate on first start, kept in the `certs` volume. Each phone must accept the warning once.
- `HTTPS=off`: plain HTTP, for running behind the host's HTTPS reverse proxy. Proxy `/` and `/socket.io/` to the container, with WebSocket upgrade headers.

**Display keys:** `f` fullscreen, `q` QR on/off, `g` grid, `t` accuracy targets (+ per-player error), `d` debug (state rate).

**Phone crosshair:** green = 4 markers, yellow = 1-3 markers, blue = markers lost and the aim is continuing from the gyroscope, red = nothing.

**Phone debug** (button bottom right): marker outlines (magenta = corner 0), camera resolution/fps/exposure, gyro + model state, aim source, FPS, detect time, marker IDs, conf, aim, send rate, RTT. Live sliders: One Euro filter, and exposure EV (only where the browser supports it, mainly Android Chrome).

## Socket.IO messages

Types live in `packages/shared/src/types.ts`.

| Direction | Event | Payload | Notes |
|---|---|---|---|
| phone → server | `join` | `{ name, rejoinId? }` | `rejoinId` = previous `joined.id`. Reclaims the player within `RECONNECT_GRACE_MS`. Sent again on every reconnect. |
| server → phone | `joined` | `{ id, color, name }` | Name is sanitized (max 16 chars) and made unique (`Bob 2`). |
| server → phone | `joinError` | `{ reason }` | E.g. game full (`MAX_PLAYERS`). |
| phone → server | `aim` | `{ x, y, conf, t }` | Map space 0..1. `conf` = visible markers / 4, or `GYRO_CONF` (0.1) while gyro bridging. `t` = phone ms. Volatile, at most `AIM_HZ`/s, only while camera or gyro gives an aim. Server ignores invalid values and clamps to 0..1. |
| phone → server | `rtt` | ack callback | Round-trip probe; server acks immediately. |
| display → server | `joinDisplay` | none | Joins room `display`. |
| server → display | `state` | `{ t, players: [{ id, name, color, x, y, conf }] }` | Every tick (`TICK_HZ`), volatile (dropped rather than queued). `conf` = 0 when the aim is stale or the player is disconnected. |

## Server behaviour (`packages/server/src/game.ts`, class `Game`)

| Method | Does |
|---|---|
| `join(socketId, msg, now)` | New player (centre, next free colour of 20), or reattach via `rejoinId`. Returns `JoinedMsg` or `JoinErrorMsg`. |
| `aim(socketId, msg, now)` | Validate + clamp, set target. Returns false if ignored. |
| `disconnect(socketId, now)` | Keep the player for the grace period. |
| `step(dt, now)` | Move toward the target at `MAX_SPEED` (map heights/s, same on both axes). Holds still when the aim is stale. Removes players whose grace period has expired. |
| `snapshot(now)` | `StateMsg` for the display. |
| `sanitizeName(raw)` | Strip control chars, trim, max 16, default `Player`. |

## Shared (`packages/shared/src`, imported as `@playercontrol/shared`)

| Export | Does |
|---|---|
| `config/markers.ts`: `MARKERS`, `MAP_ASPECT`, `MARKER_SIZE`, `MARKER_QUIET`, `MARKER_DICTIONARY`, `MARKER_CODES`, `MAX_HAMMING`, `THRESHOLD_KERNELS` | Marker IDs 0-3 (TL, TR, BR, BL) and their corners in map space (TL, TR, BR, BL of the black square). Dictionary `DICT_4X4_0_3` = OpenCV DICT_4X4 codes 0-3 only (6x6 cells, which survive blur). |
| `createDetector(kernels?)` | js-aruco2 detection with our dictionary. Tries each adaptive-threshold window in `THRESHOLD_KERNELS` until all markers are found (small = far markers, large = motion blur). `(RGBA image) → DetectedMarker[]`, one per ID. |
| `dedupeMarkers(markers)` | Keeps one detection per ID: fewest wrong bits first, then the largest. |
| `markerBits(id)` | 6x6 cell grid including the black border (`true` = white). Used by the display and the SVG tool. |
| `computeHomography(src, dst)` | Normalized DLT. Least squares when there are more than 4 pairs. `null` if degenerate. |
| `apply(H, p)`, `invert(H)` | Map a point through a homography; invert a 3x3 matrix. |
| `computeAim(detected, w, h)` | Homography from all corners of all visible known markers, applied to the image centre. Returns `{ x, y, conf, markerIds }` or `null`. |
| `GyroAimModel` | Learns aim delta ≈ W · gyro rotation (2x2, recursive least squares with forgetting) while markers are visible. `update(rot, aimDelta)`, `predict(rot)`, `ready`, `samples`, `gains`. |
| `AimFusion(maxMs)` | `step(nowMs, cameraAim \| null, rot \| null) → FusedAim \| null`. Camera aims pass through and teach the model. When markers are lost: last camera aim + predicted motion, `source: 'gyro'`, `conf = GYRO_CONF`, for at most `maxMs`. |
| `OneEuroFilter`, `OneEuro2D` | One Euro smoothing: `filter(v, tSeconds)`, `setParams()`, `reset()`. |
| `arucoCjs()` (`vite-plugin-aruco.ts`) | Vite plugin that wraps js-aruco2 (which exports via top-level `this`) so the browser bundle works. |

## Phone (`packages/controller/src`)

- `camera.ts`: `startCamera(video, { frameRate, exposureComp })` opens the rear camera at 1280x720 (ideal) and `CAMERA_FPS`. It applies negative exposure compensation where supported, because a shorter exposure means less motion blur. Returns `Camera { exposureRange, setExposure(ev), describe() }`. `onEachFrame(video, fn)` uses `requestVideoFrameCallback`.
- `motion.ts`: `requestMotionPermission()` (iOS needs it inside the Join tap) and `GyroIntegrator` (`start()`, `take()` = rotation in radians since the last call, `null` if no gyro events for 200 ms).
- `tracker.ts`: `AimTracker.process(video, nowMs, rot)` downscales to `PROCESS_WIDTH`, detects, computes the aim, fuses it with the gyro (`AimFusion`), filters it, and resets the filter after the aim has been lost for 500 ms.
- `overlay.ts`: `drawOverlay(canvas, result)` draws the debug marker outlines.

## Display (`packages/display/src`)

- `interp.ts`: `Interpolator` renders `INTERP_DELAY_MS` behind the newest state using server timestamps, and never extrapolates.
- `render.ts`: `mapRect` (16:9 letterbox), `drawMarkers` (pixel-snapped, drawn on top of dots), `drawPlayers`, `drawGrid`, `drawTargets`, `targetError`.

## Config (`.env`)

See `.env.example`; every value is commented there. Server-side: `PORT`, `HTTPS`, `MAX_PLAYERS`, `TICK_HZ`, `MAX_SPEED`, `AIM_TIMEOUT_MS`, `RECONNECT_GRACE_MS`. Sent to the pages: `AIM_HZ`, `PROCESS_WIDTH`, `FILTER_*`, `CAMERA_FPS`, `CAMERA_EXPOSURE_COMP`, `GYRO_MAX_MS`, `INTERP_DELAY_MS`, `PUBLIC_URL`.

## Tools

| Command | Does |
|---|---|
| `npm test` | Vitest: homography, One Euro filter, aim on synthetic perspective frames using the real detector (also with 8-16 px motion blur and far markers), gyro model and fusion, game rules, interpolation. |
| `npm run typecheck` | `tsc` over all packages. |
| `npm run markers [-- --quiet 2]` | Printable SVGs in `tools/out/`. |
| `npm run load-test -- --url https://localhost:8443 --phones 20 --seconds 30` | Bots + one display client. Reports state rate, state age, gaps and lag build-up. |

Without Node on the host, run these through Docker, for example `docker run --rm -v "$PWD":/w -w /w node:22-alpine npm test`.
