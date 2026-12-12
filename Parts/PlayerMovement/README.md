# Lumora — Multiplayer Big-Screen Experience (CrossTechXperience hackathon)

## Brief (summary)
**Client:** Lumora, a Belgian immersive retail and leisure destination (pop culture, collectibles, gaming, storytelling). Motto: "Portal to the Multiverse". First physical store in Bruges, also present at trade shows. visitlumora.com
**Values:** Wonder, imagination, discovery, creativity, connection: "Recognition for fans, wonder for everyone."

**How might we** combine a big screen and visitors' smartphones into a surprising, easy-to-access multiplayer experience that brings Lumora's multiverse to life?

### Hard constraints
- Playable live during the hackathon weekend; one central screen or projection is the shared playfield
- Players join by scanning a QR code: no app install, no account; at least 2 players at the same time
- One well-polished game mechanic is enough; quick start, short sessions; can be extended later with new worlds or content
- Must work on a trade-show booth or in the store; follow Lumora's visual identity; **no protected franchises**

### Key challenges
- Anyone can join spontaneously, even on a first visit
- Works for non-gamers but still surprises gamers
- More than "just a game on a screen": it brings people together and sparks curiosity

### Audience
- Primary: families with kids, pop-culture, gaming and collectible fans
- Secondary: Lumora as operator, trade-show organizers, future store visitors

## Team ideas
- **Control problem:** must be easy for all ages and for non-gamers
- **Idea 1 (no joystick):** point your phone camera at the big screen and your character moves toward that spot (ArUco markers on screen let us work out where the phone is pointing)
- **Idea 2 (starred):** the whole screen is mirrored on your phone; tap a location to move there
- **General:** QR code to join a room; portals (worlds) that players vote on by standing their character on them

## Task board
| Task | Owner | Priority |
|---|---|---|
| Website / hosting (easy connect) | — | |
| Look-around control (point phone to move) | Liam | MVP |
| Character motion (fluid movement) | David | |
| Leaderboard (top scores, filter by player count) | Nichita | MVP |

## Decisions
- Control scheme is fixed: scan QR -> join the world -> point phone at ArUco markers on the big screen to move your character (inspired by Outernet London)
- Stack: JavaScript everywhere. Node.js + Socket.IO server, browser big screen, browser phone controller, js-aruco2 for marker detection on the phone
- Hosting: team's own home server with HTTPS already set up (camera access works). The reverse proxy must forward WebSocket upgrades for Socket.IO
- Deployment: Docker container on the home server, behind the existing HTTPS reverse proxy. Same container doubles as the offline fallback on a laptop at the booth
- Language: TypeScript (server + big screen + phone). Shared `shared/` folder for Socket.IO event types. Vite for the client pages, tsx for server dev, multi-stage Docker build (compile TS, then run plain JS)
- Visual style: 2D top-down with a slight angle (3/4 view, like Among Us-style perspective, but with original Lumora characters). Try 3D only if 2D is finished. Keep game logic (positions, movement) separate from rendering so a 3D renderer could swap in later

## Character, movement & environment prototype (`client/`)
Run: `cd client && npm install && npm run dev` → open http://localhost:5173

**Flow:** lobby (hub) → stand on a portal to vote → countdown (20s, or 3s if everyone agrees) → zoom through the winning portal → themed world (40s placeholder until the mini-game exists) → back to the hub with 4 new portals.

**Keys:** [B] add visitor, [X] remove, [P] open leading portal / leave world, [R] new portals, [1-0] jump to a world, [F] fullscreen, [J] fake hand jitter, [K] fake signal dropouts, [D] debug (raw vs smoothed targets, obstacle outlines)

| File | What it does |
|---|---|
| `src/game/PlayerMotion.ts` | Movement logic (no Phaser). Tuning knobs in `MOTION` |
| `src/game/OneEuroFilter.ts` | Smooths jittery pointing input |
| `src/game/obstacles.ts` | Characters collide with props and slide around them |
| `src/game/session.ts` | Players + state that survive scene changes |
| `src/game/themes.ts` | **One config per world**: sky, floor, backdrop, props, particles. Adding a world = adding an entry |
| `src/game/worlds.ts` | World names/taglines (from Lumora's shop), brand colours |
| `src/input/TargetSource.ts` | Input interface. Phone/Socket.IO input becomes one more `TargetSource` |
| `src/render/CharacterView.ts` | Placeholder character drawn in code |
| `src/render/props.ts` | Prop library drawn in code (trees, crystals, lanterns, arcade cabinets…) |
| `src/render/Environment.ts` | Sky, floor, backdrops, particles, prop scattering |
| `src/scenes/PlayScene.ts` | Shared base: players, input, movement, travel transition |
| `src/scenes/HubScene.ts` | Lobby: decor, portals, voting |
| `src/scenes/WorldScene.ts` | Themed world (mini-game goes here) |

### Character sprites (2D, from Meshy)
1. Generate a flat 2D character in Meshy text-to-image (prompts in `meshy-prompts.md`), white background, full body, arms a bit away from the body.
2. `python hackathon/tools/cutout.py <image.png> <id> <neckY> <crotchY>` removes the background and cuts it into head / body / two legs (`neckY` = row under the chin, `crotchY` = row where the legs split, both in the input image). Leave out the two numbers for a single sprite with no rig.
3. Add `{ id: '<id>', rig: true }` to `client/src/game/skins.ts`.
Animation (steps, lean, dust, arrival hop, squash, idle sway) is all code in `render/CharacterView.ts`; tune it in the `ANIM` block at the top.

## Plugging in the ArUco phone movement
**With the Playercontrol server (recommended):** `Parts/Playercontrol` already runs `PlayerMotion` on the server and draws the heroes on the display. The balloon game fits the same way:
- `client/src/game/balloons.ts` and `client/src/game/scoreboard.ts` are plain TypeScript with no Phaser, so the **server** can run them.
- Each tick, call `round.update(nowMs, players)` with the player positions the server already has (`{ id, name, pos }`).
- Send `round.balloons` and the returned pop events to the display. Draw them with `render/BalloonView.ts` (`new BalloonView(scene, balloon)`, then `.pop(event, playerColor)`).
- When the round ends, call `scoreboard.recordRound(...)` and send `scoreboard.ranking()` for the scoreboard.

**Or straight into this Phaser client (quick test):**
The game only needs to know **where on the big screen each phone is pointing**. Everything else (smoothing the shaky signal, walking speed, walking around obstacles, animation, popping balloons) is already done.

Use `client/src/input/PhoneSource.ts`:

```ts
import { joinPhonePlayer, leavePlayer } from './input/PhoneSource';

// a phone scanned the QR code and connected
const player = joinPhonePlayer('Alex');          // the character appears on the big screen

// every message from that phone (~20 per second):
// nx, ny = where it points, 0..1, (0,0) = top-left of the game, (1,1) = bottom-right
player.source.push(nx, ny);

// the phone can't see the markers right now (the character waits and shows "point at the screen")
player.source.lost();

// the phone disconnected
leavePlayer(player.id);
```

If no `push()` arrives for 300 ms, the game treats it as signal lost on its own.

**Test without a phone:** run the game (`npm.cmd run dev` in `client/`), open the browser console and type
`const p = lumora.joinPhonePlayer('Test'); p.source.push(0.3, 0.7)`. A new character walks to that spot.
