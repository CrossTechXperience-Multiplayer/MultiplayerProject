# CLAUDE.md (repo root)

Multiplayer project built from independent parts that will be combined later.

- Each part lives in `Parts/<Name>/` and is self-contained: its own `CLAUDE.md`, `compose.yml`, `.env.example`, `docs/API.md`.
- Only touch the part you were asked to work on. Read its `CLAUDE.md` first.
- `main` is protected: work on a branch. Open pull requests only when the owner asks for one.

## Parts
- `Parts/Playercontrol`: phones aim at ArUco markers on a big screen; the player's character walks to the aim point. Runs lobby voting + balloon popping on the server.
- `Parts/PlayerMovement`: Phaser prototype (lobby, portals, worlds, character movement + sprites), unpacked from `hackathon-upload.zip`. Its player code now lives in Playercontrol.
