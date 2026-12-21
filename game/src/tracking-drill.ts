import { PAUSE_RESUME_INPUT_WINDOW_MS, recentTrackingSample, TRACKING_CONFIDENCE_SOLID } from './runtime-config'

export interface DrillSample { x: number; y: number; confidence: number; sampleTime: number; paused?: boolean }
const TARGETS = [0.2, 0.5, 0.8, 0.2, 0.8, 0.2, 0.8]

/** Ephemeral counters only: no frames, position history, files, or session recording. */
export class TrackingDrill {
  step = 0
  private heldSince: number | null = null
  private lastUpdate: number | null = null
  private previousSample = -1
  private sampleCount = 0
  private visibleMs = 0
  private elapsedMs = 0

  get total(): number { return TARGETS.length }
  get complete(): boolean { return this.step >= this.total }
  get target(): number { return TARGETS[Math.min(this.step, TARGETS.length - 1)] }
  get progress(): string { return `${Math.min(this.step, TARGETS.length)} / ${TARGETS.length}` }
  private started = false
  get hasSignal(): boolean { return this.started }
  get availability(): number { return this.elapsedMs ? this.visibleMs / this.elapsedMs : Number(this.started) }

  update(now: number, sample: DrillSample): { fresh: boolean; visible: boolean; instruction: string } {
    const fresh = recentTrackingSample(sample.sampleTime, now)
    const visible = !sample.paused && fresh && sample.confidence >= TRACKING_CONFIDENCE_SOLID
    const interrupted = this.lastUpdate !== null && now - this.lastUpdate > PAUSE_RESUME_INPUT_WINDOW_MS
    // Setup and connection time must not dilute a new player's availability score.
    if (visible) this.started = true
    if (!this.complete && this.started && !sample.paused && this.lastUpdate !== null) {
      const dt = Math.min(PAUSE_RESUME_INPUT_WINDOW_MS, Math.max(0, now - this.lastUpdate))
      this.elapsedMs += dt
      if (visible) this.visibleMs += dt
    }
    this.lastUpdate = this.started && !sample.paused ? now : null
    if (!visible || interrupted) { this.heldSince = null; this.sampleCount = 0 }
    if (!visible) return { fresh, visible, instruction: 'Tap the ball in the iPhone camera view and keep it inside the playing area.' }
    if (this.complete) return { fresh, visible, instruction: 'Drill complete. Check that the dot followed your ball without jumps.' }
    if (Math.abs(sample.x - this.target) <= 0.12) {
      this.heldSince ??= now
      if (sample.sampleTime !== this.previousSample) { this.sampleCount++; this.previousSample = sample.sampleTime }
      const holdMs = this.step < 3 ? 350 : 60
      if (now - this.heldSince >= holdMs && this.sampleCount >= 3) {
        this.step++; this.heldSince = null; this.sampleCount = 0
      }
    } else { this.heldSince = null; this.sampleCount = 0 }
    const side = this.target < 0.4 ? 'LEFT' : this.target > 0.6 ? 'RIGHT' : 'CENTER'
    return { fresh, visible, instruction: this.complete
      ? 'Drill complete. Check that the dot followed your ball without jumps.'
      : this.step < 3 ? `Move ${side} and hold briefly` : `Quick reversal: move ${side}` }
  }
}
