# Runner: Points for In-Lane Stickhandling Touches

Implemented 2026-12-19. See [runner controls](../../README.md#runner) for scoring. Local tests exercise the Swift counter and the browser. Physical ball and TV checks remain open.
Related: [stickhandle-count-mode.md](stickhandle-count-mode.md) (separate mode, counts zone crossings only).

## Context

During a run, stickhandling is paid by time: points arrive every second while the phone reports stickhandling. This changes the pay to per touch. Every time the ball reverses direction inside the lane the player is already in, the run earns 1 point. Players are rewarded for actual touches, and swinging between lanes does not farm points.

The camera sees the ball, not the stick, so a "touch" is one direction reversal of the ball.

## Current State (verified 2026-12-18)

| Piece | Today | Where |
|---|---|---|
| Time-based pay | 5 points per second while stickhandling is active, 10 at 4 Hz or faster, paid through `addScore`, so the coin multiplier (up to 5×) applies | `game/src/scoring-rules.ts:154`, `game/src/run-scoring-system.ts:120` |
| SILKY MITTS | One-time 50 points after 5 s of continuous stickhandling | `game/src/scoring-rules.ts:159`, `game/src/combos.ts:122` |
| Detection | The phone records each direction reversal (peak or trough) of x, with a 0.002 dead band, and reports `active`, `cooldown`, `frequency`, `amplitude`. It does not report a touch count | `ios/PuckTracker/Sources/PositionClassifier.swift` (`detectStickhandling`) |
| HUD | A chip reading "Stickhandling 3.2 Hz" while active | `game/src/hud-overlay-view.ts:92` |
| Keyboard | `S` toggles simulated stickhandling at 3.0 Hz | `game/src/keyboard-input.ts` |

## Behaviour

### What counts as a touch

Counted on the phone, which sees every camera frame. A reversal is an in-lane touch when all of these hold:

1. Confidence is above 0.1 (the classifier's existing gate) and tracking is not paused.
2. The distance from the previous reversal is at least 0.025 of the playing-area width (`Constants.minAmplitude`).
3. The previous reversal is no more than 1.0 s old.
4. The classified lane (`currentLane`) is the same at this reversal as at the previous one, and did not change in between.

The first reversal after a reset, a pause, or a lane change is a reference point only and counts 0.

### Transport

- The phone keeps a running total and sends it in every message as `stickhandling.touches` (a non-negative integer that only grows while the app runs).
- The game scores the difference from the last total it saw. A dropped or replaced message loses no touches.
- If the total is lower than the last one seen (the app restarted), the game takes the new value as its baseline and awards 0 for that message.
- At most 4 touches are paid from one message.
- The field is optional. A phone build that does not send it earns no touch points and causes no error.

### Scoring

- 1 point per in-lane touch, added directly to the score. The coin multiplier does not apply.
- Touches pay only when `screen === 'playing'`, `trackingPause` is unset, and confidence is at least `TRACKING_CONFIDENCE_MIN` (0.15).
- No pay during the countdown, the tutorial, practice, a pause, or game over. On every transition into `'playing'` (start or resume) the baseline is reset to the phone's current total, so touches made outside live play are discarded.
- The 5 or 10 points per second are removed.
- SILKY MITTS and the combos are unchanged. They keep using the phone's `active` flag and the streak timer.
- Keyboard: while `S` is toggled on and no tracker is connected, the game simulates 6 touches per second.

### Balance change

| Stickhandling rate | Today at 1× | Today at 5× | New, any multiplier |
|---|---|---|---|
| 2 Hz (4 touches/s) | 5/s | 25/s | 4/s |
| 4 Hz (8 touches/s) | 10/s | 50/s | 8/s |

At 1× the pay is about the same. At high multipliers stickhandling is worth much less than today. This was chosen deliberately (flat points); `TOUCH_POINTS` is a single constant if it needs tuning after play-testing.

### HUD

- The chip shows the touch count for the current streak: "Stickhandling ×27".
- A streak starts at the first paid touch and resets after 1000 ms with no paid touch. The chip is hidden when the streak is 0.
- No per-touch sound.

## Implementation Details

### Phone

- New `ios/PuckTracker/Sources/TouchCounter.swift`: a plain struct with no UIKit or Combine dependency, so it compiles into the command-line tests.

```swift
struct TouchCounter {
    private(set) var total = 0
    /// Call once per recorded reversal.
    mutating func reversal(x: CGFloat, time: TimeInterval, lane: Lane)
    /// Call when the lane changes, tracking is lost or paused, or the classifier resets.
    mutating func breakSequence()
}
```

- `PositionClassifier.swift`: own a `TouchCounter`. Call `reversal` where an extremum is appended in `detectStickhandling`; call `breakSequence` when `classifyLane` changes `currentLane`, in the low-confidence branch of `update`, and in `reset()`. Expose `touches`. The total is not reset by `reset()`.
- `WebSocketManager.swift`: add `let touches: Int` to `TrackingMessage.Stickhandling`.
- `TrackingPipeline.swift`: pass `classifier.touches` in `makeTrackingMessage`.
- `Tests/run.sh` and `Tests/main.swift`: compile `TouchCounter.swift` (and the `Lane` enum, moved into it or its own file) and add the checks below.
- Run `xcodegen generate` so the new file is in the Xcode project, then rebuild and reinstall the app.

### Shared

- `shared/protocol.ts`: `touches?: number` in `TrackingInput.stickhandling`, documented as a running total.
- `game/src/tracking-validation.ts`: accept a missing `touches`; reject a present value that is not a non-negative finite integer.

### Game

- New pure function in `game/src/scoring-rules.ts`:

```ts
export const TOUCH_POINTS = 1
export const MAX_TOUCHES_PER_MESSAGE = 4
export function resolveTouchDelta(params: {
  reported: number | undefined
  baseline: number | null
}): { paid: number; baseline: number | null }
```

- `game/src/input.ts`: keep the baseline; on each frame in the runner path compute the delta and, when the pay conditions hold, add to `state.pendingTouches`. Reset the baseline to the reported total whenever the screen was not `'playing'` on the previous frame, and on tracker disconnect.
- `game/src/game-state.ts`: `pendingTouches`, `touchStreak`, `lastTouchTime`; cleared in the reset values.
- `game/src/run-scoring-system.ts`: each update, add `pendingTouches * TOUCH_POINTS` straight to `state.score` (not `addScore`), update the streak, and clear `pendingTouches`. Expire the streak after 1000 ms.
- `game/src/scoring-rules.ts:154`: delete the per-second tick from `resolveStickhandlingUpdate`. `run.lastStickhandlingTick` and its pause adjustment in `game-runtime.ts` go with it.
- `game/src/keyboard-input.ts` and `run-scoring-system.ts`: the 6-per-second simulation while `S` is on and `!state.trackerConnected`.
- `game/src/hud-overlay-view.ts:92`: the chip text and visibility.
- `README.md`: update the scoring description.

## Acceptance Criteria

1. Ten in-lane reversals in the centre lane during a live run add exactly 10 points with the multiplier at 1 and at 5.
2. A swing from the left lane into the right lane and back adds 0 touch points.
3. Reversals with less than 0.025 of travel add 0.
4. Two reversals more than 1.0 s apart add 0 for the second one.
5. With the phone's `active` flag held true for 60 s and no change in `touches`, the score gains nothing from stickhandling other than SILKY MITTS.
6. Touches reported during the countdown, the tutorial, a pause, and game over add 0, including on the first frame after play resumes.
7. A reported total that drops from 500 to 3 adds 0; the next increase of 1 adds 1.
8. A single message whose total jumps by 30 adds 4.
9. A message with no `touches` field is accepted and adds 0.
10. The HUD chip shows the streak count, resets after 1000 ms without a touch, and is hidden at 0.
11. SILKY MITTS and the combo tests pass unchanged.
12. `npm run test:run` and `ios/PuckTracker/Tests/run.sh` pass.

## Testing Plan

Write tests first.

| Layer | What | Count |
|---|---|---|
| Unit (Swift) | `TouchCounter`: amplitude, age, same-lane rule, `breakSequence`, total never decreases | +8 |
| Unit (TS) | `resolveTouchDelta`: normal delta, cap, restart, missing field | +5 |
| Unit (TS) | Scoring: flat points at 1× and 5×, per-second tick gone, streak expiry | +5 |
| Unit (TS) | Validation: missing, valid and invalid `touches` | +3 |
| Integration (TS) | `InputManager` + `RunScoringSystem`: pay conditions, baseline reset on resume, disconnect | +5 |
| Manual | On the TV with the phone: stickhandle in one lane and watch the chip count match a hand count of 20 touches; swing between lanes and confirm no touch points | 1 pass |

## Rollback

Revert the game change. An updated phone app is harmless with the old game, which ignores the extra field. An old phone app with the new game earns no stickhandling points apart from SILKY MITTS, so update the phone and the game together.

## Effort Estimate

- Phone: `TouchCounter`, classifier wiring, message field, tests: small
- Protocol and validation: small
- Game scoring, input baseline, state, tests: medium
- HUD chip and keyboard simulation: small

## Out of Scope

- Bonus zones that appear on the ice
- Touch sounds
- Changes to SILKY MITTS or the combos
- The 60-second count mode (see the related spec)
- Applying the coin multiplier to touches
