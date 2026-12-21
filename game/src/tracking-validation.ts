import { MESSAGE_TYPES } from '@shared/protocol'
import type { ClockSyncResponseMessage, TrackingInput } from '@shared/protocol'

const object = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
const unit = (value: unknown): value is number => finite(value) && value >= 0 && value <= 1
const nonnegative = (value: unknown): value is number => finite(value) && value >= 0
const total = (value: unknown): boolean => value === undefined || (nonnegative(value) && Number.isSafeInteger(value))

/** Validate at the trust boundary before malformed measurements can poison filters/state. */
export function isTrackingInput(value: unknown): value is TrackingInput {
  if (!object(value) || value.type !== MESSAGE_TYPES.input || !nonnegative(value.ts)
    || !object(value.raw) || !unit(value.raw.x) || !unit(value.raw.y)
    || typeof value.lane !== 'string' || !['left', 'center', 'right'].includes(value.lane)
    || typeof value.deke !== 'boolean' || !unit(value.confidence)
    || !object(value.stickhandling)) return false
  if (value.trackingPause !== undefined && (value.confidence !== 0 ||
    (value.trackingPause !== 'marking' && value.trackingPause !== 'moving' && value.trackingPause !== 'moved'))) return false
  if (value.cameraConfidence !== undefined && !unit(value.cameraConfidence)) return false
  if (value.playerView !== undefined && typeof value.playerView !== 'boolean') return false
  const sh = value.stickhandling
  if (!total(sh.touches) || !total(sh.zoneCrossings)) return false
  if (typeof sh.active !== 'boolean' || typeof sh.cooldown !== 'boolean'
    || !nonnegative(sh.frequency) || !nonnegative(sh.amplitude)) return false
  if (value.debugTiming !== undefined) {
    const timing = value.debugTiming
    if (!object(timing) || !Number.isSafeInteger(timing.frameId) || !nonnegative(timing.frameId)
      || !nonnegative(timing.captureTs) || !nonnegative(timing.detectDoneTs)
      || !nonnegative(timing.sendTs) || timing.captureTs > timing.detectDoneTs
      || timing.detectDoneTs > timing.sendTs) return false
  }
  return true
}

export function isClockSyncResponse(value: unknown): value is ClockSyncResponseMessage {
  return object(value) && value.type === MESSAGE_TYPES.clockSyncResponse
    && nonnegative(value.t1) && nonnegative(value.t2)
}
