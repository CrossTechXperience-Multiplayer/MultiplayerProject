# Playercontrol API

Phone aims its camera at the display, finds the 4 ArUco markers, computes where the crosshair points on the map, and the server walks that player's character there. The server also runs the game: lobby voting on portals, then a balloon popping round, with scores.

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

**Phone screen while playing:** dark, with only "Look at the big screen 👀", the player's colour dot and name, and connection/join errors (`#dark`), so people watch the big screen. The camera and aiming keep running underneath. The small **Debug** button (bottom right) brings back the camera view, crosshair, status line and debug panel.

**Phone crosshair** (debug view): green = 4 markers, yellow = 1-3 markers, blue = markers lost and the aim is continuing from the gyroscope, red = nothing.

**Phone debug** (button bottom right): marker outlines (magenta = corner 0), analysed area (dashed: cyan = detection zoom tracking, grey = full frame/scan), camera resolution/fps/exposure/zoom, gyro + model state, aim source, analysed region, marker size in analysed pixels, screen fraction, FPS, detect time, marker IDs, conf, aim, send rate, RTT, and a `delay ≈` estimate (detect + half the send interval + RTT/2 + half a tick + `INTERP_DELAY_MS`; the camera's own lag, about 50-100 ms, is not included). Live controls: One Euro filter, detection zoom and camera zoom switches, and exposure EV (where supported, mainly Android Chrome).

**Zoom:** *Detection zoom* analyses only the area around the screen, up to full camera resolution (1080p), and tries small areas enlarged 2x when a marker is missing. While searching it scans the full frame, then smaller centre crops. *Camera zoom* (Android Chrome) zooms the real camera so the screen fills about `ZOOM_TARGET` (0.4) of the frame, up to `ZOOM_MAX` (3). It zooms in only while all 4 markers are seen, zooms out step by step when markers have been missing for 0.7 s (e.g. aiming at a corner), and after 1.5 s without the screen. Both are centred, so the crosshair and the aim math are unaffected.

## Socket.IO messages

WebSocket only (server and pages set `transports: ['websocket']`): no HTTP long-polling start, which is slow and can get stuck on weak Wi-Fi.

Types live in `packages/shared/src/types.ts`.

| Direction | Event | Payload | Notes |
|---|---|---|---|
| phone → server | `join` | `{ name, skin?, rejoinId?, portal? }` | `rejoinId` = previous `joined.id`. Reclaims the player within `RECONNECT_GRACE_MS`. Sent again on every reconnect. `skin` = character picked on the join screen (an id from `SKINS` in `shared/src/skins.ts`); missing or unknown = a default one (`skinFor(id)`). `portal` = the `?portal=` token the player portal put on the phone URL (see Leaderboard); a valid one puts this player's rounds on the leaderboard, an invalid one is ignored. |
| server → phone | `joined` | `{ id, color, name, skin }` | Name is sanitized (max 16 chars) and made unique (`Bob 2`). |
| server → phone | `joinError` | `{ reason }` | E.g. game full (`MAX_PLAYERS`). |
| phone → server | `aim` | `{ x, y, conf, t }` | Map space 0..1. `conf` = visible markers / 4, or `GYRO_CONF` (0.1) while gyro bridging. `t` = phone ms. Volatile, only while camera or gyro gives an aim, at most `AIM_HZ`/s (20) and only when the aim moved more than 0.002 or `conf` changed, plus a keep-alive every 0.5 s (`aimSend.ts`). Skipped while the previous message is still waiting to go out, so only the newest aim is sent. Server ignores invalid values and clamps to 0..1. |
| phone → server | `rtt` | `lastMs` (number or null), ack callback | Ping probe, 1/s; server acks immediately. `lastMs` = the phone's previous ping; above `PING_WARN_MS` (150) the server logs "slow network: <name> ping N ms", at most once per 10 s per phone (`ping.ts`, `SlowPings`). |
| display → server | `joinDisplay` | none | Joins room `display`. |
| server → display | `state` | `{ t, players: [{ id, name, color, skin, stunned, x, y, vx, vy, conf, leave, ax, ay }], match }` | Every tick (`TICK_HZ`), volatile (dropped rather than queued). `x, y` = the character's feet, `vx, vy` = its velocity (map space per second, drives the walk animation). `conf` = 0 when the aim is stale or the player is disconnected. `leave` = 0..1, how far the leave-field timer has run. `ax, ay` = where the phone points (raw aim, clamped 0..1, not the walk target), `null` while there is no fresh aim (stale or disconnected). `match` = `MatchState`: `phase` (`lobby` → `intro` → `countdown` → `play` → `results` → `lobby`), `timeLeft` (s; lobby: vote timer, `null` while nobody votes), `world`, `portals` (lobby: `{ world, x, y, rx, ry, votes, leading }`), `balloons` (play: `{ id, x, y, r, kind, color, points }`, round balloon, x/y = its centre, r = radius in map heights), `props` (world being played: `{ kind: 'bush', x, y, r }`, round obstacles, x/y = footprint centre, r = footprint radius in map heights; empty in the lobby), `scores` (this round, best first), `totals` (all rounds since the server started), `crowned` (who wears a crown: a round's winners, most points, ties all win, never with 0 points; they keep it through the next round they play, until that round ends, then that round decides; players who sit a round out keep theirs; `knockCrown` can take it off earlier). Positions in map space. |
| server → display | `fx` | `{ kind: 'hit', playerId, lost, x, y }` · `{ kind: 'coin', playerId, x, y }` · `{ kind: 'ignite', x, y }` | Reliable, one per event: hazard effects ("-2", "+1", fire eruption shake). Map space. |
| server → display | `pop` | `{ balloonId, playerId, kind, color, points, x, y }` | One per popped balloon, reliable (not volatile), for the effect. |
| server → phone | `status` | `{ phase, timeLeft, world, points, total, rank, players, leaving }` | Twice a second and right after `joined`. `points` = this round, `total`/`rank` = overall (rank `null` before the first round). `leaving` = whole seconds until the player leaves (on the leave field), else `null`. |
| server → phone | `left` | — | The player stood on the leave field for `LEAVE.seconds`: removed from the game. The server then disconnects the socket (no auto-reconnect); the phone stops the camera and shows "Thanks for playing!" (reload to play again). |
| server → phone | `feel` | `FeelMsg { kind: 'pop' \| 'gold' \| 'crown' \| 'uncrown' \| 'stun' }` | Something happened to this player: the phone vibrates (patterns in `haptics.ts`). Sent only to that player's own socket: pop / gold when they pop a balloon, crown / uncrown when they gain or lose the crown, stun (one heavy 400 ms buzz) when a fire rune hits them (`fx` `hit`). |
| server → display | `highscores` | `HighscoresMsg { title, source: 'portal' \| 'local', rows: { rank, name, points, playerId }[] }` | On `joinDisplay` and whenever the board changes (checked every second). Up to 10 rows; `playerId` = the game player the row belongs to when they are connected now (portal rows matched via the portal id), else null. |

