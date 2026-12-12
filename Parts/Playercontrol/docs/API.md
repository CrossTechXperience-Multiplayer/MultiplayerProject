# Playercontrol API

Phone aims its camera at the display, finds the 4 ArUco markers, computes where the crosshair points on the map, and the server walks that player's character there.

## Run

```bash
cp .env.example .env        # adjust if needed
docker compose up -d --build
```

| URL | What |
|---|---|
| `https://<host>:8443/` | Phone page (QR code on the display links here) |
| `https://<host>:8443/display/` | Big screen. Open it via the LAN IP (or set `PUBLIC_URL`) so the QR code is reachable |
| `GET /api/config` | `ClientConfig` JSON for the pages (includes `tickHz` for the phone's delay estimate) |

- `HTTPS=self-signed`: the server makes a certificate on first start, kept in the `certs` volume. Each phone must accept the warning once.
- `HTTPS=off`: plain HTTP, for running behind the host's HTTPS reverse proxy. Proxy `/` and `/socket.io/` to the container, with WebSocket upgrade headers.

**Display keys:** `f` fullscreen, `q` QR on/off, `g` grid, `t` accuracy targets (+ per-player error), `d` debug (state rate).

**Phone crosshair:** green = 4 markers, yellow = 1-3 markers, blue = markers lost and the aim is continuing from the gyroscope, red = nothing.

**Phone debug** (button bottom right): marker outlines (magenta = corner 0), analysed area (dashed: cyan = detection zoom tracking, grey = full frame/scan), camera resolution/fps/exposure/zoom, gyro + model state, aim source, analysed region, marker size in analysed pixels, screen fraction, FPS, detect time, marker IDs, conf, aim, send rate, RTT, and a `delay ≈` estimate (detect + half the send interval + RTT/2 + half a tick + `INTERP_DELAY_MS`; the camera's own lag, about 50-100 ms, is not included). Live controls: One Euro filter, detection zoom and camera zoom switches, and exposure EV (where supported, mainly Android Chrome).

**Zoom:** *Detection zoom* analyses only the area around the screen, up to full camera resolution (1080p), and tries small areas enlarged 2x when a marker is missing. While searching it scans the full frame, then smaller centre crops. *Camera zoom* (Android Chrome) zooms the real camera so the screen fills about `ZOOM_TARGET` (0.4) of the frame, up to `ZOOM_MAX` (3). It zooms in only while all 4 markers are seen, zooms out step by step when markers have been missing for 0.7 s (e.g. aiming at a corner), and after 1.5 s without the screen. Both are centred, so the crosshair and the aim math are unaffected.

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
| server → display | `state` | `{ t, players: [{ id, name, color, x, y, vx, vy, conf }] }` | Every tick (`TICK_HZ`), volatile (dropped rather than queued). `x, y` = the character's feet, `vx, vy` = its velocity (map space per second, drives the walk animation). `conf` = 0 when the aim is stale or the player is disconnected. |

## Server behaviour (`packages/server/src/game.ts`, class `Game`)

| Method | Does |
|---|---|
| `join(socketId, msg, now)` | New player (centre, next free colour of 20), or reattach via `rejoinId`. Returns `JoinedMsg` or `JoinErrorMsg`. |
| `aim(socketId, msg, now)` | Validate + clamp, set target. Returns false if ignored. |
| `disconnect(socketId, now)` | Keep the player for the grace period. |
| `step(dt, now)` | Walk each character toward its aim with `PlayerMotion` (ease in/out, stop dead zone, crowd separation, inside `WALK_BOUNDS`, never in `MARKER_KEEPOUT`). Stops a character when its aim is stale. Removes players whose grace period has expired. |
| `snapshot(now)` | `StateMsg` for the display. |
| `sanitizeName(raw)` | Strip control chars, trim, max 16, default `Player`. |

## Shared (`packages/shared/src`, imported as `@playercontrol/shared`)

| Export | Does |
|---|---|
| `config/markers.ts`: `MARKERS`, `MAP_ASPECT`, `MARKER_SIZE`, `MARKER_QUIET`, `MARKER_DICTIONARY`, `MARKER_CODES`, `MAX_HAMMING`, `THRESHOLD_KERNELS` | Marker IDs 0-3 (TL, TR, BR, BL) and their corners in map space (TL, TR, BR, BL of the black square). Dictionary `DICT_4X4_0_3` = OpenCV DICT_4X4 codes 0-3 only (6x6 cells, which survive blur). `MARKER_SIZE` 0.18 of map height (size trade-offs in `docs/REPORT.md`). |
| `createDetector(kernels?)` | js-aruco2 detection with our dictionary. Tries each adaptive-threshold window in `THRESHOLD_KERNELS` until all markers are found (small = far markers, large = motion blur). `(RGBA image) → DetectedMarker[]`, one per ID. |
| `dedupeMarkers(markers)` | Keeps one detection per ID: fewest wrong bits first, then the largest. |
| `markerBits(id)` | 6x6 cell grid including the black border (`true` = white). Used by the display and the SVG tool. |
| `computeHomography(src, dst)` | Normalized DLT. Least squares when there are more than 4 pairs. `null` if degenerate. |
| `apply(H, p)`, `invert(H)` | Map a point through a homography; invert a 3x3 matrix. |
| `computeAim(detected, w, h)` | Homography from all corners of all visible known markers, applied to the image centre. Returns `{ x, y, conf, markerIds, homography }` or `null`. |
| `RoiDetector(processWidth, margin)` | Detection zoom. `detect(grab, W, H) → { markers (frame px), region, scale, mode: 'full' \| 'roi' \| 'scan' }`, then `update(homography \| null, W, H)` picks next frame's region. Pixel budget per frame is `processWidth² · 9/16`. `enabled` switches it off (full frame). |
| `projectScreen(H, W, H)`, `screenFraction(rect, W, H)`, `roiFromScreen(...)`, `scanRegions(W, H, processWidth)`, `MAX_UPSCALE` | Screen box in image pixels; how much of the frame it fills; next region (screen + margin, at least `processWidth / MAX_UPSCALE`); search regions while lost. |
| `AutoZoom(opts)`, `DEFAULT_AUTO_ZOOM` | Camera zoom controller: `next(nowMs, zoom, fraction \| null, markers = 4) → newZoom \| null`. Aims for `target` with a dead band (0.28–0.5), at most ×1.3 per 400 ms. Zooms in only with all 4 markers; zooms out after markers are missing for 0.7 s (`partialMs`) or the screen is lost for 1.5 s. |
| `GyroAimModel` | Learns aim delta ≈ W · gyro rotation (2x2, recursive least squares with forgetting) while markers are visible. `update(rot, aimDelta)`, `predict(rot)`, `ready`, `samples`, `gains`. |
| `AimFusion(maxMs)` | `step(nowMs, cameraAim \| null, rot \| null) → FusedAim \| null`. Camera aims pass through and teach the model. When markers are lost: last camera aim + predicted motion, `source: 'gyro'`, `conf = GYRO_CONF`, for at most `maxMs`. |
| `PlayerMotion(x, y, params?)`, `separation(m, all)`, `MOTION`, `WALK_THRESHOLD`, `WALK_BOUNDS`, `WORLD_W`, `WORLD_H`, `VIEW` (`motion.ts`) | Character movement from `Parts/PlayerMovement`, in world units (1 = 1 px of the 1920x1080 map). `setTarget(x, y, bounds?)` (clamped into bounds and pushed out of `keepout`), `halt()`, `update(dt, push, bounds)`, `pos`, `vel`, `speed`, `keepout` (areas it slides along instead of entering). "Arrive" steering up to `maxSpeed` (`MOVE_SPEED`, 380/s), easing with `acceleration` (`MOVE_ACCEL`, 9), dead zone `arriveRadius`/`restartRadius` against twitching. `separation` pushes characters within 64 apart. No filter inside: the phone already smooths the aim. |
| `MARKER_KEEPOUT`, `CHARACTER_BOX`, `pushOutside(p, keepout, bounds)` (`motion.ts`) | Areas around the 4 markers (incl. quiet zone) where feet may not go, grown by the character's on-screen size (`CHARACTER_BOX`: ring half-width 48, 16 below the feet, sprite + name 160 above), so no character is ever hidden under a marker. Aiming at a marker sends the character to the nearest free spot. `pushOutside` moves a point to the nearest edge that is still inside bounds and returns the pushed axis. Change `CHARACTER_BOX` if the sprite size in `CharacterView` (`SPRITE_H`) changes. |
| `OneEuroFilter`, `OneEuro2D` | One Euro smoothing: `filter(v, tSeconds)`, `setParams()`, `reset()`. |
| `arucoCjs()` (`vite-plugin-aruco.ts`) | Vite plugin that wraps js-aruco2 (which exports via top-level `this`) so the browser bundle works. |

## Phone (`packages/controller/src`)

- `camera.ts`: `startCamera(video, { width, height, frameRate, exposureComp })` opens the rear camera (ideal `CAMERA_WIDTH`x`CAMERA_HEIGHT`@`CAMERA_FPS`). It applies negative exposure compensation where supported, because a shorter exposure means less motion blur. Returns `Camera { exposureRange, setExposure(ev), zoomRange, zoom, setZoom(z), describe() }`. `onEachFrame(video, fn)` uses `requestVideoFrameCallback`.
- `motion.ts`: `requestMotionPermission()` (iOS needs it inside the Join tap) and `GyroIntegrator` (`start()`, `take()` = rotation in radians since the last call, `null` if no gyro events for 200 ms).
- `tracker.ts`: `AimTracker.process(video, nowMs, rot)` detects with `RoiDetector` (canvas `drawImage` crop), computes the aim, fuses it with the gyro (`AimFusion`), filters it, and resets the filter after the aim has been lost for 500 ms. Also returns the analysed region, the screen fraction and marker count (used by `AutoZoom` in `main.ts`) and the marker size in pixels.
- `overlay.ts`: `drawOverlay(canvas, result)` draws the debug marker outlines.

## Display (`packages/display/src`)

- `interp.ts`: `Interpolator` renders `INTERP_DELAY_MS` behind the newest state using server timestamps, and never extrapolates.
- `main.ts`: a Phaser game (1920x1080, letterboxed to 16:9) with `StageScene`, plus a 2D overlay canvas (device resolution) for markers, grid and targets, and the HTML QR code and info line.
- `stage.ts`: `StageScene(players)` draws the floor and one `CharacterView` per player from the interpolated state. Characters pop in when a player joins and out when they leave.
- `characters/CharacterView.ts`: walking character from `Parts/PlayerMovement` (rigged hero sprite: steps, lean, dust, arrival hop, squash, idle sway; tune in `ANIM`). `update(pose, dt, nowMs)` with `Pose = { pos, vel, lost }` in world units. A ring in the player's colour, a name tag, and a "point at the screen" hint while `conf` = 0.
- `characters/skins.ts`: `SKINS`, `preloadSkins(scene)`, `getRig`, `skinFor(playerId)` (stable skin per player). Sprites in `packages/display/public/sprites/`; make new ones with `Parts/PlayerMovement/tools/cutout.py`.
- `render.ts`: `mapRect` (16:9 letterbox), `drawMarkers` (pixel-snapped, on top of the characters), `drawGrid`, `drawTargets`, `targetError`.

## Config (`.env`)

See `.env.example`; every value is commented there. Server-side: `PORT`, `HTTPS`, `MAX_PLAYERS`, `TICK_HZ`, `MOVE_SPEED`, `MOVE_ACCEL`, `AIM_TIMEOUT_MS`, `RECONNECT_GRACE_MS`. Sent to the pages: `AIM_HZ`, `PROCESS_WIDTH`, `FILTER_*`, `CAMERA_WIDTH`, `CAMERA_HEIGHT`, `CAMERA_FPS`, `CAMERA_EXPOSURE_COMP`, `GYRO_MAX_MS`, `ZOOM_ROI`, `ZOOM_CAMERA`, `ZOOM_TARGET`, `ZOOM_MAX`, `ROI_MARGIN`, `INTERP_DELAY_MS`, `PUBLIC_URL`. Booleans accept `on`/`off`.

## Tools

| Command | Does |
|---|---|
| `npm test` | Vitest: homography, One Euro filter, aim on synthetic perspective frames using the real detector (also with 8-16 px motion blur and far markers), detection zoom on a far-away screen in a 1080p frame, auto zoom, gyro model and fusion, character movement, game rules, interpolation. |
| `npm run typecheck` | `tsc` over all packages. |
| `npm run markers [-- --quiet 2]` | Printable SVGs in `tools/out/`. |
| `npm run load-test -- --url https://localhost:8443 --phones 20 --seconds 30` | Bots + one display client. Reports state rate, state age, gaps and lag build-up. |

Without Node on the host, run these through Docker with `tools/npm.sh`, for example `tools/npm.sh npm test`.
