# Stickhandle Count Mode (60 seconds, zone crossings)

Implemented 2026-12-19. See [playing Stickhandle](../../README.md#stickhandle) for controls. Local tests use synthetic tracking input. Physical ball and TV checks remain open.
Supersedes: [stickhandling-challenge-mode.md](stickhandling-challenge-mode.md) (30 seconds, direction changes counted on the phone).
Related: [runner-in-lane-touch-points.md](runner-in-lane-touch-points.md) (separate feature, runner only).

## Context

Players stickhandle during runs, but nothing measures stickhandling on its own. This adds a third game mode beside Start Run and Penalty Shot: stickhandle for one minute, and the game counts every time the ball crosses from the left zone to the right zone or back. Each profile keeps a personal best.

Only zone crossings count. Direction reversals inside a zone are not counted in this mode.

## Current State (verified 2026-12-18)

| Piece | Today | Where |
|---|---|---|
| Modes | Runner and Penalty Shot. Penalty is modelled as `state.penalty: PenaltySeries \| null` with screen `'penalty'` | `game/src/game-state.ts`, `game/src/penalty-series.ts` |
| Lanes | Phone classifies `left` / `center` / `right` with dead-zone hysteresis and sends `lane` in every `TrackingInput` | `ios/PuckTracker/Sources/PositionClassifier.swift`, `shared/protocol.ts` |
| Lost-ball pause | 1 s grace, then screen `'paused'`, resume when tracking is stable | `game/src/game-runtime.ts` (`shouldPauseForLostTracking`, `updatePaused`) |
| End-of-mode gestures | Hold left = menu, hold right = replay, 700 ms | `game/src/game-state-logic.ts` (`updateGameOverActionState`) |
| Per-mode best | `penaltyBest?: number` on `PlayerProfile` | `game/src/profiles.ts:24`, `:191`, `:260`, `:271`, `:315` |
| Stick and puck art | Penalty mode's `shootingStick()` (module-private) and `createPuckBody()` | `game/src/penalty-rink.ts`, `game/src/avatar-view.ts` |

The phone app does not change for this feature.

## Behaviour

### Counting rule

> Changed on 2026-12-19 by `latency-and-ball-tracking.md`, Phase 2. The phone now counts crossings by this same rule and sends a running total, `stickhandling.zoneCrossings`. The browser scores the growth in that total, at most 4 a message, and counts from `TrackingInput.lane` as described here only for a phone build that does not send it. A ball hidden for one or two frames, and no longer than 50 ms, keeps its side on both sides of the link, which narrows rule 5: only a longer loss or a phone-reported pause clears the side.

The phone counts crossings. The browser uses the same lane rule when a tracker omits the running total.

1. The ball has a **side**: `left`, `right`, or none. Entering the left or right lane sets the side. The centre lane never changes it.
2. When the side changes from `left` to `right` or from `right` to `left`, the count goes up by 1.
3. The first side reached counts 0.
4. A frame counts while the clock is running, `trackingPause` is unset, confidence is at least `TRACKING_CONFIDENCE_MIN` (0.15) and estimated capture age is below 200 ms.
5. A blink of up to two missed frames keeps the side if the ball returns within 50 ms. A longer loss, a setup pause or a tracker change clears the reference. The first outside zone reached afterwards counts 0.

Examples: left, centre, left = 0. Left, right = 1. Left, right, left, right = 3. Left, centre, right = 1.

### Flow

1. Title screen: a **Stickhandle** button (key `H`) beside Start Run and Penalty Shot. Disabled with the hint "Connect iPhone to play" while `state.trackerConnected` is false. There is no keyboard play in this mode.
2. 3-2-1 countdown (3000 ms) with the existing `countdown` and `go` sounds. Crossings during the countdown do not count.
3. 60 000 ms of counted time.
4. Freeze and pause: while tracking is not fresh (confidence below 0.15, a phone-reported pause, or no input for more than 200 ms) the clock does not advance. After `BALL_LOST_GRACE_MS` (1000 ms) the existing paused screen appears. A tracker disconnect freezes at once. On resume the clock continues from where it stopped.
5. When the clock reaches 0 the mode is complete: show the count, the profile's best, and "New best" when beaten. Hold right or press Space/Enter to play again; hold left or press Esc for the menu. Gestures need the ball centred first, as in penalty mode.

### Screen

- The 3D rink, not scrolling, camera behind the stick.
- The penalty-mode stick and puck follow the ball's real x position continuously (`state.rawX`), not snapped to lanes.
- The three zones are marked on the ice. The left or right zone flashes for 200 ms when a crossing counts. With reduced effects on, the flash is a static highlight.
- HUD: a large count, the time remaining to one decimal, and the profile's best. No per-crossing sound.

### Saved result

- `stickhandleBest?: number` on `PlayerProfile`, updated once when a minute completes and only if the new count is higher.
- Shown on the title screen beside the run and penalty bests, e.g. `Best 1,250 · Goals 4/5 · Handles 84`.
- Guest results (no profile selected) are not saved. An abandoned minute saves nothing.

## Implementation Details

Follow the penalty-mode pattern.

### New: `game/src/stickhandle-run.ts`

Pure class, no DOM, no clock of its own.

```ts
export const STICKHANDLE_MS = 60_000
export const STICKHANDLE_COUNTDOWN_MS = 3_000
export type StickhandlePhase = 'countdown' | 'counting' | 'complete'
export type StickhandleEvent = 'tick' | 'go' | 'cross' | 'complete'

export class StickhandleRun {
  phase: StickhandlePhase = 'countdown'
  count = 0
  elapsed = 0            // counted ms, 0..STICKHANDLE_MS
  side: -1 | 0 | 1 = 0
  lastCrossSide: -1 | 0 | 1 = 0   // for the zone flash
  lastCrossAt = -Infinity         // in run time (countdown + elapsed)
  centered = false                // for end-of-mode gestures
  constructor(readonly previousBest = 0, event?: (name: StickhandleEvent) => void)
  get remainingMs(): number
  get newBest(): boolean          // complete && count > previousBest
  /** One fresh tracking frame. */
  track(lane: Lane, now: number): void
  /** Tracking froze or paused: forget the side. */
  loseSignal(): void
  /** Advance the countdown or the clock. Not called while frozen or paused. */
  update(dt: number): void
}
```

### Wiring

- `shared/protocol.ts`: add `'stickhandle'` to `GameScreenState`.
- `game/src/game-state.ts`: `stickhandle: StickhandleRun | null`, cleared in `reset()`; `startStickhandle(previousBest, onEvent)` sets screen `'stickhandle'`. In `updateGameOverAction`, treat `stickhandle?.phase === 'complete'` like the penalty case.
- `game/src/input.ts` (`handleTrackingInput`): when `state.stickhandle` is set, route the frame to `track()` under rule 4, handle complete-phase gestures as the penalty branch does, and skip the runner path.
- `game/src/game-runtime.ts`: add `updateStickhandle(now, dt)` modelled on `updatePenalty`: if tracking is not fresh, call `loseSignal()`, do not call `update(dt)`, and pause after the grace period. Add `'stickhandle'` to the screens that keep pause state and to `resumeScreen`.
- `game/src/keyboard-input.ts`: `H` on the title screen requests the mode (ignored when no tracker). Add `'stickhandle'` to the Esc list. Space/Enter replays when complete. No arrow-key play.
- `game/src/game-session-controller.ts`: `startStickhandle()` in the shape of `startPenalty()`; on the `complete` event call `recordStickhandleResult` when a profile is selected. Refuse to start when `!state.trackerConnected`.
- `game/src/profiles.ts`: `stickhandleBest`, `recordStickhandleResult(name, count)`, carried through the two merge sites (`:260`, `:271`) and validated at `:315` (non-negative integer, otherwise dropped).
- `game/src/title-overlay-parts.ts`, `game/src/title-overlay-view.ts`: the button, its disabled state and hint, and the best on line `:160`.
- New `game/src/stickhandle-overlay.ts` and `game/src/stickhandle.css`; register in `game/src/ui-overlay.ts`; import the CSS in `game/src/main.ts`.
- New `game/src/stickhandle-rink.ts`: zones on the ice, stick and puck. Export `shootingStick` from `game/src/penalty-rink.ts` to reuse it. `game/src/renderer.ts` shows it when `state.stickhandle` is set, as it does for `penaltyRink`.
- `docs` and `README.md`: add the mode to the controls and modes sections.

## Acceptance Criteria

1. A replayed sequence left, right, left, right counts exactly 3.
2. Left, centre, left counts 0. Left, centre, right counts 1.
3. Crossings during the countdown, while frozen or paused, and after completion add 0.
4. With the ball hidden for 5 s mid-run, total counted time is still 60 000 ms within one frame (17 ms).
5. The first zone reached after a pause counts 0.
6. The Stickhandle button and the `H` key do nothing without a connected tracker, and the hint is visible.
7. Completing a minute updates `stickhandleBest` only when higher, exactly once, and the value survives a page reload for both builtin and custom profiles.
8. A guest run and an abandoned run write nothing to storage.
9. Hold right replays the mode; hold left returns to the title screen.
10. `npm run test:run` passes, including all existing runner and penalty tests.

## Testing Plan

Write tests first.

| Layer | What | Count |
|---|---|---|
| Unit | `StickhandleRun`: counting rule, countdown, clock, `loseSignal`, completion, `newBest` | +10 |
| Unit | `profiles`: `stickhandleBest` round trip, never lowered, invalid values dropped | +4 |
| Integration | `InputManager` + `GameRuntime`: frames drive the count; freeze, pause, resume; disconnect; stale frames ignored | +6 |
| Integration | Session: start refused without tracker; result recorded once; replay and menu | +4 |
| Manual | On the TV with the phone: a real minute, hide the ball mid-run, compare the count with a hand count of a slow 20-crossing sequence | 1 pass |

## Known Risk

Older phones that send lanes alone can miss a brief visit during a Wi-Fi stall. On newer builds the phone total preserves those visits once the game has a starting side. Deliberately discarding a stale interval can lose crossings during that interval.

## Rollback

Revert the change. `stickhandleBest` is an optional profile field, so stored profiles stay valid either way.

## Effort Estimate

- `StickhandleRun` and tests: small
- Runtime, input, keyboard and session wiring with tests: medium
- Rink view (zones, stick, puck): medium
- Overlay, title button, profile best: small

## Out of Scope

- Keyboard play
- Any change to the phone app or the tracking protocol beyond the new screen name
- Cross-profile leaderboards
- A skater model (stick and puck only)
- Points for touches inside a lane during a run (see the related spec)
