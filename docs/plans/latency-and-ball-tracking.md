# Latency Reduction & Ball Tracking Improvements

Drafted 2026-12-19 from a codebase review covering `ios/PuckTracker/Sources/`, `shared/`, `game/server/ws-plugin.ts`, and `game/src/`.
Related: [stickhandle-count-mode.md](stickhandle-count-mode.md) (flags WebSocket coalescing risk for zone crossings), [runner-in-lane-touch-points.md](runner-in-lane-touch-points.md) (phone-side `TouchCounter`).

## Context

End-to-end responsiveness and tracking reliability during fast stickhandling, lane cuts, and penalty shots are limited by avoidable thread hops, per-frame allocations, unconstrained camera exposure, strict single-tier detection thresholds, and transport coalescing that can drop state-changing samples on Wi-Fi stalls.

This plan groups the work into five phased, independently shippable changes ordered by payoff and risk.

## Current State (verified 2026-12-19)

| Piece | Today | Where |
|---|---|---|
| Camera capture | `1280×720` `32BGRA`, negotiates `[60, 30]` fps, `.continuousAutoFocus` and `.continuousAutoExposure` unlocked, silent `didDrop` | `ios/PuckTracker/Sources/CameraManager.swift:94-98,136-150,214-219` |
| Detector pipeline | `BallDetector.publish()` hops to `DispatchQueue.main.async`, mutates 6 `@Published` properties, then calls `onPositionUpdate` (classifies + encodes + sends) | `ios/PuckTracker/Sources/BallDetector.swift:44-59,138-159` |
| Core detection | Reallocates `mask`, `light`, `queue`, and `candidates` every frame; floating-point HSV per pixel; `darkPuck` reads outside `surfaceSpans`; coarse `step = 4` centroid at 720p; strict single-tier thresholds; 2-frame reacquisition after `>0.3s` miss | `ios/PuckTracker/Sources/BallTrackingCore.swift:53-187` |
| Classifier & touches | `peakDeadBand = 0.002` (below `OneEuro` `0.004` floor); every micro-reversal enters `extrema`; single frame `<= 0.1` calls `touchCounter.breakSequence()` and resets direction | `ios/PuckTracker/Sources/PositionClassifier.swift:24,107-118,203-206` |
| WebSocket send | Single `sendInFlight` flag, completion hops to `main`, replaces `latestUnsent`, drops queued samples older than 50 ms (`detectDoneTs`); always includes `debugTiming` | `ios/PuckTracker/Sources/WebSocketManager.swift:87-112`, `ios/PuckTracker/Sources/TrackingPipeline.swift:54-76` |
| WS relay | Decodes `data.toString()` on every frame even when not recording; `RECORD_TRACKING=1` already writes `.ndjson` | `game/server/ws-plugin.ts:34-59` |
| Settings reset bug | `resetCalibration()` clears `UserDefaults` without calling `positionClassifier.resetCalibration()` | `ios/PuckTracker/Sources/SettingsView.swift:145-153` |
| Browser validation | `isTrackingInput()` runs twice per message | `game/src/tracker-connection.ts:50`, `game/src/input.ts:132` |
| Browser Kalman | Updated and predicted every frame in runner mode, but `state.rawX`/`rawY` are never read in runner mode (skipped in `calibrating` and `stickhandle`; bypassed in `penalty`) | `game/src/input.ts:185-199,289-330`, `game/src/game-runtime.ts:46` |
| Visual lane slide | `TRACKED_MOVE_MS = 80` ms visual slide after a lane change arrives (collision invincibility stays 200 ms) | `game/src/runtime-config.ts:3`, `game/src/game-state.ts:258` |
| Stickhandle crossing | Browser counts from `TrackingInput.lane`; single low-confidence frame calls `run.loseSignal()`; coalesced WS frames can drop brief zone visits | `game/src/input.ts:175-182`, `docs/plans/stickhandle-count-mode.md:140` |
| Clock sync | Lifetime minimum RTT offset; never re-windowed for long-session clock drift | `game/src/latency-profiler.ts:72-84`, `game/src/input.ts:396` |
| Confidence gates | Diverge: `> 0.1` (`PositionClassifier`), `>= 0.15` (`TRACKING_CONFIDENCE_MIN`), `>= 0.5` (`PenaltySeries`, `TrackingRecovery`, `TrackingQuality`) | `shared/` (uncentralized) |

