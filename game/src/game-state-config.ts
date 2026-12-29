import type { Lane } from '@shared/protocol'

// World units per second. At 1× a full rink takes 6 s, the player line 4.5 s.
export const RINK_LENGTH = 80
export const BASE_SCROLL_SPEED = RINK_LENGTH / 6
export const SPEED_RAMP_RATE = 0.167
export const STREAK_FOR_MULTIPLIER = 10
export const MAX_MULTIPLIER = 5
export const LANE_X: Record<Lane, number> = {
  left: 0.2,
  center: 0.5,
  right: 0.8,
}
export const LANE_TRANSITION_MS = 200
export const LANE_TRANSITION_SPEED = 1 / LANE_TRANSITION_MS
export const GAME_OVER_ACTION_HOLD_MS = 700
// How long the ball rests at center before a hold on the result screen may choose.
export const GAME_OVER_CENTER_MS = 120
