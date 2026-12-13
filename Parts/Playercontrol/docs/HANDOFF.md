# Handoff: Playercontrol (for new sessions)

Read this first, then `CLAUDE.md` (rules and architecture) and `docs/API.md` (all messages, functions and env vars). Last updated 2026-12-13.

## Owner preferences (must follow)
- **Plan first:** for new work, reply with a short plan and questions, and write code only after the owner confirms.
- **No PRs unless asked:** never open, retarget or close pull requests unless the owner asks. Work on a feature branch, commit, and push the branch.
- `main` is protected (ruleset "Protect main"): changes go in through a PR only, with no direct pushes or force pushes.
- Be concise, keep token use low, TypeScript everywhere, keep `docs/API.md` in sync.
- Don't overwrite `.env` (the owner may have local values). Only `.env.example` changes. New keys need sensible server defaults in `packages/server/src/env.ts`.
- The owner tests on an **Android** phone.

## Status
| Feature | State |
|---|---|
| Phone → aim → dot on display (1 to 20 phones) | Works. Owner tested it on a phone |
| Tracking while moving (motion blur fixes + gyro bridging) | Works well (owner test) |
| Distance (detection zoom + camera zoom) | Built and tested synthetically and in a desktop browser. **Owner phone test pending** |
| Latency defaults (speed cap, filter, 60 Hz tick, 35 ms interp) + smaller markers (0.18) + camera zoom corner fix (target 0.4, max 3, zoom in only with 4 markers) | Branch `playercontrol/latency-markers`, synthetic tests + load test pass. **Owner phone test pending** |
| Characters instead of dots: server runs `PlayerMotion`, display renders walking hero sprites with Phaser (from `Parts/PlayerMovement`); characters can't walk behind the markers (`MARKER_KEEPOUT`) | Branch `playercontrol/characters`, tests + build + browser check. **Owner phone test pending** |
| Lobby voting + balloon popping + scores (server-run, from `Parts/PlayerMovement`), placeholder display drawing, phone status line | Branch `playercontrol/games`, tests + build + browser check with fake phones. **Owner phone test pending** |
| Dreams world: plaza floor + cherry blossom bushes as obstacles; lobby offers only worlds with art (now only Dreams) | Branch `playercontrol/dreams` (from `playercontrol/games`), tests + build + browser check. **Owner phone test pending** |
| Leaderboard: finished rounds go to `Parts/PlayerPortal` (`/api/finish`) for players who came via the portal (`?portal=` signed token); phone gets a Leaderboard link | Branch `playercontrol/leaderboard` (on top of `playercontrol/games` + merged `feature/player-leaderboard-standalone`). Unit tests + e2e with a real portal (SQLite) and a socket bot pass. **Not tested on a phone / with MySQL** |
| Highscore board on the lobby floor (portal top 10, fallback "Today"); rows glow under characters, own name = hop + stars | Branch `playercontrol/highscores` (landscape-hint + leaderboard). Unit tests + browser check. **Owner test pending** |
| Crown for the round winner(s), kept through their next round (`Match.knockCrown` to take it off, it tumbles off); board hint fits; QR squares sized evenly | Branch `playercontrol/highscores`. Unit tests + browser check. **Owner test pending** |
| Gyro-first aim (`GyroFirstAim`): gyro moves the aim at once, camera corrects; camera delay re-learned while playing; Debug switch + delay slider | Branch `playercontrol/phone-dark`. Simulation tests (1–5 px vs 21–47 px camera-only). **Owner test pending (real phone: feel, overshoot, learned delay)** |
| Slow network: WebSocket only; aim only on change (max 20/s, keep-alive 0.5 s), stale aims skipped; ping max in Debug, server logs "slow network: <name> ping N ms" over `PING_WARN_MS` | Branch `playercontrol/phone-dark`. Unit tests + bot check. **Owner test pending (venue Wi-Fi)** |
| Local highscore board ("Best scores", no portal) saved to `HIGHSCORE_FILE` in the `data` volume, survives restarts | Branch `playercontrol/phone-dark`. Unit tests + restart check. Running the PlayerPortal next to the game (its database) is the next step, to be agreed with Nica |
| Phone vibration (`feel` + local ticks) and tracking-lost hints (phone + pulsing "?" bubble on the big screen) | Branch `playercontrol/phone-dark`. Unit tests; bots received their own feels; bubble seen in the browser. Fire-rune `stun` not hooked up yet. **Owner test pending (vibration on a real phone)** |
| Phone screen dark while playing ("Look at the big screen"); Debug shows the camera view | Branch `playercontrol/phone-dark`. Browser check of the layout only (no camera in the pane). **Owner test pending** |
| Leave field in the lobby (red, 3 s, phone countdown + "Thanks for playing!"); join button one-shot; "Today" board keyed by name | Branch `playercontrol/highscores`. Unit tests + browser check. **Owner test pending** |
| Real-device measurements (accuracy, range, angles, latency, 20 phones) | TODO, see `docs/REPORT.md` |

