import { TRACKED_MOVE_MS, TRACKING_CONFIDENCE_SOLID } from './runtime-config'

/** One-on-one hockey. All measurements are in rink units and milliseconds.
 * The goalie and the aiming guide use the very same shot projection.
 * Keys and buttons shoot when told to. A tracked ball has no shot gesture:
 * the puck releases itself once a cut has beaten the goalie. */
export const PENALTY_SHOTS = 5
export const GOALS_TO_WIN = 3
export const NET = {
  halfWidth: 4.35, height: 5.55, depth: 2.85,
  targetX: 3.14, targetY: 1.78, goalieZ: 1.26, contactZ: 2,
  puckStartZ: 8.65, puckEndZ: 6.25, carryX: 2.4,
} as const

export type Side = -1 | 1
export type PenaltyEvent = 'cut' | 'release' | 'goal' | 'save' | 'ready'
export type PenaltyPhase = 'ready' | 'approach' | 'flight' | 'result' | 'complete'
type Controls = 'manual' | 'ball'

export interface Shot {
  originX: number
  originZ: number
  targetX: number
  contactX: number
  contactMs: number
  startGoalieX: number
  finalGoalieX: number
  reactionMs: number
  goal: boolean
  feedback: string
}

const STEP_MS = 5
const PAD_REACH = 1.65
const POST_COVER = 2.22
const RESET_MS = 1850
const COMMIT_MS = [350, 450, 375, 525, 450]
const RECOVERY_MS = [735, 625, 525, 445, 370]
const CENTER_HOLD_MS = 120
const FIRST_MOVE_MS = 24
export const PENALTY_CONFIDENCE = TRACKING_CONFIDENCE_SOLID

export function clamp01(x: number): number { return Math.max(0, Math.min(1, x)) }
export function smoothStep(x: number): number {
  const t = clamp01(x)
  return t * t * (3 - 2 * t)
}
function moveTo(x: number, to: number, step: number): number {
  return x + Math.max(-step, Math.min(step, to - x))
}

export class PenaltySeries {
  phase: PenaltyPhase = 'ready'
  readonly results: boolean[] = []
  goals = 0
  phaseMs = 0
  time = 0
  elapsed = 0
  aim: Side | 0 = 0
  puckX = 0
  goalieX = 0
  goalieLean = 0
  crouch = 0
  committed: Side | 0 = 0
  shot: Shot | null = null
  controls: Controls | null = null
  centered = false
  private centerAt: number | null = null
  private firstSide: Side | 0 = 0
  private firstSideAt = 0
  private remainder = 0
  private heldMs = 0
  private recoverMs = 0
  private lastGoalSide: Side | 0 = 0
  private triedCut = false
  private wasOpen = false

  constructor(
    readonly previousBest = 0,
    private readonly event: (name: PenaltyEvent) => void = () => {},
  ) {}

  get attempt(): number {
    return this.results.length + (this.phase === 'result' || this.phase === 'complete' ? 0 : 1)
  }
  get won(): boolean { return this.goals >= GOALS_TO_WIN }
  get goalieWon(): boolean { return this.goals + PENALTY_SHOTS - this.results.length < GOALS_TO_WIN }
  get clockMs(): number { return 5250 - 250 * (this.attempt - 1) }
  get remainingMs(): number { return Math.max(0, this.clockMs - this.elapsed) }
  get progress(): number { return clamp01(this.elapsed / this.clockMs) }
  get resetProgress(): number {
    return this.phase === 'result' && this.attempt < PENALTY_SHOTS
      ? smoothStep((this.phaseMs - (RESET_MS - 580)) / 580) : 0
  }
  get puckZ(): number { return NET.puckStartZ + (NET.puckEndZ - NET.puckStartZ) * this.progress }
  get open(): boolean {
    if (this.phase !== 'approach') return false
    const x = this.contactX()
    return Math.abs(x - this.diveTarget(x)) > PAD_REACH
  }

  /** A fresh center hold prevents the last cut's follow-through starting the next shot. */
  track(side: Side | 0, confidence: number, now: number): void {
    const choosing = this.phase === 'complete'
    if (!choosing && (this.controls === 'manual' || (this.phase !== 'ready' && this.phase !== 'approach'))) return
    if (confidence < PENALTY_CONFIDENCE) {
      this.loseSignal()
      return
    }
    if ((this.phase === 'ready' || choosing) && !this.centered) {
      if (side) this.centerAt = null
      else {
        this.centerAt ??= now
        this.centered = now - this.centerAt >= CENTER_HOLD_MS
      }
      if (!this.centered) return
    }
    if (choosing) return
    // Reject a one-frame jump while lining up. Once underway, take cuts
    // directly so the confirmation never costs a shooting window.
    if (this.phase === 'ready') {
      if (this.firstSide !== side) {
        this.firstSide = side
        this.firstSideAt = now
      }
      if (!side || now - this.firstSideAt < FIRST_MOVE_MS) return
    }
    if (side && side !== this.aim) this.cut(side, 'ball')
  }

  loseSignal(): void {
    this.centered = false
    this.centerAt = null
    this.firstSide = 0
  }

  cut(side: Side, controls: Controls = 'manual'): void {
    if (this.phase !== 'ready' && this.phase !== 'approach') return
    this.controls = controls
    if (this.phase === 'ready') this.setPhase('approach')
    if (side === this.aim) return
    if (this.aim) this.triedCut = true
    this.heldMs = 0
    this.aim = side
    this.recoverMs = this.committed && this.committed !== side ? RECOVERY_MS[this.attempt - 1] : 0
    this.event('cut')
  }

