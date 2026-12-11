# Playercontrol prototype report

Status: built and tested without real phones. The real-device rows still need measuring (marked **TODO**).

## Measured so far (no real phone)

| What | Result | How |
|---|---|---|
| Aim accuracy, synthetic frames | < 2% of map height for all 4 markers in perspective, 1 marker zoomed in, and a portrait phone rotated 90° | `aim.test.ts`: renders the display in perspective, runs the real js-aruco2 detector, compares with the ground truth |
| Aim accuracy in the browser | aim (0.501, 0.502) vs. truth (0.5, 0.5), conf 1.00 | Phone page fed with the display canvas as a fake camera (Chrome, desktop) |
| Detection time | 3.8 ms per 640x360 frame (desktop Chrome) | Phone debug overlay |
| Server with 20 phones | 29.9 states/s, state age p95 1 ms, gaps p95 34 ms, lag build-up 0.1 ms over 20 s | `npm run load-test -- --phones 20 --seconds 20` (same machine) |
| RTT on localhost | 1 ms | Phone debug overlay |

## To measure on real devices (TODO)

| What | How | Result |
|---|---|---|
| Aim accuracy | Display `t` (targets). Aim at each target and read the error per player | TODO |
| Jitter when holding still | Watch the dot. Tune the sliders (min cutoff, beta) in phone debug | TODO |
| Max distance | Walk back until markers drop out of the debug overlay. Try `PROCESS_WIDTH` 640 vs 960 | TODO |
| Side angle limit | Move sideways along a fixed distance and note the angle where markers drop out | TODO |
| Phone FPS / detect ms | Phone debug, for low-end and high-end phones | TODO |
| Latency, end to end | RTT (debug) + detect ms + 1 tick (33 ms) + `INTERP_DELAY_MS` (60). Optionally film phone and screen with a high-speed camera | TODO |
| 5+ / 20 phones on Wi-Fi | Real phones. Watch `state/s` (display `d`) and the RTT on each phone | TODO |
| Glare / projector | Matte settings, lights on and off | TODO |
| Is js-aruco2 good enough? | Decide after the rows above | TODO |

## Known limits / notes

- js-aruco2 corners are whole pixels (no subpixel refinement). The One Euro filter hides the jitter. If accuracy at distance is poor, try subpixel corner refinement or OpenCV.js.
- `MAX_HAMMING = 4`: the library default (12) accepts markers with up to 11 wrong bits, which risks false detections.
- Detection runs on the main thread. If FPS on slow phones is low, move it to a Web Worker.
- With 1 marker visible the aim is extrapolated from a small square, so errors grow the farther the crosshair is from that marker.
- Self-signed HTTPS shows a warning once per phone. The host's reverse proxy (`HTTPS=off`) removes that.