## Implementation Phases

### Phase 1 — Remove hot-path thread hops & quick fixes (High payoff, low risk)

1. **Move classification and WS send off `main`**
   - In `BallDetector.swift`, call `onPositionUpdate` (or a dedicated `trackingQueue` handler) directly from `processingQueue` before dispatching UI-only `@Published` updates to `DispatchQueue.main.async`.
   - Throttle `@Published` updates for `DebugInfoBar` / reticle position if SwiftUI diffs compete at 60 Hz.
   - Move `WebSocketManager` send state (`sendInFlight`, `latestUnsent`, completion handling) onto its own serial `DispatchQueue`.
2. **Preserve state-changing frames on WS coalescing**
   - In `WebSocketManager.swift`, track the last sent `lane`, `deke`, and `stickhandling.touches`. Do not overwrite or 50 ms-drop a queued sample that carries a lane change, deke edge, or touch increment with a plain stationary frame.
3. **Relay raw bytes when not recording**
   - In `game/server/ws-plugin.ts`, skip `data.toString()` when `trackingLog` is undefined; forward raw buffer frames directly to game peers.
4. **Fix `SettingsView.resetCalibration()`**
   - Pass/use `positionClassifier.resetCalibration()` in `ios/PuckTracker/Sources/SettingsView.swift:145-153` so reset applies immediately without relaunching.
5. **Remove duplicate `isTrackingInput()` check**
   - Keep boundary validation in `game/src/tracker-connection.ts:50` and drop the redundant call in `game/src/input.ts:132`. (Ensure callers/tests that invoke `handleTrackingInput` directly remain safe.)

**Expected impact:** Drops `D>S` stalls on the iPhone and removes SwiftUI contention from input delivery.

---

### Phase 2 — Phone-side Stickhandle counting & blink tolerance

