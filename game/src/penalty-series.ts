import { TRACKED_MOVE_MS, TRACKING_CONFIDENCE_SOLID } from './runtime-config'
import { PenaltyDuel } from './penalty-duel'

/** One-on-one hockey. All measurements are in rink units and milliseconds.
 * The goalie and the aiming guide use the very same shot projection.
 * A tracked attempt releases at zero. Manual practice can also shoot early. */
export const PENALTY_SHOTS = 5
export const GOALS_TO_WIN = 3
export const NET = {
  halfWidth: 4.35, height: 5.55, depth: 2.85,
  targetX: 3.14, targetY: 1.78, goalieZ: 1.26, contactZ: 2,
  puckStartZ: 35, puckEndZ: 6.25, carryX: 2.4,
} as const

export type Side = -1 | 1
export type PenaltyMode = 'solo' | 'duel'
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
// Allow time to see the lean and physically move the ball before the automatic shot.
const BALL_REACTION_MS = 350
const CENTER_HOLD_MS = 120
// Passing the puck to the other skater can take it through center.
const HANDOFF_HOLD_MS = 500
const FIRST_MOVE_MS = 24
export const PENALTY_CONFIDENCE = TRACKING_CONFIDENCE_SOLID

export function clamp01(x: number): number { return Math.max(0, Math.min(1, x)) }
export function smoothStep(x: number): number {
  const t = clamp01(x)
  return t * t * (3 - 2 * t)
}

/** Distance from the goal line, starting on the center stripe. */
export function carryDepth(progress: number): number {
  return NET.puckStartZ + (NET.puckEndZ - NET.puckStartZ) * progress
}
function moveTo(x: number, to: number, step: number): number {
  return x + Math.max(-step, Math.min(step, to - x))
}

export class PenaltySeries {
  readonly duel: PenaltyDuel | null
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
  centerProgress = 0
  private centerAt: number | null = null
  private firstSide: Side | 0 = 0
  private firstSideAt = 0
  private remainder = 0
  private heldMs = 0
  private recoverMs = 0
  private soloLastGoalSide: Side | 0 = 0
  private triedCut = false
  private wasOpen = false

  constructor(
    readonly previousBest = 0,
    private readonly event: (name: PenaltyEvent) => void = () => {},
    readonly mode: PenaltyMode = 'solo',
  ) {
    this.duel = mode === 'duel' ? new PenaltyDuel(PENALTY_SHOTS) : null
  }

  get attempt(): number {
    return this.results.length + (this.phase === 'result' || this.phase === 'complete' ? 0 : 1)
  }
  get centered(): boolean { return this.centerProgress === 1 }
  private get lastGoalSide(): Side | 0 { return this.duel?.shooter.lastGoalSide ?? this.soloLastGoalSide }
  get won(): boolean { return !this.duel && this.goals >= GOALS_TO_WIN }
  get goalieWon(): boolean { return !this.duel && this.goals + PENALTY_SHOTS - this.results.length < GOALS_TO_WIN }
  private get finished(): boolean { return this.duel ? !!this.duel.winner : this.results.length === PENALTY_SHOTS }
  private get difficulty(): number { return Math.min(PENALTY_SHOTS, this.duel?.round ?? this.attempt) }
  get clockMs(): number { return 5250 - 250 * (this.difficulty - 1) }
  get remainingMs(): number { return Math.max(0, this.clockMs - this.elapsed) }
  get progress(): number { return clamp01(this.elapsed / this.clockMs) }
  private get recoveryWindowMs(): number {
    return RECOVERY_MS[this.difficulty - 1] + (this.controls === 'ball' ? BALL_REACTION_MS : 0)
  }
  get resetProgress(): number {
    return this.phase === 'result' && !this.finished
      ? smoothStep((this.phaseMs - (RESET_MS - 580)) / 580) : 0
  }
  get puckZ(): number { return carryDepth(this.progress) }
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
      if (side) this.loseSignal()
      else {
        this.centerAt ??= now
        const hold = this.duel && !choosing ? HANDOFF_HOLD_MS : CENTER_HOLD_MS
        this.centerProgress = clamp01((now - this.centerAt) / hold)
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
    this.centerProgress = 0
    this.centerAt = null
    this.firstSide = 0
  }

  cut(side: Side, controls: Controls = 'manual'): void {
    if (this.phase !== 'ready' && this.phase !== 'approach') return
    if (this.controls && this.controls !== controls) return
    this.controls = controls
    if (this.phase === 'ready') this.setPhase('approach')
    if (side === this.aim) return
    if (this.aim) this.triedCut = true
    this.heldMs = 0
    this.aim = side
    this.recoverMs = this.committed && this.committed !== side ? this.recoveryWindowMs : 0
    this.event('cut')
  }

  shoot(): void {
    if (this.phase !== 'approach' || (this.controls === 'ball' && this.remainingMs > 0)) return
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
      const patience = COMMIT_MS[this.difficulty - 1] + (this.lastGoalSide === -this.aim ? 165 : 0)
      // In a timed attempt the goalie shadows the early moves. Only give
      // the cut cue when the opening can last through the release.
      const inRange = this.controls === 'manual' || this.remainingMs <= this.recoveryWindowMs
      if (!this.committed && inRange && this.heldMs >= patience) this.committed = this.aim
      // A balanced goalie shuffles. After biting on a fake, the planted
      // skate has to release before the goalie can push the other way.
      const target = this.committed ? POST_COVER * this.committed : .43 * this.aim + .24 * this.lastGoalSide
      const speed = this.committed ? .011 : .005 + this.difficulty * .0006
      this.goalieX = moveTo(this.goalieX, target, STEP_MS * speed)
      if (this.open) this.wasOpen = true
      if (this.remainingMs === 0) this.shoot()
    } else if (this.phase === 'flight') {
      const shot = this.shot!
      const t = (this.phaseMs - shot.reactionMs) / Math.max(1, shot.contactMs - shot.reactionMs)
      this.goalieX = shot.startGoalieX + (shot.finalGoalieX - shot.startGoalieX) * smoothStep(t)
      // Saves resolve at the goalie. Goals resolve only once the puck crosses the line.
      if (this.phaseMs >= (shot.goal ? this.flightMs : shot.contactMs)) {
        this.results.push(shot.goal)
        const goalSide = shot.goal ? this.aim : 0
        if (this.duel) this.duel.record(goalSide)
        else this.soloLastGoalSide = goalSide
        if (shot.goal) this.goals++
        this.setPhase('result')
        this.event(shot.goal ? 'goal' : 'save')
      }
    } else if (this.phase === 'result') {
      const reset = this.resetProgress
      const nextSide = this.duel?.goalie.lastGoalSide ?? this.lastGoalSide
      this.goalieX = this.shot!.finalGoalieX * (1 - reset) + nextSide * .42 * reset
      if (this.phaseMs < RESET_MS) return
      this.loseSignal()
      if (this.finished) {
        this.setPhase('complete')
        return
      }
      this.duel?.changeEnds()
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
    const reach = Math.max(0, this.contactMs() - this.recoverMs) * (.0098 + .0003 * this.difficulty)
    return moveTo(this.goalieX, contactX * .73, reach)
  }

  private setPhase(phase: PenaltyPhase): void {
    this.phase = phase
    this.phaseMs = 0
  }
}