## Server behaviour (`packages/server/src/game.ts`, class `Game`)

| Method | Does |
|---|---|
| `join(socketId, msg, now)` | New player (centre, next free colour of 20), or reattach via `rejoinId`. Returns `JoinedMsg` or `JoinErrorMsg`. |
| `aim(socketId, msg, now)` | Validate + clamp, set target. Returns false if ignored. |
| `disconnect(socketId, now)` | Keep the player for the grace period. |
| `step(dt, now)` | Walk each character toward its aim with `PlayerMotion` (ease in/out, stop dead zone, crowd separation, inside `WALK_BOUNDS`, never in `MARKER_KEEPOUT`). Stops a character when its aim is stale. Removes players whose grace period has expired. |
| `snapshot(now)` | `StateMsg` for the display. |
| `takePops()` | Pops since the last call (as `PopMsg`), sent to the display each tick. |
| `feel(playerId, kind)`, `crownFeels(before)`, `takeFeels()` (call `takeFx()` first: a hit queues `stun`) | Queue a vibration for a connected player's phone; queue crown / uncrown for players whose crown changed since `before` (a set of ids; `step` does this around the match, call it after anything else that may knock a crown); drain the queue (`index.ts` emits `feel` to each socket every tick). |
| `statusFor(socketId)`, `playerSockets()` | Phone summary for a socket; sockets of connected players. |
| `sanitizeName(raw)` | Strip control chars, trim, max 16, default `Player`. |
| `GameOptions.verifyPortal(token, now)`, `GameOptions.onRound(result, portalIds)` | Optional hooks (set in `index.ts` from `leaderboard.ts`): the first turns a `join.portal` token into a portal player id (kept on the player, also on rejoin); the second runs after every round with game id → portal id for the players who have one. |

