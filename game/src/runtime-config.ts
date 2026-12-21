// Relative, not '@shared': the standalone penalty check compiles this file without path aliases.
import { CONFIDENCE } from '../../shared/protocol'

/** Below this the game ignores the ball: no steering or counting. */
export const TRACKING_CONFIDENCE_MIN = CONFIDENCE.control
/** Needed to call tracking good, resume from a pause, or accept a held choice. */
export const TRACKING_CONFIDENCE_SOLID = CONFIDENCE.solid
// A physical cut is already under way when its lane reaches the display.
export const TRACKED_MOVE_MS = 80
export const BALL_LOST_GRACE_MS = 1000
export const PAUSE_RESUME_INPUT_WINDOW_MS = 200
export const STICKHANDLING_GRACE_MS = 500

/** Times are in browser milliseconds. Zero is the no-sample sentinel. */
export function recentTrackingSample(sampleTime: number, now: number): boolean {
  return sampleTime > 0 && now >= sampleTime && now - sampleTime < PAUSE_RESUME_INPUT_WINDOW_MS
}
