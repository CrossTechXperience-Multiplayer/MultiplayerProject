# Lumora · Balloon Pop

Run the combined game from this repository's root with Node 24 and npm. The shared screen, phone entry and camera use the same HTTPS address. The launcher starts the portal privately on loopback and generates a shared secret for this run. The score simulator is always disabled.

## Install and build

```powershell
npm ci --prefix Parts/PlayerPortal
cd Parts/Playercontrol
npm ci
npm run build
cd ../..
```

For MySQL 8 create an empty database named `lumora_live` and give the portal user SELECT, INSERT, UPDATE, DELETE, CREATE and REFERENCES on that database. Set MYSQL_URL in Parts/PlayerPortal/.env and GAME_DATABASE to the chosen database name. The integrated portal uses GAME_DATABASE in preference to the database in MYSQL_URL, so the preview and live scores can be kept separate. With local caching_sha2_password set MYSQL_PUBLIC_KEY_FILE to the trusted server public_key.pem path. Keep passwords in .env only. Without MYSQL_URL the game uses a persistent game.sqlite file.

## Run

```powershell
node Parts/Playercontrol/play.mjs
```

Open the **WiFi or Ethernet** display URL printed by the launcher on the projector computer. Localhost would make the QR point to each phone itself. Use the same LAN for the computer and phones, with client-to-client traffic and TCP 8443 allowed. Press F for fullscreen, click Enable sound on the display, and keep the four corner markers visible.

The server generates a local certificate in Parts/Playercontrol/certs on first launch. Phones must trust HTTPS for the camera. For the venue, supply a trusted key.pem and cert.pem for the display hostname and open that hostname on the projector. Use the same hostname across the journey. Stop the launcher with Ctrl+C.

## Check a round

1. Scan the shared QR on two phones. Enter a name and tap Play as Guest to start the camera directly. Signed-in players tap Enable camera & join. Grant camera permission and hold the phone sideways with the full display in frame.
2. Aim at the Dreams portal. With everyone on the pad the vote takes three seconds. Listen for the portal cue and countdown. Walk into balloons during the 45-second round. Ordinary balloons award one point, gold balloons three. Points chime on collection.
3. Check that the phones open the results shown by the referee. Guest results are provisional. Register or log in on one phone and verify its score on the lobby board after a few seconds. Leave the other guest unclaimed and confirm it stays off the board.
4. Weekly and monthly cutoffs use Brussels time. Each account contributes its best single round per period. Equal points share a rank, e.g. 1, 1, 3. Stable player IDs order tied entries inside the ten visible slots.
5. To join the next round, scan the lobby QR again. Signed-in accounts save automatically. Unsaved guest results are temporary and starting another guest session replaces the previous result.

Run `npm test` and `npm run typecheck` inside Parts/Playercontrol. Run `node --test flow.test.mjs` inside Parts/PlayerPortal for the SQLite flow. For MySQL use a fresh disposable TEST_MYSQL_URL with `node --env-file=.env --test flow.test.mjs`.

## Shared-display audio and art

The supplied WAVs are stored under packages/display/public/audio in Playercontrol. Lobby loop by rhodesmas (323545), portal by cvltiv8r (812623), countdown by leonardmedianl (627798), balloon pop by omolemomakete (492182, also pitched down for footsteps), points by philip_berger (693840), fanfare by humanoide9000 (505426) and celebration by funwithsound (369252). Balloon sheets come from the team's assets/meshy-art branch, with the white background removed from the normal burst.
