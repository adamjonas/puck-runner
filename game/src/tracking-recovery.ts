import type { TrackingInput } from '@shared/protocol'
import { PAUSE_RESUME_INPUT_WINDOW_MS, recentTrackingSample, TRACKING_CONFIDENCE_SOLID } from './runtime-config'

export const pauseGuidance: Record<NonNullable<TrackingInput['trackingPause']>, string> = {
  marking: 'On your iPhone, tap the edge nearest your feet and choose Use area, or tap Cancel.',
  moving: 'Set the iPhone down and keep it still.',
  moved: 'Camera moved. Tap Keep area if the outline still fits, or tap Edit area.',
}

/** Require continuous, fresh tracking before a visible two-second restart countdown. */
export class TrackingRecovery {
  private goodSince: number | null = null
  private countdownAt: number | null = null
  private previousUpdate: number | null = null
  private lastSample = -1
  private samples = 0

  reset(): void {
    this.goodSince = this.countdownAt = this.previousUpdate = null
    this.lastSample = -1
    this.samples = 0
  }

  update(now: number, sampleTime: number, confidence: number): { text: string; ready: boolean } {
    const fresh = recentTrackingSample(sampleTime, now) && confidence >= TRACKING_CONFIDENCE_SOLID
    const interrupted = this.previousUpdate !== null && now - this.previousUpdate >= PAUSE_RESUME_INPUT_WINDOW_MS
    if (!fresh || interrupted) this.reset()
    this.previousUpdate = now
    if (!fresh) return { text: 'Tracking lost — bring the ball back into view', ready: false }
    this.goodSince ??= now
    if (sampleTime !== this.lastSample) { this.samples++; this.lastSample = sampleTime }
    if (now - this.goodSince < 600 || this.samples < 3) {
      return { text: 'Ball found — keep it visible', ready: false }
    }
    this.countdownAt ??= now
    const remaining = Math.ceil((2000 - (now - this.countdownAt)) / 1000)
    return { text: remaining > 0 ? `Resuming in ${remaining}` : 'Go!', ready: remaining <= 0 }
  }
}
