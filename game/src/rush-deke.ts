import type { Lane } from '@shared/protocol'

// Confirm a zone across frames without delaying the puck or ordinary dodges.
const CONFIRM_MS = 24

/** One trip out and back. Only the two marked endpoints matter, so a pass
 * through center between left and right is neither a hit nor a reset. */
export class RushDeke {
  crossings = 0
  private last: Lane | null
  private pending: Lane | null = null
  private pendingAt = 0

  constructor(readonly pair: readonly [Lane, Lane], origin: Lane) {
    this.last = pair.includes(origin) ? origin : null
  }

  get complete(): boolean { return this.crossings === 2 }
  get next(): Lane | null {
    if (this.complete || !this.last) return null
    return this.last === this.pair[0] ? this.pair[1] : this.pair[0]
  }

  /** Keep earned crossings but never count travel while the ball was missing. */
  loseSignal(): void {
    this.pending = this.last = null
  }

  /** A key or button is a deliberate arrival. Phone samples need confirmation. */
  visit(lane: Lane, sampleMs?: number): boolean {
    if (this.complete) return false
    if (!this.pair.includes(lane) || lane === this.last) {
      this.pending = null
      return false
    }
    if (sampleMs !== undefined) {
      if (this.pending !== lane) {
        this.pending = lane
        this.pendingAt = sampleMs
      }
      if (sampleMs - this.pendingAt < CONFIRM_MS) return false
    }
    this.pending = null
    const crossed = this.last !== null
    this.last = lane
    if (crossed) this.crossings++
    return crossed
  }
}
