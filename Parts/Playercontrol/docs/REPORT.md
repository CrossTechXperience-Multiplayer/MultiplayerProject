# Playercontrol prototype report

Status: built, and the owner has tested it on a real phone (tracking while moving works well). The other real-device measurements are still **TODO**.

## Measured so far (no real phone)

| What | Result | How |
|---|---|---|
| Aim accuracy, synthetic frames | < 2% of map height for all 4 markers in perspective, 1 marker zoomed in, and a portrait phone rotated 90° | `aim.test.ts`: renders the display in perspective, runs the real js-aruco2 detector, compares with the ground truth |
| Aim accuracy in the browser | aim (0.501, 0.502) vs. truth (0.5, 0.5), conf 1.00 | Phone page fed with the display canvas as a fake camera (Chrome, desktop) |
| Detection time | 3.8 ms per 640x360 frame (desktop Chrome) | Phone debug overlay |
| Server with 20 phones | 29.9 states/s, state age p95 1 ms, gaps p95 34 ms, lag build-up 0.1 ms over 20 s | `npm run load-test -- --phones 20 --seconds 20` (same machine) |
| RTT on localhost | 1 ms | Phone debug overlay |

## Motion blur (owner report: markers lost while moving, only found when still)

Cause: motion blur. js-aruco2 stops finding the marker squares once the blur is about one cell wide. Measured with synthetic sideways blur on 640 px frames (markers found out of 4):

| Setup | 0 px | 8 px | 12 px | 16 px | 20 px |
|---|---|---|---|---|---|
| Before: 36h12 (8x8 cells), size 0.20, threshold window 2 | 4 | 2 | 0 | 0 | 0 |
| 4x4 codes (6x6 cells), size 0.26 | 4 | 4 | 3 | 0 | 0 |
| + threshold windows [3, then 8 if markers missing] | 4 | 4 | 4 | 4 | 0 |

Allowing more wrong bits made no difference: blur breaks the square outline before the bits are read. Fixes in place:

1. Camera at 60 fps and -1.5 EV exposure compensation, so exposures are shorter (Android Chrome; iOS ignores exposure).
2. Coarser 4x4 markers, larger (0.26 of height; later reduced to 0.18, see Marker size), and a second, wider threshold pass.
3. Gyro bridging: while the markers are visible, the phone learns how rotation moves the aim. When they're lost, the aim keeps moving from the gyroscope for up to 1 s (crosshair turns blue).

## Distance (owner report: detection gets harder when walking far away)

Cause: the frame was shrunk to 640 px wide before detection, so far away each marker cell became about 2 px. Fix: capture at 1080p, add *detection zoom* (analyse only the area around the screen at full resolution, plus 2x enlargement when a marker is missing), and add automatic *camera zoom* (Android).

Synthetic 1080p frames, markers found per frame (detection zoom needs 2-3 frames to find the screen first):

| Screen width in frame | 14% | 12% | 10% | 8% | 7% | 6% | 5% | 4% |
|---|---|---|---|---|---|---|---|---|
| Full frame at 640 px (old way) | 4 | 3 | 0 | 0 | 0 | 0 | 0 | 0 |
| Detection zoom, after locking on | 4 | 4 | 4 | 4 | 4 | 4 | 0-2 | 1-2 |

So detection zoom roughly doubles the range (about 12% → 6% of the frame). Below about 6% a marker cell is under 3 real pixels, and only more real pixels help. That's what camera zoom adds: up to `ZOOM_MAX` (3x since the corner fix) on top, if the phone supports it.

Also tried: a wider white border (0.07) made the result steadier at distance but broke the 16 px blur case, so it stays at 0.04.

## Latency (owner report: "a bit of delay")

Estimated delay after the camera frame, before → after (new defaults):

| Stage | Before | After |
|---|---|---|
| Dot speed cap `MAX_SPEED` | 3 map heights/s: a full sweep across the screen took about 0.6 s, so the dot visibly chased the aim | 10 (about 0.18 s) |
| One Euro `FILTER_MIN_CUTOFF` | 1 Hz: about 150 ms lag on slow moves | 2 Hz: about 80 ms (a bit more jitter when holding still; slider in phone debug) |
| Send wait, average (`AIM_HZ`) | 20/s: 25 ms | 30/s: 17 ms |
| Tick wait, average (`TICK_HZ`) | 30/s: 17 ms | 60/s: 8 ms |
| Display `INTERP_DELAY_MS` | 60 ms | 35 ms (must stay above one tick, 17 ms) |

Load test, 20 phones at 30 aim/s, 60 Hz tick (local): 62 states/s, gaps p95 17 ms, no lag build-up. Phone debug now shows a `delay ≈` line. The camera's own lag (about 50-100 ms on Android) is not included and can't be changed much.

