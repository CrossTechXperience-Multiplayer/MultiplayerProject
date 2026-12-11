# CLAUDE.md (Parts/Playercontrol)

Aim-to-Move prototype: phones point their camera at a big screen with 4 ArUco corner markers, compute where they aim, and a dot on the display moves there. Goal is to de-risk detection + aim math only. No game logic, scoring, auth, persistence or rooms.

## Working rules
- **Do not write code until the owner explicitly confirms the plan.**
- Be concise; keep token use low. Prefer small, reusable modules.
- TypeScript everywhere (strict mode).
- Document every exported function/message in `docs/API.md`; keep it in sync with code.
- Everything for this part stays inside `Parts/Playercontrol/`; paths below are relative to it.
- Docker Compose only (`compose.yml`, `.env`, `.env.example`). No extra reverse proxy container.
- HTTPS: camera needs it. `HTTPS=self-signed` makes the server serve HTTPS itself (dev, phones must accept the warning). `HTTPS=off` when behind the host's reverse proxy (must forward WebSocket upgrades).
- One container, one port: server delivers both built pages and Socket.IO.

## Architecture
```
Phone: camera -> js-aruco2 -> homography (all visible marker corners) -> image centre -> One Euro -> aim {x,y,conf,t} ~20/s
Server: Socket.IO, authoritative, clamps 0..1, moves player toward aim at capped speed, broadcasts state ~30/s
Display: joins room "display", draws the 4 markers itself, interpolates and renders dots, shows QR to phone page
```
- Markers: js-aruco2 dictionary `ARUCO_MIP_36h12`, IDs 0-3.
- Players type their name on the phone; server assigns a distinct colour (up to 20 players).
- Map space is normalized 0..1 on both axes. Marker corner positions live in `config/markers.ts`.
- `conf` from number of visible markers (1 low .. 4 high). No markers -> send nothing.
- Never send video over the network.

## Layout
```
compose.yml  .env.example  docs/API.md
config/markers.ts            shared marker IDs + map-space corners
packages/shared/             shared types, homography, One Euro filter (+ unit tests)
packages/server/             Node + Socket.IO
packages/controller/         phone page (Vite)
packages/display/            big screen (Vite)
tools/generate-markers/      SVG markers, same dictionary as detector, white quiet border
```

## Conventions
- Socket.IO message types defined once in `packages/shared` and imported by all packages.
- Tunables (speed, rates, filter params, grace period) come from `.env` or config, not literals.
- Math (homography, filter) must have unit tests.
