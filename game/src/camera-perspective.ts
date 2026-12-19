import type { TrackingInput } from '@shared/protocol'

const key = 'puck-runner-camera-facing-player'

// A phone mounted in front of the player sees their right on the image's left.
export function cameraFacingPlayer(): boolean {
  try { return localStorage.getItem(key) !== 'false' } catch { return true }
}

export function saveCameraDirection(facing: boolean): void {
  try { localStorage.setItem(key, String(facing)) } catch { /* Still usable for this session. */ }
}

export function toPlayerInput(input: TrackingInput, facing: boolean): TrackingInput {
  // A marked player edge already accounts for the phone's rotation and any L/R swap.
  if (input.playerView || !facing) return input
  return {
    ...input,
    raw: { x: 1 - input.raw.x, y: input.raw.y },
    lane: input.lane === 'center' ? 'center' : input.lane === 'left' ? 'right' : 'left',
  }
}