  shoot(): void {
    if (this.phase !== 'approach') return
    const contactX = this.contactX()
    const finalGoalieX = this.diveTarget(contactX)
    const goal = this.open
    this.shot = {
      originX: this.puckX, originZ: this.puckZ, targetX: NET.targetX * this.aim,
      contactX, contactMs: this.contactMs(), startGoalieX: this.goalieX,
      finalGoalieX, reactionMs: Math.min(this.recoverMs, this.contactMs()), goal,
      feedback: goal ? 'You caught the goalie leaning.'
        : this.wasOpen ? (this.controls === 'ball' ? 'Stay on the open side after the cut.' : 'Shoot sooner after the cut.')
        : this.triedCut ? 'Wait for the goalie to lean, then cut back.'
        : 'Draw the goalie out, then switch sides.',
    }
    this.setPhase('flight')
    this.event('release')
  }

  /** Deterministic substeps keep quick reversals consistent across display rates. */
  update(dt: number): void {
    if (!Number.isFinite(dt) || dt <= 0) return
    this.remainder += dt
    while (this.remainder >= STEP_MS) {
      if (this.phase === 'complete') {
        this.remainder = 0
        return
      }
      this.remainder -= STEP_MS
      this.time += STEP_MS
      this.phaseMs += STEP_MS
      const oldX = this.goalieX
      this.step()
      const velocity = (this.goalieX - oldX) / STEP_MS
      this.goalieLean += (Math.max(-1, Math.min(1, velocity * 140)) - this.goalieLean) * .075
      const low = this.phase === 'flight' || this.phase === 'result' ? 1 - this.resetProgress : this.committed ? .48 : 0
      this.crouch += (low - this.crouch) * .065
    }
  }

  private step(): void {
    if (this.phase === 'ready') {
      this.goalieX = moveTo(this.goalieX, this.lastGoalSide * .42, STEP_MS * .008)
    } else if (this.phase === 'approach') {
      this.elapsed += STEP_MS
      this.heldMs += STEP_MS
      const carrySpeed = this.controls === 'ball' ? 2 * NET.carryX / TRACKED_MOVE_MS : .025
      this.puckX = moveTo(this.puckX, this.aim * NET.carryX, STEP_MS * carrySpeed)
      if (this.recoverMs > 0) {
        this.recoverMs -= STEP_MS
        if (this.recoverMs === 0) {
          this.committed = 0
          this.heldMs = 0
        }
      }
      // Guard the last corner beaten. Repeating the same fake takes a longer
      // hold, but once the goalie bites the timing cue is just as reliable.
      const patience = COMMIT_MS[this.attempt - 1] + (this.lastGoalSide === -this.aim ? 165 : 0)
      if (!this.committed && this.heldMs >= patience) this.committed = this.aim
      // A balanced goalie shuffles. After biting on a fake, the planted
      // skate has to release before the goalie can push the other way.
      const target = this.committed ? POST_COVER * this.committed : .43 * this.aim + .24 * this.lastGoalSide
      const speed = this.committed ? .011 : .005 + this.attempt * .0006
      this.goalieX = moveTo(this.goalieX, target, STEP_MS * speed)
      if (this.open) this.wasOpen = true
      // The ball's shot: carry the puck across, then let it go while the net is open.
      const across = Math.abs(this.puckX - this.aim * NET.carryX) < 1e-6
      if (this.remainingMs === 0 || (this.controls === 'ball' && this.open && across)) this.shoot()
    } else if (this.phase === 'flight') {
      const shot = this.shot!
      const t = (this.phaseMs - shot.reactionMs) / Math.max(1, shot.contactMs - shot.reactionMs)
      this.goalieX = shot.startGoalieX + (shot.finalGoalieX - shot.startGoalieX) * smoothStep(t)
      // Saves resolve at the goalie. Goals resolve only once the puck crosses the line.
      if (this.phaseMs >= (shot.goal ? this.flightMs : shot.contactMs)) {
        this.results.push(shot.goal)
        this.lastGoalSide = shot.goal ? this.aim : 0
        if (shot.goal) this.goals++
        this.setPhase('result')
        this.event(shot.goal ? 'goal' : 'save')
      }
    } else if (this.phase === 'result') {
      const reset = this.resetProgress
      this.goalieX = this.shot!.finalGoalieX * (1 - reset) + this.lastGoalSide * .42 * reset
      if (this.phaseMs < RESET_MS) return
      this.loseSignal()
      if (this.results.length === PENALTY_SHOTS) {
        this.setPhase('complete')
        return
      }
      this.setPhase('ready')
      this.aim = this.committed = 0
      this.elapsed = this.puckX = this.heldMs = this.recoverMs = 0
      this.shot = null
      this.controls = null
      this.wasOpen = this.triedCut = false
      this.event('ready')
    }
  }

  get flightMs(): number {
    return this.shot ? this.shot.contactMs * this.shot.originZ / (this.shot.originZ - NET.contactZ) : 0
  }
  private contactMs(): number { return 250 - 40 * this.progress }
  private contactX(): number {
    return this.puckX + (this.aim * NET.targetX - this.puckX) * (1 - NET.contactZ / this.puckZ)
  }
  private diveTarget(contactX: number): number {
    const reach = Math.max(0, this.contactMs() - this.recoverMs) * (.0098 + .0003 * this.attempt)
    return moveTo(this.goalieX, contactX * .73, reach)
  }

  private setPhase(phase: PenaltyPhase): void {
    this.phase = phase
    this.phaseMs = 0
  }
}