## Branches / PRs (CrossTechXperience-Multiplayer/MultiplayerProject)
- `main`: prototype + motion fixes + detection/camera zoom + latency/markers (PRs #2, #3, #4 merged; PR #1 closed as superseded). PR #5 added `hackathon-upload.zip` (now unpacked as `Parts/PlayerMovement`).
- `playercontrol/latency-markers`: merged into `main` (PR #4).
- `playercontrol/characters`: merged (PR #6).
- `playercontrol/games`: lobby voting + balloon popping, PR #9.
- `playercontrol/dreams`: Dreams world art + bush obstacles, on top of `playercontrol/games`.
- `playercontrol/landscape-hint`: dreams + sideways phone prompt + 16:9 floor, PR #10 (base `playercontrol/games`).
- `playercontrol/leaderboard`: `playercontrol/games` + merged `feature/player-leaderboard-standalone` (`Parts/PlayerPortal`) + the link between them (no PR).
- `playercontrol/highscores`: landscape-hint + leaderboard + walkable highscore board in the lobby (no PR).
- Start new work on a fresh branch from `main` (or from `playercontrol/games` until that's merged).
- `gh pr edit` fails on this repo (Projects classic deprecation). Use the REST API instead, e.g. `gh api -X PATCH repos/<owner>/<repo>/pulls/<n> -f base=main`.

## Run and test
The dev host has **no Node**. Use Docker for everything (run from `Parts/Playercontrol`):

```bash
docker compose up -d --build        # serves https://<LAN-IP>:8443/ (phone) and /display/ ; build runs typecheck + tests
tools/npm.sh npm test               # 40 Vitest tests
tools/npm.sh npx tsc -p tsconfig.json
tools/npm.sh npm run build
tools/npm.sh npm run load-test -- --phones 20 --seconds 20
```

**Browser checks without a phone (built-in browser pane):**
- The pane rejects the self-signed certificate. Run a plain-HTTP copy of the image instead: `docker run -d --rm --name pc-http -e HTTPS=off -e PORT=8080 -p 8080:8080 playercontrol-playercontrol`, then open `http://localhost:8080/`.
- **Fake camera:** on the phone page, load `/display/` in an iframe (same origin) and take its `#map` canvas. Optionally draw it small into a 1920x1080 canvas to simulate distance. Call `captureStream(30)` on it and override `navigator.mediaDevices.getUserMedia` to return that stream. Then fill in `#name`, click Join, open Debug and read `#stats`. That gives a true end-to-end test of the browser bundle, including js-aruco2.
- Stop `pc-http` afterwards.

## Leaderboard (Parts/PlayerPortal) together with Playercontrol
- Portal (Node 22.13+, no Dockerfile yet): `docker run -d --name portal -p 4310:4310 -e HOST=0.0.0.0 -e GAME_SECRET=<s> -e CONTROLLER_URL=https://<LAN-IP>:8443/ -v "$PWD/Parts/PlayerPortal":/w -w /w node:22-alpine node server.mjs` (SQLite in the folder; MySQL via `MYSQL_URL` needs `npm install` first).
- Playercontrol `.env`: `LEADERBOARD_URL=http://host.docker.internal:4310`, `LEADERBOARD_SECRET=<s>`, `LEADERBOARD_PUBLIC_URL=http://<LAN-IP>:4310`.
- Players start at the portal page, tap Play, land on the phone page with `?portal=`. Players who scan the display QR directly are not on the leaderboard.
- Small portal change made here: `/api/me` returns `gameToken`, `app.js` appends `?portal=` (plus a `flow.test.mjs` check).

## Gotchas
- **js-aruco2** exports via top-level `this`, so Vite 8 (Rolldown) sees no exports. `packages/shared/vite-plugin-aruco.ts` (`arucoCjs()`) wraps `aruco.js` and `cv.js`; both Vite configs use it.
- **Our detector:** `createDetector()` re-implements js-aruco2's `detect()` so it can retry with a larger adaptive-threshold window (`THRESHOLD_KERNELS = [3, 8]`). The custom dictionary `DICT_4X4_0_3` holds only OpenCV DICT_4X4 codes 0-3, with `MAX_HAMMING = 3`.
- **Trade-offs measured** (details in `docs/REPORT.md`):
  - A wider white border (`MARKER_QUIET` 0.07) helps at distance but breaks the 16 px blur case, so it stays at 0.04.
  - Allowing more wrong bits doesn't help with blur.
  - 2x enlargement helps only as a fallback pass.
- **Marker size vs range/blur**: both limits scale with `MARKER_SIZE` (table in `docs/REPORT.md`). Tests in `aim.test.ts` / `roi.test.ts` are set for 0.18. Changing the size means re-checking them.
- **Local `.env` overrides defaults:** new default values only apply if the owner's `.env` doesn't set those keys.
- **Synthetic tests** (`packages/shared/src/testFrames.ts`) are borderline right at the detection limits, so keep test cases a bit inside the limits. Real cameras add noise and lens blur, so check real devices before tuning.
- TypeScript 7 (native), Vite 8, Vitest 5, Express 5, Socket.IO 4.8. Types missing from lib.dom (camera zoom/exposure, rvfc) are cast locally in `camera.ts`.
- **Game drawing is a placeholder:** the team adds its own layout later. Replace `packages/display/src/gameView.ts`; rules and messages stay the same.
- **Characters:** movement speed is now `MOVE_SPEED` (px/s of the 1920x1080 map). The old `MAX_SPEED` key is ignored; remove it from your `.env`. The display's Phaser canvas and the marker overlay both letterbox to 16:9, so they line up.
- The server is bundled with esbuild into a single file. The runtime image has no `node_modules`.

## Open work / ideas (needs the owner's go)
1. Owner phone test of the zoom: compare both zooms off, detection zoom only, and both (switches in Debug). Fill in the `docs/REPORT.md` rows.
2. Measure accuracy (display key `t`), side angles, latency and 5-20 phones on Wi-Fi.
3. If FPS on slow phones is low, move detection to a Web Worker.
4. If aim accuracy at distance is poor, add subpixel corner refinement or try OpenCV.js.
5. Switch to the owner's reverse proxy: `HTTPS=off` and `PUBLIC_URL`.
6. Combine with other parts of the repo (`Parts/<Name>`). This part is self-contained.
