import trackerConfig from './tracker-config.json'
import { MESSAGE_TYPES } from './message-types'

export { MESSAGE_TYPES }
export const WS_ENDPOINTS = trackerConfig.webSocket
/**
 * How sure the detector must be of the ball, from 0 to 1.
 * - `classify` is the visibility floor for the camera preview.
 * - `control` is the minimum for steering, dekes and counts on both devices.
 * - `solid`: both. From here up tracking is called good and a held choice is accepted.
 */
export const CONFIDENCE = trackerConfig.confidence

export interface TrackingDebugTiming {
  frameId: number
  captureTs: number
  detectDoneTs: number
  sendTs: number
}

/** iPhone → Game: tracking input at camera cadence */
export interface TrackingInput {
  type: typeof MESSAGE_TYPES.input
  ts: number
  raw: { x: number; y: number }
  lane: Lane
  /** The ball is pulled back toward the player. The phone still sends it; no game mode uses it. */
  deke: boolean
  confidence: number
  /** A paused phone still reports its camera sample, with game confidence set to zero. */
  trackingPause?: 'marking' | 'moving' | 'moved'
  cameraConfidence?: number
  /** Player coordinates have y=0 at the player's feet and x increasing to their right. */
  playerView?: boolean
  stickhandling: {
    active: boolean
    cooldown: boolean
    frequency: number
    amplitude: number
    /** Monotonic in-lane reversal count for this phone process. */
    touches?: number
    /** Monotonic count of left-to-right and right-to-left zone crossings for this phone process. */
    zoneCrossings?: number
  }
  debugTiming?: TrackingDebugTiming
}

/** Browser → iPhone: estimate browser/phone monotonic clock offset */
export interface ClockSyncRequestMessage {
  type: typeof MESSAGE_TYPES.clockSyncRequest
  t1: number
}

/** iPhone → Browser: immediate response with phone receive timestamp */
export interface ClockSyncResponseMessage {
  type: typeof MESSAGE_TYPES.clockSyncResponse
  t1: number
  t2: number
}

export type Lane = 'left' | 'center' | 'right'

export type TrackerStatusMessage =
  | { type: typeof MESSAGE_TYPES.trackerConnected }
  | { type: typeof MESSAGE_TYPES.trackerChanged }
  | { type: typeof MESSAGE_TYPES.trackerDisconnected }

export type ServerMessage =
  | TrackingInput
  | TrackerStatusMessage
  | ClockSyncRequestMessage
  | ClockSyncResponseMessage
