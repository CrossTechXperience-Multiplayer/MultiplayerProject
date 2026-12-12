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
2. Coarser 4x4 markers, larger (0.26 of height), and a second, wider threshold pass.
3. Gyro bridging: while the markers are visible, the phone learns how rotation moves the aim. When they're lost, the aim keeps moving from the gyroscope for up to 1 s (crosshair turns blue).

## Distance (owner report: detection gets harder when walking far away)

Cause: the frame was shrunk to 640 px wide before detection, so far away each marker cell became about 2 px. Fix: capture at 1080p, add *detection zoom* (analyse only the area around the screen at full resolution, plus 2x enlargement when a marker is missing), and add automatic *camera zoom* (Android).

Synthetic 1080p frames, markers found per frame (detection zoom needs 2-3 frames to find the screen first):

| Screen width in frame | 14% | 12% | 10% | 8% | 7% | 6% | 5% | 4% |
|---|---|---|---|---|---|---|---|---|
| Full frame at 640 px (old way) | 4 | 3 | 0 | 0 | 0 | 0 | 0 | 0 |
| Detection zoom, after locking on | 4 | 4 | 4 | 4 | 4 | 4 | 0-2 | 1-2 |

So detection zoom roughly doubles the range (about 12% → 6% of the frame). Below about 6% a marker cell is under 3 real pixels, and only more real pixels help. That's what camera zoom adds: up to `ZOOM_MAX` (4x) on top, if the phone supports it.

Also tried: a wider white border (0.07) made the result steadier at distance but broke the 16 px blur case, so it stays at 0.04.

## To measure on real devices (TODO)

| What | How | Result |
|---|---|---|
| Aim accuracy | Display `t` (targets). Aim at each target and read the error per player | TODO |
| Jitter when holding still | Watch the dot. Tune the sliders (min cutoff, beta) in phone debug | TODO |
| Max distance | Walk back until markers drop out. Compare: both zooms off / detection zoom only / both (debug switches) | TODO |
| Fast swings | How fast can you swing before the crosshair goes blue, then red? Does the dot keep following? Compare the exposure slider at 0 vs -2 | Owner test after the blur fixes: "works very well" (dot follows while moving). Exact limits not measured yet |
| Side angle limit | Move sideways along a fixed distance and note the angle where markers drop out | TODO |
| Phone FPS / detect ms | Phone debug, for low-end and high-end phones | TODO |
| Latency, end to end | RTT (debug) + detect ms + 1 tick (33 ms) + `INTERP_DELAY_MS` (60). Optionally film phone and screen with a high-speed camera | TODO |
| 5+ / 20 phones on Wi-Fi | Real phones. Watch `state/s` (display `d`) and the RTT on each phone | TODO |
| Glare / projector | Matte settings, lights on and off | TODO |
| Is js-aruco2 good enough? | Decide after the rows above | TODO |

## Known limits / notes

- js-aruco2 corners are whole pixels (no subpixel refinement). The One Euro filter hides the jitter. If accuracy at distance is poor, try subpixel corner refinement or OpenCV.js.
- `MAX_HAMMING = 3`: the 4 codes differ by at least 7 bits (including rotations), so up to 2 wrong bits are accepted safely.
- Detection runs on the main thread. If FPS on slow phones is low, move it to a Web Worker.
- With 1 marker visible the aim is extrapolated from a small square, so errors grow the farther the crosshair is from that marker.
- Self-signed HTTPS shows a warning once per phone. The host's reverse proxy (`HTTPS=off`) removes that.
