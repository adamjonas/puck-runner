import type { Lane } from '@shared/protocol'
import { RushDeke } from './rush-deke'
import { redirectDefender, type Threat } from './rush-motion'
import { BLINK_MS, BLINK_SAMPLES } from './stickhandle-run'

export const ZONES: readonly Lane[] = ['left', 'center', 'right']
export type RushEvent = 'tick' | 'attack' | 'cross' | 'clear' | 'hit' | 'complete'
type Phase = 'countdown' | 'attack' | 'result' | 'complete'

export const RUSH_WAVES = 15
const FIRST_APPROACH_MS = 2300
const LAST_APPROACH_MS = 900
const LAST_DEKE_WAVE = 6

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
  deke: RushDeke | null = null
  private lastWing: 'left' | 'right' = 'right'
  private seenAt = -Infinity
  private unseen = 0
  private centerAt: number | null = null
  centered = false
  private readonly firstSide = Math.random() < .5 ? -1 : 1

  constructor(readonly tracked: boolean, readonly previousBest = 0, private readonly emit?: (event: RushEvent) => void) {}

  // Adding waves extends the double teams without moving the stickhandling drills.
  private get doubleTeamsOnly(): boolean { return this.wave > LAST_DEKE_WAVE }
  get kind(): 'dodge' | 'trap' | 'stickhandle' {
    if (this.deke) return 'stickhandle'
    return this.doubleTeamsOnly || this.wave === 5 ? 'trap' : 'dodge'
  }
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
  get ready(): boolean { return this.deke?.complete ?? !this.blocked(this.lane) }
  get newBest(): boolean { return this.phase === 'complete' && this.score > this.previousBest }
  blocked(lane: Lane): boolean { return this.threats.some(t => t.lane === lane) }

  /** Keyboard practice. With a phone connected the ball decides the zone. */
  move(lane: Lane): void {
    if (!this.tracked && this.phase !== 'complete') this.setLane(lane)
  }

  /** One frame with a visible ball, in the zone the phone reported. */
  track(lane: Lane, now: number): void {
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
    this.setLane(lane, now)
  }

  private setLane(lane: Lane, sampleMs?: number): void {
    this.lane = lane
    const deke = this.deke
    if (this.phase !== 'attack' || !deke?.visit(lane, sampleMs)) return
    if (deke.complete) {
      const unused = ZONES.find(zone => !deke.pair.includes(zone))!
      redirectDefender(this.threats[0], unused, this.phaseMs, this.approachMs, this.time)
    }
    this.emit?.('cross')
  }

  blink(now: number): void {
    if (++this.unseen > BLINK_SAMPLES || now - this.seenAt > BLINK_MS) this.loseSignal()
    this.centerAt = null
  }

  loseSignal(): void {
    this.centerAt = null
    this.centered = false
    this.seenAt = -Infinity
    if (this.tracked) this.deke?.loseSignal()
  }

  private startDeke(side: number): RushDeke | null {
    // Give the widest pair the longest window. Start the next pair on
    // the player's wing, then use the other wing for the final deke.
    if (this.wave === 2) return new RushDeke(['left', 'right'], this.origin)
    if (this.wave === 4) {
      const left = this.origin === 'left' || (this.origin === 'center' && side < 0)
      this.lastWing = left ? 'right' : 'left'
      return new RushDeke(left ? ['left', 'center'] : ['center', 'right'], this.origin)
    }
    if (this.wave === LAST_DEKE_WAVE) {
      return new RushDeke(this.lastWing === 'left' ? ['left', 'center'] : ['center', 'right'], this.origin)
    }
    return null
  }

  private launch(): void {
    this.origin = this.lane
    const side = this.firstSide * (this.wave % 2 ? 1 : -1)
    this.deke = this.startDeke(side)
    if (this.kind === 'trap') {
      // A successful wave five sets up the player on a valid starting zone.
      const choices = ZONES.filter(lane => lane !== this.origin &&
        (this.doubleTeamsOnly || lane === 'center' || lane === this.lastWing))
      const open = choices[Math.floor(Math.random() * choices.length)]
      // Alternate tight and wide approaches without changing time to contact.
      const spread = this.doubleTeamsOnly && this.wave % 2 === 1 ? .65 : 1.8
      this.threats = ZONES.filter(lane => lane !== open)
        .map((lane, i) => ({ lane, from: i ? spread : -spread }))
    } else {
      const lane = this.deke && !this.deke.pair.includes(this.origin) ? this.deke.pair[0] : this.origin
      this.threats = [{ lane, from: side * (this.wave % 4 === 0 ? .45 : 1.72) }]
    }
    this.phase = 'attack'
    this.emit?.('attack')
  }

  update(dt: number): void {
    if (!Number.isFinite(dt)) return
    while (dt > 0 && this.phase !== 'complete') {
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
        if (clear) this.score++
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