1. **Monotonic `zoneCrossings` counter on the phone**
   - Closes the Known Risk in [stickhandle-count-mode.md](stickhandle-count-mode.md#known-risk).
   - Add a small pure Swift counter (alongside `TouchCounter.swift`, no UIKit/Combine) that tracks `left`/`right` side and increments a monotonic `zoneCrossings` total on every `left ↔ right` transition (`center` leaves side unchanged).
   - Expose optional `zoneCrossings?: number` in `shared/protocol.ts` and validate as non-negative safe integer in `game/src/tracking-validation.ts`.
   - In `game/src/input.ts` / `StickhandleRun`, consume deltas from a baseline reset on start/resume/disconnect (same pattern as `touches` in [runner-in-lane-touch-points.md](runner-in-lane-touch-points.md)), falling back to existing lane-based counting if the field is absent.
   - Rebuild and reinstall the phone app alongside the game.
2. **Short grace window before breaking touch/crossing sequences**
   - In `PositionClassifier.swift`, tolerate 1–2 consecutive low-confidence frames (still refusing to score or update direction during the blink) before calling `touchCounter.breakSequence()` and resetting `hasFirstSample`/`lastDirection`.
   - Mirror the same 1–2 frame grace in `StickhandleRun` / `input.ts:175-182` before calling `run.loseSignal()`.
3. **Filter micro-reversals out of `extrema`**
   - In `PositionClassifier.swift:203-206`, avoid polluting the 12-entry `extrema` buffer with sub-threshold jitter reversals that skew `avgPeriod` / `avgAmplitude`.

**Expected impact:** Eliminates missed Stickhandle crossings on Wi-Fi stalls and prevents single-frame stick/shadow blinks from dropping touches.

---

### Phase 3 — `BallTrackingCore` speed & accuracy improvements

1. **Reuse scratch buffers**
   - Store `mask`, `light`, `queue`, and `candidates` on `BallTrackingCore` and clear/resize only when grid dimensions change.
2. **ROI-first search + full-frame fallback**
   - When `last` is valid, scan a padded bounding region around the predicted ball position first; fall back to the full `surfaceSpans` scan only when ROI yields no valid candidate or during acquisition.
3. **Avoid full-frame `light` work in `darkPuck` mode**
   - Only read pixels outside `surfaceSpans` around candidate bounding boxes for the contrast margin check, instead of filling `light` across the entire frame.
4. **Sub-pixel / fine-grid centroid refinement**
   - After finding the winning coarse blob (`step = 4` at 720p), re-compute the centroid at `step = 1` or `2` inside the blob's padded bounding box to reduce quantization noise near `peakDeadBand`.
5. **Two-tier tracking thresholds & bisected-ball handling**
   - Keep strict saturation (`s >= 0.28`), `aspect`, `fill`, and hue thresholds for global acquisition.
   - Inside a tight gate around a locked track, slightly relax `s`/`aspect`/`fill` for motion-blurred fast cuts, and allow merging adjacent same-color fragments within ~1 ball diameter when a stick blade temporarily splits the ball.
6. **Reversal-safe gating & faster reacquisition**
   - Dampen/reset `velocity` when innovation flips sign so the prediction gate does not overshoot away from sharp stickhandling reversals; consider gating in surface-normalized coordinates.
   - Use a trimmed/median circular hue average over a slightly larger tap patch (`±5 px`) in `select()` so off-center taps and specular highlights do not skew `targetHue`.
   - Allow 1-frame reacquisition after brief occlusion when color, area, and proximity tightly match `last`.
   - Narrow the default yellow-green hue range (`32...100`) if field logs show wood/floor false locks, or prompt tap-to-select on ambiguous frames.

**Expected impact:** Faster detection per frame (less `C>D` time and fewer `isProcessing` drops), smoother centroids, and far fewer dropouts during peak-speed cuts and stick crossings.

---

### Phase 4 — Camera format, exposure control & high-FPS probing

1. **Switch capture pixel format to native `420f` YCbCr**
   - In `CameraManager.swift`, capture `kCVPixelFormatType_420YpCbCr8BiPlanarFullRange` (halves memory bandwidth vs `32BGRA` and avoids ISP conversion).
   - Use the `Y` plane directly for `darkPuck` and `Cb`/`Cr` thresholds for `brightBall` (eliminating per-pixel float RGB→HSV conversion).
2. **Focus lock, white-balance lock & exposure cap**
   - After setup / target tap, offer or automatically apply focus lock and white-balance lock so the stick crossing the frame doesn't hunt focus or shift ball hue.
   - Prefer shorter shutter speeds (e.g., ≤1/120 s when brightness allows) instead of unconstrained `.continuousAutoExposure` to cut motion blur.
3. **Probe 120 fps capture formats**
   - In `CameraManager.swift:136`, probe `[120.0, 60.0, 30.0]` fps at `1280×720` (or test `640×480` if `diameterPixels >= 14` remains satisfied).
4. **Surface camera fps and drop diagnostics**
   - Track and expose actual capture fps, `didDrop` count, and `BallDetector.isProcessing` drop count in the debug UI / optional debug payload so regressions are visible without guessing.
5. **Evaluate transport upgrade (optional, after Phase 1–4)**
   - Benchmark `URLSessionWebSocketTask` vs `NWConnection` (`NWProtocolTCP.Options.noDelay = true` + `NWProtocolWebSocket`) and compact payloads / omitting `debugTiming` during normal play.

**Expected impact:** Lower `C>D` time, sharper moving balls (fewer blur dropouts), and potentially ~8 ms lower capture cadence on 120 fps-capable iPhones.

---

### Phase 5 — Browser cleanup, clock sync & offline benchmarks

1. **Remove or replace the dead `KalmanAxis` filter**
   - In `game/src/input.ts`, either remove `kalmanX`/`kalmanY` (nothing in runner mode reads `rawX`/`rawY`) or replace the constant-velocity model with a reversal-safe filter (e.g. `OneEuro`) only if continuous visual feedback/trails are added.
   - Review `TRACKED_MOVE_MS = 80` (`game/src/runtime-config.ts:3`) on the TV; tighten if cuts feel visually behind the ball.
2. **Sliding-window clock sync**
   - In `game/src/latency-profiler.ts:72-79`, replace the lifetime-minimum RTT offset with a sliding window (e.g., last 30–60 s) so long-session clock skew does not drift `transitTime` and falsely drop live frames (or admit stale ones).
   - Document in `LatencyProfiler`/README that `recordRenderedFrame` (`game/src/game-session-controller.ts:130`) stops at GL command submission and does not include TV scanout lag (Game Mode typically saves 30–100 ms).
3. **Centralize confidence thresholds**
   - Move/document the divergent confidence thresholds (`0.1`, `0.15`, `0.5`) in `shared/tracker-config.json` (and regenerate `SharedTrackerConfig.swift` + `message-types.ts` via `npm run generate:shared-config`).
4. **Record-and-replay benchmark harness**
   - Capture a baseline `LatencyProfiler` CSV and a `RECORD_TRACKING=1` `.ndjson` session before making changes.
   - Add synthetic stress cases (motion blur `aspect > 3`, stick bisection, 1–2 frame occlusion, off-center tap, low-light washout) to `ios/PuckTracker/Tests/main.swift` and track detector `ms/frame` across phases.
   - Optionally add a small Mac replay script for `.ndjson` logs to compare lane/touch/crossing counts across builds.

## Acceptance Criteria

1. `ios/PuckTracker/Tests/run.sh` and `cd game && npm run test:run && npm run build` pass after every phase.
2. Baseline vs. post-change `LatencyProfiler` CSV shows measurable reduction in median and p95 `D>S` (Phase 1) and `C>D` (Phases 3–4), with no increase in `S>R` jitter.
3. On a physical phone + TV: 20 slow and 20 fast Stickhandle crossings match hand count even with artificial brief Wi-Fi interference (Phase 2).
4. Fast stickhandling with a stick crossing the ball produces fewer zero-confidence blinks and does not prematurely break touch or crossing streaks (Phases 2–3).
5. `SettingsView` "Reset Calibration to Defaults" takes effect immediately without restarting the app (Phase 1).
6. Long run (>15 min) shows stable `transitTime` estimates with no spurious stale-frame drops (Phase 5).

## Testing Plan

| Phase | Automated | Manual (phone + TV) |
|---|---|---|
| 1 | `Tests/run.sh`; WS relay binary/passthrough test; `SettingsView` reset check; `input.ts` validation tests | Compare `LatencyProfiler` CSV (`D>S`, `S>R`, p50/p95) before and after |
| 2 | Swift `ZoneCrossingCounter` tests; TS delta/baseline/restart/cap tests; 1–2 frame blink grace tests; `extrema` noise rejection | 20 slow + 20 fast crossings vs. hand count; brief ball cover mid-run |
| 3 | Swift synthetic blur, stick-bisection, reversal-gate, ROI fallback, `darkPuck` surround, sub-pixel centroid & hue tap-patch tests; 720p mean `ms/frame` benchmark | Dim lighting, wooden floor background, orange/yellow ball, fast cuts |
| 4 | YCbCr (`420f`) conversion/detection parity tests against `32BGRA` fixtures | Verify exposure sharpness, locked focus, actual fps & drop rate on device |
| 5 | `LatencyProfiler` sliding-window drift test; generated-config check | 15+ min session verifying stable `transitTime` and TV Game Mode responsiveness |

## Rollback

Each phase is independent:
- Phases 1, 3, 4, and 5 are internal changes that revert cleanly per phase.
- Phase 2 adds an optional `zoneCrossings` field; old browsers ignore it and new browsers fall back to lane-based counting when absent, so game and phone remain backward-compatible during rollout.

## Status (2026-12-19)

**2026-12-20: this tracker was installed on the phone and taken off again the same evening, because it tracked worse than the 18 December build it replaced. The phone runs the 18 December build. Do not install the working tree's tracker for play until the steps in [the retro](../retros/2026-12-20-tracker-regression.md) are done.**

Implemented in the working tree. Automated checks pass: `ios/PuckTracker/Tests/run.sh`, `npm run test:run`, `npm run build`, `npm run test:penalty-tracker`, and an unsigned device compile of the app. Nothing below has been run on a phone yet, so acceptance criteria 2 to 6 are still open.

| Phase | Done | Left out |
|---|---|---|
| 1 | Items 1 to 5 | |
| 2 | Items 1 to 3 | |
| 3 | Items 1 to 6 | The default hue range is still 32 to 100: narrowing it needs field logs. Gating is still in image coordinates |
| 4 | Items 1 to 4 | Item 5, the transport benchmark, which needs a phone |
| 5 | Items 1 to 4 | No baseline CSV or recording was captured before the changes. `TRACKED_MOVE_MS` was not reviewed on a TV |

How the implementation differs from the text above:

- **Bright-ball colour test (4.1).** It is still the HSV rule, so the thresholds and their tests are unchanged. On YCbCr frames a pixel is converted with whole-number arithmetic and tested on saturation and value first; hue is computed only for pixels that pass. Dark-puck lightness is the brightest channel in both layouts. Luma alone would accept a dark blue line as a puck.
- **Queued touch increments (1.2).** Totals only grow, and the sample waiting behind a send is always the newest, so it already carries them. A waiting sample that raises a total is kept for 150 ms like a lane change or deke edge, not 50 ms.
- **Merged fragments (3.5).** Pieces are offered to the ranking both joined and on their own. A ball behind a blade scores best joined; a ball beside a same-coloured speck scores best alone.
- **Focus and white balance (4.2).** Held automatically once tracking is ready, released when the phone moves, the area is being marked, or the ball has been lost for 3 s. Settings can switch it off. The shutter is limited to 1/100 s, not 1/120 s: that spans a whole flicker of 50 Hz lighting and still lets exposure choose 1/120 s under 60 Hz lighting. It is relaxed to 1/60 s when the gain reaches 85% of its maximum or the picture stays underexposed (`ShutterPolicy`).
- **120 fps (4.3).** A Settings switch, off by default. Switching it asks for the playing area to be checked, because another camera format can show a different picture. 640×480 was not tried.
- **Diagnostics (4.4).** Frames a second and missed frames are in the phone's debug bar, not in the message.

## Follow-up audit

Synthetic tests cover a reversal behind a blade, a blink that expires between frames, a camera stall, a stationary ball after a rhythm, setup changes and incomplete calibration. The browser and phone now account for time spent waiting before a send. A tracker handoff clears the old clock estimate and running-total references. The browser profiles the latest applied point at each draw, after updating the overlay. Earlier versions could report several timings for one draw, so compare equivalent samples when measuring a change.

### Remaining checks without recording

1. **Establish a baseline.** With the same mount and lighting, compare 60 and 120 fps where supported. Check delivered frames per second, missed frames, signal availability and the live timing breakdown. Repeat after 15 minutes to catch drift and heat-related drops. Keep 60 fps as the default until the higher rate shows a benefit.
2. **Check scoring by hand.** Count 20 slow and 20 fast crossings in each direction. Include a turn behind the blade, a stop, a short loss and a setup pause. Reset calibration and confirm the new boundaries apply immediately. Repeat under dim light and near a similarly coloured object. If the tracker follows the wrong object, compare distance and size in calibrated floor coordinates before changing global colour thresholds.
3. **Separate software and display delay.** Compare the tracking dot with a runner cut and a penalty cut. If the dot responds quickly but the player trails it, tune the 80 ms travel time separately from collision protection. If both lag, compare the computer display and TV Game Mode, then investigate the slowest stage. Consider a transport change only if send-to-receive spikes dominate.

Live checks work without saving movement or video. The original before-and-after median and p95 target still needs comparable timing data from both builds.