## Marker size (owner: markers are big)

Synthetic sweep (same frames as above). Blur on 640 px frames with the screen filling the frame; distance on 1080p frames with detection zoom, as screen width in the frame. Markers found out of 4 (aim error as % of map height in brackets):

| `MARKER_SIZE` (of map height) | Blur 0 / 4 / 8 / 12 / 16 / 20 px | Distance 14 / 12 / 10 / 8 / 7 / 6 / 5 / 4 % |
|---|---|---|
| 0.26 (before) | 4 4 4 4 4 0 | 4 4 4 4 4 4 4 3 |
| 0.20 | 4 4 4 4 2 0 | 4 4 4 4 4 3 0 0 |
| **0.18 (now)** | 4 4 4 3 0 0 | 4 4 4 4 4 3 0 0 |
| 0.15 | 4 4 4 2 0 0 | 4 4 4 4 3 0 0 0 |
| 0.12 | 4 4 2 0 0 0 | 4 4 4 0 0 0 0 0 |
| 0.10 | 4 4 1 0 0 0 | 4 4 3 0 0 0 0 0 |

Rule of thumb: a marker needs about 24 camera pixels (6 cells × 4 px), and it is lost once the blur is about 1 cell wide. Both limits scale with the size. In real units, with a typical phone camera at 1080p and no camera zoom: **marker side ≥ about 1.8% of the viewing distance** (3 m → 5.5 cm, 5 m → 9 cm). Camera zoom divides that by up to `ZOOM_MAX`. Aim accuracy stays under 0.5% whenever all 4 markers are found, because the 4 markers are spread over the whole screen.

Choice: 0.18 (half the area of 0.26). Range drops from about 4% to 7% of the frame (camera zoom covers part of it), and blur tolerance from 16 to 8-12 px (gyro bridging covers part of it). 0.15 works too if fast swings stay OK on the phone. Change `MARKER_SIZE` in `config/markers.ts` and rebuild.

## Camera zoom at corners (owner report: zooms in too much, especially aiming at a corner)

Cause: zoom is centred on the crosshair. With `ZOOM_TARGET` 0.65, aiming at a corner puts the far side of the screen 0.65 of the frame away from the centre, but only 0.5 fits, so 3 markers leave the view. The screen size was then extrapolated from 1 small marker, which is noisy, and could trigger even more zoom (owner screenshot: 1 marker visible, dot clearly off the crosshair).

Fix: zoom in only while all 4 markers are seen; zoom out step by step when markers have been missing for 0.7 s; target 0.4 with dead band 0.28–0.5 (all 4 markers stay in the frame at any corner up to about 0.45); `ZOOM_MAX` 4 → 3.

## To measure on real devices (TODO)

| What | How | Result |
|---|---|---|
| Aim accuracy | Display `t` (targets). Aim at each target and read the error per player | TODO |
| Jitter when holding still | Watch the dot. Tune the sliders (min cutoff, beta) in phone debug | TODO |
| Max distance | Walk back until markers drop out. Compare: both zooms off / detection zoom only / both (debug switches) | TODO |
| Fast swings | How fast can you swing before the crosshair goes blue, then red? Does the dot keep following? Compare the exposure slider at 0 vs -2 | Owner test after the blur fixes: "works very well" (dot follows while moving). Exact limits not measured yet |
| Side angle limit | Move sideways along a fixed distance and note the angle where markers drop out | TODO |
| Phone FPS / detect ms | Phone debug, for low-end and high-end phones | TODO |
| Latency, end to end | `delay ≈` line in phone debug, plus the camera lag. Optionally film phone and screen with a high-speed camera (slow-motion video) | TODO |
| 5+ / 20 phones on Wi-Fi | Real phones. Watch `state/s` (display `d`) and the RTT on each phone | TODO |
| Glare / projector | Matte settings, lights on and off | TODO |
| Is js-aruco2 good enough? | Decide after the rows above | TODO |

## Known limits / notes

- js-aruco2 corners are whole pixels (no subpixel refinement). The One Euro filter hides the jitter. If accuracy at distance is poor, try subpixel corner refinement or OpenCV.js.
- `MAX_HAMMING = 3`: the 4 codes differ by at least 7 bits (including rotations), so up to 2 wrong bits are accepted safely.
- Detection runs on the main thread. If FPS on slow phones is low, move it to a Web Worker.
- With 1 marker visible the aim is extrapolated from a small square, so errors grow the farther the crosshair is from that marker.
- Self-signed HTTPS shows a warning once per phone. The host's reverse proxy (`HTTPS=off`) removes that.
