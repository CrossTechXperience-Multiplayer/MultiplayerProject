# Lumora player portal

For the integrated multiplayer game, use the [launch guide](../../PLAY.md). The commands below run the portal separately for development.

Standalone mobile player UI and HTTP API. Run from this directory using Node 22.13+ (tested with Node 24). For a local PowerShell demo:

```powershell
$env:SIMULATOR='1'
node server.mjs
```

Open http://127.0.0.1:4310/?room=demo. With SIMULATOR=1, Play as Guest completes a sample round and opens the results screen with a link to the leaderboard. When the team is ready to integrate, set CONTROLLER_URL to the running controller to enable direct navigation with the QR parameters. Guests receive an opaque browser-session cookie. Their identity and latest score live in server memory until registration/login, expiration, or restart. Registered progress survives restarts. Run `node --test flow.test.mjs` to verify the SQLite flow without the game.

## Database and deployment

The default SQLite file is portal.sqlite. For MySQL 8 create an empty utf8mb4 database, run `npm install` in this folder, copy .env.example to .env, set MYSQL_URL and start with `npm start`. The idempotent initial migration runs at startup. Use separate demo and production databases. Set NODE_ENV=production behind a same-origin HTTPS reverse proxy. Secure cookies require HTTPS. The simulator is disabled in production and enabled locally only with SIMULATOR=1. HOST and PORT configure the listener. Keep GAME_SECRET on trusted servers only. Use one portal process per database for this MVP.

## Handoff for the game team

For local MySQL 8 with caching_sha2_password, set MYSQL_PUBLIC_KEY_FILE to the server's trusted RSA public key (public_key.pem). To repeat the database integration test, provision a fresh disposable database, set TEST_MYSQL_URL to its connection URL, and run `node --env-file=.env --test flow.test.mjs`. The test writes fixtures and restarts its own portal process. Use a fresh database for each run. Without TEST_MYSQL_URL it uses temporary SQLite.

The existing controller joins over Socket.IO and the multiplayer server associates input with socket.id. The durable portal player ID survives reconnections. During integration, serve the portal and controller under the same HTTPS origin. Forward the joining browser's session cookie from the trusted game server to GET /api/me and bind the returned player.id and nickname to the live socket. Preserve the original QR query string across the lobby/controller handoff. The standalone app keeps that string during navigation.

After validating a round, the game server POSTs JSON to /api/finish with Authorization: Bearer GAME_SECRET. Example payload:

```json
{"matchId":"round-42","playerId":"ID returned by /api/me","world":"balloons","room":"A7","points":2450,"placement":1,"started":1797051600000}
```

When GAME_SECRET is set, GET /api/me also returns gameToken (base64url JSON {id,nickname,exp} plus a base64url HMAC-SHA256 signature with GAME_SECRET). Play appends it to CONTROLLER_URL as ?portal=, so a game server that knows GAME_SECRET can verify the player without the cookie. Parts/Playercontrol does this (see its docs/API.md, Leaderboard).

Use one match ID per round and stable room/world values across players. started is an optional UTC epoch in milliseconds. Completion time is the first accepted result's server time. Identical retries succeed, conflicting scores return 409. After acceptance, navigate the corresponding phone to the portal URL with #results. The standalone results view displays the player's latest round.

## Ranking and ownership

The current assumption is the highest single-round points per player in the period. Ties share a rank, with ascending stable player ID for display order. The board() query owns aggregation. UTC timestamps are filtered at Brussels Monday/month-start midnight. Guest previews include the current guest alongside official accounts. Registration upgrades the guest identity. Login transfers eligible results to the existing account in one transaction, retaining its original result for an overlapping match. Guest lifetime defaults to 24 hours. API traffic expires sessions and removes abandoned guest identities and their scores. Logging out of a guest session relinquishes its unclaimed results.

## Files and later integration

server.mjs handles identity, ranking, HTTP, demo data and the trusted result adapter. 001-schema.sql defines storage. public/ contains the mobile screens, CSS and local Figma portal assets. flow.test.mjs exercises the API. package.json, .env.example and .gitignore configure the standalone module.

The integrated launcher in Playercontrol/play.mjs configures the signed handoff, same-origin HTTPS gateway and automatic results navigation.
