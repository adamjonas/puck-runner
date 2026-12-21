import type { Lane } from '@shared/protocol'

export const STICKHANDLE_MS = 60_000
export const STICKHANDLE_COUNTDOWN_MS = 3_000
export const ZONE_HIGHLIGHT_MS = 200
/** A phone total may jump after a short Wi-Fi stall. Nobody crosses more often than this between frames. */
export const MAX_CROSSINGS_PER_MESSAGE = 4
/** A ball hidden behind the stick for this long, and at most this many frames, keeps its side. */
export const BLINK_MS = 50
export const BLINK_SAMPLES = 2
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
  /** The phone's running total at the last frame used, or null before the first. */
  private baseline: number | null = null
  private seenAt = -Infinity
  private receivedAt = -Infinity
  private unseen = 0

  constructor(readonly previousBest = 0, private readonly event?: (name: StickhandleEvent) => void) {}

  get elapsed(): number { return Math.max(0, this.time - STICKHANDLE_COUNTDOWN_MS) }
  get remainingMs(): number { return STICKHANDLE_MS - this.elapsed }
  get countdownNumber(): number { return Math.max(0, Math.ceil((STICKHANDLE_COUNTDOWN_MS - this.time) / 1000)) }
  get newBest(): boolean { return this.phase === 'complete' && this.count > this.previousBest }

  /**
   * One frame with a visible ball. `reported` is the phone's own crossing total:
   * when present it decides the count, so a zone visit that never arrived as a
   * frame still scores. Without it the lanes of successive frames are compared.
   */
  track(lane: Lane, now: number, reported?: number, receivedAt = now): void {
    if (this.unseen > 0 && now - this.seenAt > BLINK_MS) this.loseSignal()
    this.seenAt = now
    this.receivedAt = receivedAt
    this.unseen = 0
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
    if (this.phase !== 'counting') return
    const seen: Side = lane === 'center' ? 0 : lane === 'left' ? -1 : 1
    let crossings: number
    if (reported === undefined) {
      this.baseline = null
      crossings = seen !== 0 && this.side !== 0 && this.side !== seen ? 1 : 0
    } else {
      // The phone remembers its previous side even across GO. Until we see
      // a side during this run, a change may have begun before the clock.
      if (this.baseline !== null && reported < this.baseline) this.side = 0
      crossings = this.baseline === null || this.side === 0 ? 0 : reported - this.baseline
      this.baseline = seen !== 0 || this.side !== 0 ? reported : null
    }
    if (seen !== 0) this.side = seen
    // The newest frame can be back over the middle after an odd number of crossings.
    else if (crossings % 2 === 1 && this.side !== 0) this.side = -this.side as Side
    if (crossings === 0) return
    // Cap only the award. The full delta determines the side and is consumed.
    this.count += Math.min(crossings, MAX_CROSSINGS_PER_MESSAGE)
    this.lastCrossSide = this.side
    this.lastCrossAt = this.time
    this.event?.('cross')
  }

  /** One frame without a visible ball. A frame or two behind the stick keeps the side. */
  blink(now: number): void {
    if (++this.unseen > BLINK_SAMPLES || now - this.seenAt > BLINK_MS) this.loseSignal()
  }

  /** Use arrival time for silence between packets. Capture times decide the
   * actual length of a blink, independent of steady processing delay. */
  holding(now: number): boolean {
    return this.unseen > 0 && now - this.receivedAt <= BLINK_MS
  }

  /** Tracking froze or paused: forget the side and what the phone had counted. */
  loseSignal(): void {
    this.side = 0
    this.lastCrossAt = -Infinity
    this.centered = false
    this.centerAt = null
    this.baseline = null
    this.seenAt = -Infinity
    this.receivedAt = -Infinity
    this.unseen = 0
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