**Leave field** (`LEAVE`, `onLeaveField(feet)` in `shared/src/leave.ts`): a red field on the lobby floor at the left edge, centred between the two left markers (x 42, y 442, 196 x 196 world px: the biggest square that fits in the walkable area there; clear of the markers, spawn and portal, tested). Lobby only: a connected player whose feet stay on it for `LEAVE.seconds` (3) is removed like a player whose grace period ran out (colour freed, scores forgotten). Stepping off resets the timer. `Game.takeLeft()` = socket ids to send `left` to, then disconnect (`index.ts`).

## Game rules (`packages/server/src/match/`, pure, tested; from `Parts/PlayerMovement`)

| Export | Does |
|---|---|
| `Match(rnd?)` (`match.ts`) | Phase machine, run inside `Game.step`: `step(dt, now, players) → PopEvent[]`, `state() → MatchState`, `status(playerId, playerCount) → StatusMsg`, `removePlayer(id)`, `scoreboard`, `onRoundEnd(result)` (optional callback after each round, after the scoreboard). `roundWinners(scores)` = a round's winners. `knockCrown(playerId) → boolean` takes a crown off (for later abilities, e.g. getting hit); also when a player leaves for good. Lobby until a portal opens, then `intro` (`MATCH.introS` 1.2 s), `countdown` (3 s), `play` (`BALLOON.roundSeconds` 45 s), `results` (8 s), back to a lobby with 4 new portals. Characters are regrouped at `MATCH.spawn` (below the portals, above the QR code) when the lobby and the intro start. Only connected players vote and pop. |
| `VoteRound(rnd?, playable?)`, `VOTE`, `PAD` (`lobby.ts`) | Up to 4 random portals from the worlds in `playable` (default `PLAYABLE`: worlds with art, now only Dreams), centred on a row (pad centres y 560, 400 apart). Feet within `padR` (110, on the floor) = a vote. `update(dt, feet) → WorldInfo \| null`: the 20 s timer runs only while someone votes, drops to 3 s when everyone is on the same portal; most votes wins, ties random. |
| `BalloonRound(area, rnd?)`, `BALLOON` (`balloons.ts`) | `start(now, players)`, `update(now, players) → PopEvent[]`, `ranking()`, `balloons`, `pops`, `scores`. Round balloons (`radius` 34; the sprite's string is decoration, only the body counts) float at body height and pop as soon as a character's body touches one: `touches(feet, centre, margin)` = circle vs body box (`body`: 56 wide, 120 tall above the feet), so nobody can stand behind or in front of a balloon. `target(n)` = 4..12 balloons up at once, one spawn per 550 ms, 10% gold (3 points, else 1; plain colours in `colors`, no yellow so they never look gold). Each balloon spawns `hover` (62) above a spot where a character can stand (inside `WALK_BOUNDS`, outside the marker keep-out zones), so every balloon is reachable; apart from other balloons and players. |
| `LAYOUTS`, `PLAYABLE`, `Prop` (`layouts.ts`) | Per world: `props` = round obstacles (`{ kind: 'bush', x, y, r }`, world units). Dreams: 7 cherry blossom bushes (r 70). Only worlds in `LAYOUTS` are offered in the lobby. Adding a world = an entry here + its images in `packages/display/public/worlds/<id>/` + an entry in the display's `worldView.ts`. During a round `Match.props()` returns them; `Game` sets them as every character's `obstacles`, and balloons keep `BALLOON.propGap` (70) from them. |
| `Scoreboard` (`scoreboard.ts`) | `recordRound(result, colors)`, `ranking()` (total, then wins, then pops), `remove(id)`, `history` (every round with every pop). In memory only (lost on restart); the persistent leaderboard is `Parts/PlayerPortal`, see below. `RoundResult` = `{ game, worldId, endedAt, startedAt?, scores, pops }`. |
| `WORLDS` (`worlds.ts`) | The 10 Lumora worlds: `{ id, name, tagline, color }`. |

## Leaderboard (`packages/server/src/leaderboard.ts`, link to `Parts/PlayerPortal`)

Off unless `LEADERBOARD_URL` and `LEADERBOARD_SECRET` are set. Flow:
1. The player opens the portal (`Parts/PlayerPortal`, its `CONTROLLER_URL` = this phone page), plays as guest or logs in, taps Play.
2. The portal redirects to the phone page with `?portal=<token>`: `base64url(JSON {id, nickname, exp}) + "." + base64url(HMAC-SHA256(GAME_SECRET, first part))`. The phone prefills the name with the nickname and sends the token in `join`.
3. The server verifies the token with `LEADERBOARD_SECRET` (= the portal's `GAME_SECRET`) and keeps the portal player id.
4. After each round, one `POST {LEADERBOARD_URL}/api/finish` per portal player (`Authorization: Bearer <secret>`), body `{ matchId, playerId, world, room, points, placement, started }`. `matchId` = `pc-<endedAt>-<random>` (one per round), `world` = the world id, `room` = `LEADERBOARD_ROOM`, `placement` = 1 + players with more points (ties share). Fire-and-forget with a `LEADERBOARD_TIMEOUT_MS` timeout, no retries; one log line per round (`leaderboard pc-…: 2/3 sent, 1 without portal`). The game never waits for it.

Players who joined without the portal play normally and stay off the leaderboard. The phone shows a "Leaderboard" link (new tab) when `LEADERBOARD_PUBLIC_URL` is set: `#results` for portal players, `#board` otherwise.

| Export | Does |
|---|---|
| `verifyPortalToken(token, secret, now)` | `{ id, nickname }` or null (missing, forged, expired, malformed). |
| `roundEntries(result, portalIds, matchId, room)` | `FinishBody[]` for the players with a portal id. |
| `createLeaderboard(opts, fetch?, log?)` | `{ enabled, verify(token, now), submit(result, portalIds) }`. `submit` never rejects. |

## Highscore board (`packages/server/src/highscores.ts`)

The lobby board. With `LEADERBOARD_URL` set it shows the portal's `GET /api/leaderboard?period=<HIGHSCORE_PERIOD>` (best single round per registered player, top 10), re-read every `HIGHSCORE_REFRESH_MS` (15 s) and right after a round's results were sent. Without a portal, or while it can't be reached, it shows this server's own best round per player name (`title` "Best scores", 0-point rounds left out; saved to `HIGHSCORE_FILE`, default `/app/data/highscores.json` in the Docker volume `data`, after every round that changes it, and read back on start, so restarts and rebuilds keep it; delete the file to reset; a missing or broken file = start empty; keyed by name, case-insensitive, so a phone that reloads and gets a new id keeps one row), so QR players appear too. One log line when it switches between the two.

| Export | Does |
|---|---|
| `Highscores(opts, fetch?, log?)` | `recordRound(result)` (local best), `refresh()` (never rejects), `message(identities) → HighscoresMsg`, `usesPortal`. |
| `portalRows(rows, identities)` | Portal rows → board rows; ties share a rank; top 10. |
| `parsePeriod(raw)` | `weekly` (default) \| `monthly` \| `all-time`. |

`Game.identities()` = connected players' `{ id, name, portalId }`.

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
| `GyroFirstAim(opts)` | Gyro-first aim (`GYRO_FIRST=on`, default). `gyro(t, rot)` per gyro sample (keeps ~0.6 s of cumulative rotation), `camera(nowMs, cameraAim \| null, gyroAvailable)` per frame, `aim(nowMs) → FusedAim \| null`. The gyro moves the aim at every sample; a camera aim is treated as `latencyMs` old and compared with the gyro aim at that moment: the error blends in over `blendMs` (150), or snaps when > `snap` (0.1). Snapped frames teach nothing. The camera keeps teaching its own `GyroAimModel`; with `autoLatency` it also re-learns `latencyMs` (the delay 0..150 ms that best explains camera moves by gyro rotation; slow running average). No gyro or model not ready = plain camera aim (`fused` false). Without markers it continues from the gyro (`source: 'gyro'`, `GYRO_CONF`) for at most `maxMs`. Simulated: 1–5 px off vs 21–47 px for the delayed camera (50–110 ms camera delay). `GYRO_FIRST` holds `autoLatency`, `blendMs`, `snap`. |
| `AimFusion(maxMs)` | `step(nowMs, cameraAim \| null, rot \| null) → FusedAim \| null`. Camera aims pass through and teach the model. When markers are lost: last camera aim + predicted motion, `source: 'gyro'`, `conf = GYRO_CONF`, for at most `maxMs`. |
| `PlayerMotion(x, y, params?)` (also `teleport(x, y)`), `separation(m, all)`, `MOTION`, `WALK_THRESHOLD`, `WALK_BOUNDS`, `WORLD_W`, `WORLD_H`, `VIEW` (`motion.ts`) | Character movement from `Parts/PlayerMovement`, in world units (1 = 1 px of the 1920x1080 map). `setTarget(x, y, bounds?)` (clamped into bounds and pushed out of `keepout`), `halt()`, `update(dt, push, bounds)`, `pos`, `vel`, `speed`, `keepout` (areas it slides along instead of entering), `obstacles` (`FloorCircle[]`: round obstacles it walks around; when it presses straight into one it steers round on the side of its target). "Arrive" steering up to `maxSpeed` (`MOVE_SPEED`, 380/s), easing with `acceleration` (`MOVE_ACCEL`, 9), dead zone `arriveRadius`/`restartRadius` against twitching. `separation` pushes characters within 64 apart. No filter inside: the phone already smooths the aim. |
| `FloorCircle`, `pushOutOfCircles(p, circles)` (`motion.ts`) | Round obstacle on the floor (`{ x, y, r }`, radius r on the floor = ellipse r wide, r·squash tall on screen). `pushOutOfCircles` moves a point to the nearest edge and returns the outward normal (floor space), or `null`. |
| `MARKER_KEEPOUT`, `CHARACTER_BOX`, `pushOutside(p, keepout, bounds)` (`motion.ts`) | Areas around the 4 markers (incl. quiet zone) where feet may not go, grown by the character's on-screen size (`CHARACTER_BOX`: ring half-width 48, 16 below the feet, sprite + name 160 above), so no character is ever hidden under a marker. Aiming at a marker sends the character to the nearest free spot. `pushOutside` moves a point to the nearest edge that is still inside bounds and returns the pushed axis. Change `CHARACTER_BOX` if the sprite size in `CharacterView` (`SPRITE_H`) changes. |
| `OneEuroFilter`, `OneEuro2D` | One Euro smoothing: `filter(v, tSeconds)`, `setParams()`, `reset()`. |
| `arucoCjs()` (`vite-plugin-aruco.ts`) | Vite plugin that wraps js-aruco2 (which exports via top-level `this`) so the browser bundle works. |

## Phone (`packages/controller/src`)
- `aimSend.ts`: `AimSender.take(aim, now)` = send this aim now? (max `hz`/s, only after a move > `minMove` or a `conf` change, else a keep-alive every `keepAliveMs`; `AIM_SEND`). `PingStats` keeps the last 10 pings: `last`, `max`. The Debug panel shows `sent N/s  skipped N/s  ping X (max Y last 10 s)`.
- `haptics.ts`: vibration (`navigator.vibrate`, Android Chrome; iPhones ignore it). `PATTERNS` per `BuzzKind` (pop 70 ms, gold 3 strong pulses; shorter than ~50 ms is barely felt) (the `feel` kinds plus `tick`, `go`, `lost`), `buzz(kind)`, `setHaptics(on)` (the "vibration" switch in the debug panel). `statusBuzz(prev, next)` = a buzz from the phone's own `status`: a tick per countdown second, "go" when play starts, a tick per second on the leave field. `LostTracking.update(hasAim, now)` reports 'lost' after 400 ms without aim (the gyro already bridges short gaps) and 'found' at once; on 'lost' the phone buzzes softly and the dark screen's hint turns orange: "📷 Point at the big screen" (also before the first aim).
- On the leave field the game line reads "Leaving in 3… step off the red field to stay"; on `left` the camera stops and `#bye` shows "Thanks for playing!".
- Join is one-shot: the first tap disables the button and later taps are ignored (re-enabled only if the camera fails), so spamming Join can't create several players.

- `camera.ts`: `startCamera(video, { width, height, frameRate, exposureComp })` opens the rear camera (ideal `CAMERA_WIDTH`x`CAMERA_HEIGHT`@`CAMERA_FPS`). It applies negative exposure compensation where supported, because a shorter exposure means less motion blur. Returns `Camera { exposureRange, setExposure(ev), zoomRange, zoom, setZoom(z), describe() }`. `onEachFrame(video, fn)` uses `requestVideoFrameCallback`.
- `motion.ts`: `requestMotionPermission()` (iOS needs it inside the Join tap) and `GyroIntegrator` (`start()`, `take()` = rotation in radians since the last call, `null` if no gyro events for 200 ms). Rotations are turned into screen axes with `toScreenAxes(rot, screen.orientation.angle)`, because the camera image rotates with the page; so the learned gyro mapping stays valid when the phone is turned.
- `orientation.ts`: after Join, `showLandscapeHint(el)` shows the full-screen `#turn` prompt ("Turn your phone sideways", animated phone icon) while the page is portrait (`matchMedia('(orientation: portrait)')`, else window size) and hides it at once in landscape. It also hides while the phone is physically held sideways (`heldSideways(gx, gy, prev)` on devicemotion gravity, with hysteresis), which covers Android's rotation lock. The prompt ignores taps and tracking keeps running underneath. `tryLockLandscape()` calls `screen.orientation.lock('landscape')` and ignores errors: it only works in fullscreen or an installed web app, and the page does not force fullscreen (camera/iOS permission flow).
- `tracker.ts`: `new AimTracker(processWidth, filter, { maxMs, first, latencyMs }, roiMargin)`; `gyroSample(t, rot)` feeds `GyroFirstAim` from every gyro event (`GyroIntegrator.onSample`); `current(nowMs)` = the aim to use now (gyro-first when fused, else the filtered frame aim); `gyroFirstOn` switches it. `main.ts` sends/uses the aim on every camera frame and every gyro sample. Debug panel: "gyro first" switch, camera delay slider (moving it turns "auto" off) and a status line (active / camera only, delay).
- `tracker.ts`: `AimTracker.process(video, nowMs, rot)` detects with `RoiDetector` (canvas `drawImage` crop), computes the aim, fuses it with the gyro (`AimFusion`), filters it, and resets the filter after the aim has been lost for 500 ms. Also returns the analysed region, the screen fraction and marker count (used by `AutoZoom` in `main.ts`) and the marker size in pixels.
- `overlay.ts`: `drawOverlay(canvas, result)` draws the debug marker outlines.
- `main.ts` also shows one game line under the status bar from `status` (phase, timer, own points, overall rank).

## Display (`packages/display/src`)

- `interp.ts`: `Interpolator` renders `INTERP_DELAY_MS` behind the newest state using server timestamps, and never extrapolates.
- `main.ts`: a Phaser game (1920x1080, letterboxed to 16:9) with `StageScene`, plus a 2D overlay canvas (device resolution) for markers, grid and targets, and the HTML QR code and info line. The QR image is sized to ~18% of the screen height but a whole number of device pixels per square (`sizeQr`, on load and resize), so all squares look the same.
- `stage.ts`: `StageScene({ players, match, takePops, takeHighscores })` draws the floor, one `CharacterView` per player from the interpolated state (they pop in on join and out on leave; crown from `match.crowned`), the match through `GameView` and the lobby board through `HighscoreView`.
- `gameView.ts`: **placeholder** match rendering, meant to be replaced by the real layout: portals (`portalView.ts`: gold arch with a glow in the world's colour on a coloured pad, name + tagline above, vote count below; brighter while voted for, pulsing when leading), balloons (round, no rope), pop effect, timer/phase line, results board. `update(matchState)`, `pop(popMsg)`. The QR code shows only in the lobby (`main.ts`).
- `highscoreView.ts`: the highscore board lying on the lobby floor right of the portal (`BOARD`: x 1190, y 250, 400 wide, header + 10 rows of 54 px; clear of the marker keep-outs, tested). Drawn under the characters so they walk over it. The row under a character's feet glows in that player's colour; names of connected players show in their colour; standing on your own row makes the character `celebrate()` (big hop) with a star burst, every 1.6 s while you stay. `rowAt(x, y)` = row under a point. Hidden outside the lobby.
- `pointerView.ts`: Wii-style pointers: a ring with a dot and the name in the player's colour at `ax, ay` (smoothed, fades out without aim), in every phase, under the markers. A flat arrow on the floor at the character's feet points at it (direction on the floor, drawn squashed; longer the further away, 22..90 px), with a dashed line from its tip to the ring whose dashes flow toward the pointer; both fade out within ~70..160 px of it.
- `leaveView.ts`: the red leave field (hazard stripes, exit door, "LEAVE", "stand here 3 s") in the lobby; while a character's `leave` > 0 a red ring fills around its feet and the seconds left count down above its head.
- `balloonView.ts`: balloon sprites in `public/sprites/balloons/` (cut from the team's sheets): `shape_0..3` plain white balloons tinted to the balloon colour (shape = id % 4, plus a glossy shine), `gold_0..5` the gold (+3) balloon, `white_0..5` the pop sequence for plain balloons (tinted). Anchor = centre of the round body, scaled so the body = the hitbox circle. `preloadBalloons(scene)`, `makeBalloon(...)` (pops in, bobs and sways), `destroyBalloon(...)`, `playPop(...)`: squish, crack, burst, pieces (65 ms each, time-based), then the string falls and fades. The ring effect is gone; "+points" still floats up.
- `worldView.ts`: art per world (`ART`: floor image + one sprite per prop kind, in `public/worlds/<id>/`), `preloadWorlds(scene)`, `WorldView.update(matchState)`: during a round it covers the map with the world's floor (16:9 image, e.g. Dreams 1536x864; other shapes are cropped) and stands a sprite on each prop footprint (depth = footprint centre, so characters behind a bush are hidden by it). Nothing in the lobby.
- `characters/CharacterView.ts`: walking character from `Parts/PlayerMovement` (rigged hero sprite: steps, lean, dust, arrival hop, squash, idle sway; tune in `ANIM`). `update(pose, dt, nowMs)` with `Pose = { pos, vel, lost }` in world units. A ring in the player's colour, a name tag, and a pulsing "?  aim at the screen" bubble over the head while `conf` = 0 (no fresh aim, or disconnected). `celebrate()` = a big hop (highscore board). `setCrown(on)` = the round winner's gold crown on the head (pops in with stars, moves with the body; the name moves up over it). Off = it tumbles off: arcs sideways spinning, bounces on the floor, fades.
- `characters/skins.ts`: `SKINS`, `preloadSkins(scene)`, `getRig`, `skinFor(playerId)` (stable skin per player). Sprites in `packages/display/public/sprites/`; make new ones with `Parts/PlayerMovement/tools/cutout.py`.
- `render.ts`: `mapRect` (16:9 letterbox), `drawMarkers` (pixel-snapped, on top of the characters), `drawGrid`, `drawTargets`, `targetError`.

## Config (`.env`)

See `.env.example`; every value is commented there. Server-side: `PORT`, `HTTPS`, `MAX_PLAYERS`, `TICK_HZ`, `PING_WARN_MS`, `MOVE_SPEED`, `MOVE_ACCEL`, `AIM_TIMEOUT_MS`, `RECONNECT_GRACE_MS`. Sent to the pages: `AIM_HZ`, `PROCESS_WIDTH`, `FILTER_*`, `CAMERA_WIDTH`, `CAMERA_HEIGHT`, `CAMERA_FPS`, `CAMERA_EXPOSURE_COMP`, `GYRO_MAX_MS`, `GYRO_FIRST`, `CAMERA_LATENCY_MS`, `ZOOM_ROI`, `ZOOM_CAMERA`, `ZOOM_TARGET`, `ZOOM_MAX`, `ROI_MARGIN`, `INTERP_DELAY_MS`, `PUBLIC_URL`, `LEADERBOARD_PUBLIC_URL` (as `leaderboardUrl`). Leaderboard (server only): `LEADERBOARD_URL`, `LEADERBOARD_SECRET`, `LEADERBOARD_ROOM`, `LEADERBOARD_TIMEOUT_MS`. Highscore board: `HIGHSCORE_PERIOD`, `HIGHSCORE_REFRESH_MS`. Booleans accept `on`/`off`.

## Tools

| Command | Does |
|---|---|
| `npm test` | Vitest: homography, One Euro filter, aim on synthetic perspective frames using the real detector (also with 8-16 px motion blur and far markers), detection zoom on a far-away screen in a 1080p frame, auto zoom, gyro model and fusion, character movement, game rules, voting, balloons, scoreboard, full match cycle, interpolation, leaderboard token + posting (fake fetch). |
| `npm run typecheck` | `tsc` over all packages. |
| `npm run markers [-- --quiet 2]` | Printable SVGs in `tools/out/`. |
| `npm run load-test -- --url https://localhost:8443 --phones 20 --seconds 30` | Bots + one display client. Reports state rate, state age, gaps and lag build-up. |

Without Node on the host, run these through Docker with `tools/npm.sh`, for example `tools/npm.sh npm test`.
