import type { Lane } from '@shared/protocol'
import { redirectDefender, type Threat } from './rush-motion'
import { resolveTouchDelta } from './scoring-rules'
import { BLINK_MS, BLINK_SAMPLES } from './stickhandle-run'

export const ZONES: readonly Lane[] = ['left', 'center', 'right']
export type RushEvent = 'tick' | 'attack' | 'touch' | 'clear' | 'hit' | 'complete'
type Phase = 'countdown' | 'attack' | 'result' | 'complete'

// The faster half only asks for one move into the open zone.
const firstHalf = [
  { kind: 'dodge' },
  { kind: 'dodge' },
  { kind: 'protect', reversals: 2 },
  { kind: 'dodge' },
  { kind: 'trap' },
  { kind: 'protect', reversals: 3 },
] as const
const zonePlay = { kind: 'trap' } as const

export const RUSH_WAVES = firstHalf.length * 2
const FIRST_APPROACH_MS = 2800
const LAST_APPROACH_MS = 680

export class DefenderRush {
  phase: Phase = 'countdown'
  phaseMs = 0
  time = 0
  wave = 1
  lane: Lane = 'center'
  origin: Lane = 'center'
  readonly results: boolean[] = []
  threats: Threat[] = []
  score = 0
  protects = 0
  touches = 0
  private baseline: number | null = null
  private hasCounter = false
  private seenAt = -Infinity
  private unseen = 0
  private centerAt: number | null = null
  centered = false
  private readonly firstSide = Math.random() < .5 ? -1 : 1

  constructor(readonly tracked: boolean, readonly previousBest = 0, private readonly emit?: (event: RushEvent) => void) {}

  get secondHalf(): boolean { return this.wave > firstHalf.length }
  private get play() { return this.secondHalf ? zonePlay : firstHalf[this.wave - 1] }
  get kind() { return this.play.kind }
  get required(): number { return this.play.kind === 'protect' ? this.play.reversals : 0 }
  get rampProgress(): number { return (this.wave - 1) / (RUSH_WAVES - 1) }
  get approachMs(): number {
    // Round each deadline independently so the last wave hits the target exactly.
    return Math.round(FIRST_APPROACH_MS - (FIRST_APPROACH_MS - LAST_APPROACH_MS) * this.rampProgress)
  }
  get duration(): number {
    if (this.phase === 'countdown') return 3000
    if (this.phase === 'result') return 1100 - 30 * (this.wave - 1)
    if (this.phase === 'complete') return 0
    return this.approachMs
  }
  get ready(): boolean {
    return this.kind === 'protect' ? this.lane === this.origin && this.touches >= this.required : !this.blocked(this.lane)
  }
  get needsCounter(): boolean {
    return this.tracked && this.phase === 'attack' && this.kind === 'protect' && !this.hasCounter
  }
  get newBest(): boolean { return this.phase === 'complete' && this.score > this.previousBest }
  blocked(lane: Lane): boolean { return this.threats.some(t => t.lane === lane) }

  move(lane: Lane): void {
    if (!this.tracked && this.phase !== 'complete') this.setLane(lane)
  }

  handle(): void {
    if (!this.tracked) this.addTouches(1)
  }

  private setLane(lane: Lane): void {
    if (lane !== this.lane) {
      this.baseline = null
      if (this.phase === 'attack') {
        if (this.kind === 'protect' && this.ready) this.aimCheck(this.origin)
        this.touches = 0
      }
    }
    this.lane = lane
  }

  private aimCheck(lane: Lane): void {
    redirectDefender(this.threats[0], lane, this.phaseMs, this.approachMs, this.time)
  }

  private addTouches(count: number): void {
    if (this.phase !== 'attack' || this.kind !== 'protect' || this.lane !== this.origin ||
        !count || this.touches === this.required) return
    this.touches = Math.min(this.required, this.touches + count)
    if (this.ready) {
      // A wing fake draws the defender into the middle. In the middle,
      // make them bite back toward the wing they came from.
      const wing = this.threats[0].from < 0 ? 'left' : 'right'
      this.aimCheck(this.origin === 'center' ? wing : 'center')
    }
    this.emit?.('touch')
  }

  track(lane: Lane, reported: number | undefined, now: number): void {
    if (this.phase === 'complete') {
      if (!this.centered) {
        if (lane !== 'center') this.centerAt = null
        else {
          this.centerAt ??= now
          this.centered = now - this.centerAt >= 120
        }
      }
      return
    }
    if (!this.tracked) return
    if (this.unseen && now - this.seenAt > BLINK_MS) this.loseSignal()
    this.seenAt = now
    this.unseen = 0
    this.hasCounter = reported !== undefined
    this.setLane(lane)
    if (this.phase !== 'attack' || this.kind !== 'protect' || lane !== this.origin) return
    // Establish a fresh reference on entry. The phone owns reversal detection.
    const delta = resolveTouchDelta({ reported, baseline: this.baseline })
    this.baseline = delta.baseline
    this.addTouches(delta.paid)
  }

  blink(now: number): void {
    if (++this.unseen > BLINK_SAMPLES || now - this.seenAt > BLINK_MS) this.loseSignal()
    this.centerAt = null
  }

  loseSignal(): void {
    this.baseline = null
    this.centerAt = null
    this.centered = false
    this.seenAt = -Infinity
  }

  private launch(): void {
    this.origin = this.lane
    this.touches = 0
    this.baseline = null
    const side = this.firstSide * (this.wave % 2 ? 1 : -1)
    if (this.kind === 'trap') {
      const choices = ZONES.filter(lane => lane !== this.origin)
      const open = choices[Math.floor(Math.random() * choices.length)]
      // Alternate tight and wide approaches without changing time to contact.
      const spread = this.secondHalf && this.wave % 2 === 1 ? .65 : 1.8
      this.threats = ZONES.filter(lane => lane !== open)
        .map((lane, i) => ({ lane, from: i ? spread : -spread }))
    } else {
      this.threats = [{ lane: this.origin, from: side * (this.wave % 4 === 0 ? .45 : 1.72) }]
    }
    this.phase = 'attack'
    this.emit?.('attack')
  }

  update(dt: number): void {
    if (!Number.isFinite(dt)) return
    while (dt > 0 && this.phase !== 'complete' && !this.needsCounter) {
      const duration = this.duration
      const step = Math.min(dt, duration - this.phaseMs)
      const before = this.phaseMs
      this.phaseMs += step
      this.time += step
      dt -= step
      if (this.phase === 'countdown' && this.phaseMs < duration &&
          Math.floor(before / 1000) !== Math.floor(this.phaseMs / 1000)) this.emit?.('tick')
      if (this.phaseMs < duration) break
      this.phaseMs = 0
      if (this.phase === 'countdown') this.launch()
      else if (this.phase === 'attack') {
        const clear = this.ready
        this.results.push(clear)
        if (clear) {
          this.score++
          if (this.kind === 'protect') this.protects++
        }
        this.phase = 'result'
        this.emit?.(clear ? 'clear' : 'hit')
      } else if (this.wave === RUSH_WAVES) {
        this.phase = 'complete'
        this.emit?.('complete')
      } else {
        this.wave++
        this.launch()
      }
    }
  }
}
