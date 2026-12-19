import type { Lane } from '@shared/protocol'

export const STICKHANDLE_MS = 60_000
export const STICKHANDLE_COUNTDOWN_MS = 3_000
export const ZONE_HIGHLIGHT_MS = 200
export type StickhandlePhase = 'countdown' | 'counting' | 'complete'
export type StickhandleEvent = 'tick' | 'go' | 'cross' | 'complete'
type Side = -1 | 0 | 1

/** The runtime supplies only fresh playing time, never time spent waiting for a ball. */
export class StickhandleRun {
  phase: StickhandlePhase = 'countdown'
  count = 0
  time = 0
  side: Side = 0
  lastCrossSide: Side = 0
  lastCrossAt = -Infinity
  centered = false
  private centerAt: number | null = null
  private nextTick = 0

  constructor(readonly previousBest = 0, private readonly event?: (name: StickhandleEvent) => void) {}

  get elapsed(): number { return Math.max(0, this.time - STICKHANDLE_COUNTDOWN_MS) }
  get remainingMs(): number { return STICKHANDLE_MS - this.elapsed }
  get countdownNumber(): number { return Math.max(0, Math.ceil((STICKHANDLE_COUNTDOWN_MS - this.time) / 1000)) }
  get newBest(): boolean { return this.phase === 'complete' && this.count > this.previousBest }

  track(lane: Lane, now: number): void {
    if (this.phase === 'complete') {
      // A player's last crossing must never choose a result action.
      if (!this.centered) {
        if (lane !== 'center') this.centerAt = null
        else {
          this.centerAt ??= now
          this.centered = now - this.centerAt >= 120
        }
      }
      return
    }
    if (this.phase !== 'counting' || lane === 'center') return
    const side = lane === 'left' ? -1 : 1
    const crossed = this.side !== 0 && this.side !== side
    this.side = side
    if (!crossed) return
    this.count++
    this.lastCrossSide = side
    this.lastCrossAt = this.time
    this.event?.('cross')
  }

  loseSignal(): void {
    this.side = 0
    this.lastCrossAt = -Infinity
    this.centered = false
    this.centerAt = null
  }

  update(dt: number): void {
    if (this.phase === 'complete' || !Number.isFinite(dt) || dt <= 0) return
    this.time = Math.min(STICKHANDLE_COUNTDOWN_MS + STICKHANDLE_MS, this.time + dt)
    while (this.nextTick <= this.time && this.nextTick < STICKHANDLE_COUNTDOWN_MS) {
      this.nextTick += 1000
      this.event?.('tick')
    }
    if (this.phase === 'countdown' && this.time >= STICKHANDLE_COUNTDOWN_MS) {
      this.phase = 'counting'
      this.event?.('go')
    }
    if (this.remainingMs === 0) {
      this.phase = 'complete'
      this.event?.('complete')
    }
  }
}
