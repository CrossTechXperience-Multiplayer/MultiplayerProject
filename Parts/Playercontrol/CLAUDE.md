# CLAUDE.md (Parts/Playercontrol)

Aim-to-Move prototype: phones point their camera at a big screen with 4 ArUco corner markers, compute where they aim, and the player's character on the display walks there (character code from `Parts/PlayerMovement`). The server also runs the game from `Parts/PlayerMovement`: lobby voting on portals, then balloon popping, with in-memory scores. Display drawing of the game is a placeholder (`packages/display/src/gameView.ts`) for the team's own layout. No auth, persistence (leaderboard comes later) or rooms.

**New session? Read `docs/HANDOFF.md` first** (status, branches, how to run/test, gotchas, open work).

## Working rules
- **For new work: reply with a plan + questions first, write code only after the owner confirms.**
- **Never open, retarget or close pull requests unless the owner asks.** Work on a feature branch.
- Be concise; keep token use low. Prefer small, reusable modules.
- TypeScript everywhere (strict mode).
- Document every exported function/message in `docs/API.md`; keep it in sync with code.
- Everything for this part stays inside `Parts/Playercontrol/`; paths below are relative to it.
- Docker Compose only (`compose.yml`, `.env`, `.env.example`). No extra reverse proxy container.
- HTTPS: camera needs it. `HTTPS=self-signed` makes the server serve HTTPS itself (dev, phones must accept the warning). `HTTPS=off` when behind the host's reverse proxy (must forward WebSocket upgrades).
- One container, one port: server delivers both built pages and Socket.IO.

## Architecture
```
Phone: camera 1080p -> detection zoom (RoiDetector) -> js-aruco2 -> homography (all visible marker corners) -> image centre -> gyro fusion -> One Euro -> aim {x,y,conf,t} ~20/s
Server: Socket.IO, authoritative, clamps 0..1, walks each character toward its aim (PlayerMotion), runs the match (vote -> balloons -> results), broadcasts state ~60/s, pop events, phone status 2/s
Display: joins room "display", Phaser renders animated characters from the interpolated state, 2D overlay draws the 4 markers, shows QR to phone page
```
- Markers: OpenCV DICT_4X4 codes 0-3 (custom js-aruco2 dictionary `DICT_4X4_0_3`, chosen for motion-blur tolerance).
- Zoom: detection zoom (analyse only the area around the screen at full res) + automatic camera zoom (`AutoZoom`, Android).
- Gyro first (`GYRO_FIRST`): the gyro moves the aim at every sample; camera frames (treated as `CAMERA_LATENCY_MS` old, re-learned while playing) correct drift and keep teaching the rotation -> aim mapping. Continues from the gyro for up to `GYRO_MAX_MS` when markers are lost. Off = old camera aim with gyro bridging.
- Players type their name on the phone; server assigns a distinct colour (up to 20 players).
- Map space is normalized 0..1 on both axes. Marker corner positions live in `config/markers.ts`.
- `conf` from number of visible markers (1 low .. 4 high). No markers -> send nothing.
- Never send video over the network.

## Layout
```
compose.yml  Dockerfile  .env.example
docs/API.md                  all messages, functions, env vars, commands
docs/REPORT.md               measurements + open real-device tests
docs/HANDOFF.md              status + handoff for new sessions
config/markers.ts            marker IDs + map-space corners
packages/shared/             types, homography, One Euro, motion (PlayerMotion), aruco wrapper, aim, roi (detection zoom), zoom, gyro (+ tests; testFrames.ts = synthetic frames), vite plugin for js-aruco2
packages/server/             Node + Express + Socket.IO, Game class + match/ (vote, balloons, scoreboard; pure, tested)
packages/controller/         phone page (Vite) at /
packages/display/            big screen (Vite, Phaser + Canvas overlay) at /display/; characters/ + public/sprites/
tools/                       generate-markers.ts (SVGs), load-test.ts (bots), npm.sh (npm in Docker)
```

## Conventions
- Socket.IO message types defined once in `packages/shared` and imported by all packages.
- Tunables (speed, rates, filter params, grace period) come from `.env` or config, not literals.
- Math (homography, filter) must have unit tests.
- No Node on the dev host: run npm via `tools/npm.sh <cmd>` (Docker). The Docker build runs typecheck + tests.
- js-aruco2 exports via top-level `this`: browser builds need `arucoCjs()` from `packages/shared/vite-plugin-aruco.ts`.
