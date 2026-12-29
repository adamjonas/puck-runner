import type { Lane, TrackingInput } from '@shared/protocol'
import type { GameScreenState } from './game-state-types'
import { recentTrackingSample, TRACKED_MOVE_MS, TRACKING_CONFIDENCE_MIN } from './runtime-config'
import {
  BASE_SCROLL_SPEED as BASE_SCROLL_SPEED_VALUE,
  GAME_OVER_ACTION_HOLD_MS as GAME_OVER_ACTION_HOLD_MS_VALUE,
  GAME_OVER_CENTER_MS,
  LANE_TRANSITION_MS as LANE_TRANSITION_MS_VALUE,
  LANE_TRANSITION_SPEED as LANE_TRANSITION_SPEED_VALUE,
  LANE_X as LANE_X_VALUE,
  MAX_MULTIPLIER as MAX_MULTIPLIER_VALUE,
  SPEED_RAMP_RATE as SPEED_RAMP_RATE_VALUE,
  STREAK_FOR_MULTIPLIER as STREAK_FOR_MULTIPLIER_VALUE,
} from './game-state-config'
import {
  applyCoinCollection,
  computeSpeed,
  createResetStateValues,
  createRunState as createRunStateValue,
  getCurrentSpeed,
  resolveLifeLost,
  updateAvatarPosition,
  updateGameOverActionState,
} from './game-state-logic'
import type { Coin, GameOverAction, Obstacle, RunState } from './game-state-types'
import { resetCoin, resetObstacle } from './world-entities'
import { PenaltySeries, type PenaltyEvent, type PenaltyMode } from './penalty-series'
import { DefenderRush, type RushEvent } from './defender-rush'
import { BLINK_MS, StickhandleRun, type StickhandleEvent } from './stickhandle-run'
export type { Coin, GameOverAction, Obstacle, RunState } from './game-state-types'

/**
 * Central GameState — single source of truth for all mutable game state.
 *
 * State machine:
 *   title → countdown → playing → game_over → title
 *                          ↕
 *                       paused
 */

export class GameState {
  private _now = 0

  // Screen state
  screen: GameScreenState = 'title'
  penalty: PenaltySeries | null = null
  stickhandle: StickhandleRun | null = null
  rush: DefenderRush | null = null

  // Tutorial
  tutorialActive = false
  tutorialText = ''

  // Avatar position (0.0 = left edge, 1.0 = right edge)
  avatarX = 0.5
  targetAvatarX = 0.5
  private laneTravelMs = LANE_TRANSITION_MS_VALUE
  lane: Lane = 'center'
  isTransitioning = false
  transitionEnd = 0

  // Raw tracker input
  rawX = 0.5
  rawY = 0.5
  confidence = 0

  // Tracker connection
  relayConnected = false
  trackerConnected = false
  trackingPause: TrackingInput['trackingPause']
  cameraConfidence = 0
  playerView = false
  cameraFacingPlayer = false
  /** Estimated capture time on the browser clock, or 0 before the first sample. */
  lastInputTime = 0
  trackingFresh(minimum = TRACKING_CONFIDENCE_MIN, now = this.now): boolean {
    return !this.trackingPause && this.confidence >= minimum && recentTrackingSample(this.lastInputTime, now)
  }
  trackingRecoveryText = ''
  /** A run is in play and the phone does not see the ball. Nothing can hit the skater until it does. */
  ballUnseen = false
  lastHitTime = -Infinity

  // Timing
  startTime = 0
  elapsed = 0
  countdownEnd = 0

  // Score
  score = 0
  lives = 3
  highScore = 0
  /** The run that just ended beat the skater's own best. */
  isNewHighScore = false
  /** It beat every saved player's best as well. */
  isTopScore = false
  /** The best run of the skater who is playing. Null for a guest. */
  personalBest: number | null = null
  /** A hold on the run's result screen chooses nothing until the ball has rested at center. */
  gameOverCentered = false
  private gameOverCenterAt: number | null = null
  private gameOverUnseenAt: number | null = null

  // Speed (increases over time)
  speed = 1.0 // multiplier, starts at 1.0
  static readonly BASE_SCROLL_SPEED = BASE_SCROLL_SPEED_VALUE
  static readonly SPEED_RAMP_RATE = SPEED_RAMP_RATE_VALUE

  // Stickhandling
  stickhandlingActive = false
  stickhandlingFrequency = 0
  stickhandlingStreakStart = 0
  stickhandlingLastActiveTime = 0
  pendingTouches = 0
  touchStreak = 0
  lastTouchTime = 0
  touchBaseline: number | null = null
  touchSimulation: { since: number; paid: number } | null = null

  // Coin streaks & multiplier
  coinStreak = 0
  multiplier = 1
  static readonly STREAK_FOR_MULTIPLIER = STREAK_FOR_MULTIPLIER_VALUE
  static readonly MAX_MULTIPLIER = MAX_MULTIPLIER_VALUE

  lastCoinCollectTime = 0

  // Obstacles & coins (managed by spawner, rendered by renderer)
  obstacles: Obstacle[] = []
  coins: Coin[] = []

  // Player profile
  playerName = ''

  // Game-over gesture selection
  gameOverAction: GameOverAction = null
  gameOverActionStartedAt = 0
  gameOverActionProgress = 0

  // Debug
  fps = 0
  inputRate = 0
  latency = 0
  trackingDelayMs: number | null = null
  latencyBreakdown = ''

  // Per-run timers and flags
  run: RunState = createRunStateValue()

  // Lane positions (X coordinate for each lane center)
  static readonly LANE_X: Record<Lane, number> = LANE_X_VALUE
  static readonly LANE_TRANSITION_SPEED = LANE_TRANSITION_SPEED_VALUE
  static readonly LANE_TRANSITION_MS = LANE_TRANSITION_MS_VALUE
  static readonly GAME_OVER_ACTION_HOLD_MS = GAME_OVER_ACTION_HOLD_MS_VALUE

  static createRunState(): RunState {
    return createRunStateValue()
  }

  get now(): number {
    return this._now
  }

  syncTime(now: number): void {
    this._now = now
  }

  get currentSpeed(): number {
    return getCurrentSpeed(this.speed)
  }

  /** World-space travel for this frame, shared by physics and rendering. */
  scrollDistance(dtMs: number): number {
    return this.currentSpeed * dtMs / 1000
  }

  get isLaneTransitioning(): boolean {
    return this.now < this.transitionEnd
  }

  reset(): void {
    this.penalty = null
    this.stickhandle = null
    this.rush = null
    this.trackingRecoveryText = ''
    // A disconnected tracker can pause the current run. A later keyboard
    // run must not inherit its stale input and immediately pause again.
    if (!this.trackerConnected) this.lastInputTime = 0
    this.lastHitTime = -Infinity
    Object.assign(this, createResetStateValues())
    this.resetWorldObjects()
  }

  start(now: number): void {
    this.startCountdown(now)
  }

  startCountdown(now: number): void {
    this.syncTime(now)
    this.reset()
    this.screen = 'countdown'
    this.countdownEnd = now + 3000
  }

  startPenalty(previousBest = 0, onEvent?: (name: PenaltyEvent) => void, mode: PenaltyMode = 'solo'): void {
    this.reset()
    this.penalty = new PenaltySeries(previousBest, onEvent, mode)
    this.screen = 'penalty'
  }

  startRush(previousBest = 0, onEvent?: (name: RushEvent) => void): void {
    this.reset()
    this.rush = new DefenderRush(this.trackerConnected, previousBest, onEvent)
    this.screen = 'rush'
  }

  startStickhandle(previousBest = 0, onEvent?: (name: StickhandleEvent) => void): void {
    this.reset()
    this.stickhandle = new StickhandleRun(previousBest, onEvent)
    this.screen = 'stickhandle'
  }

  enterTutorial(now: number, speed: number): void {
    this.syncTime(now)
    this.reset()
    this.screen = 'tutorial'
    this.tutorialActive = true
    this.startTime = now
    this.speed = speed
  }

  resetStickhandling(): void {
    this.stickhandlingActive = false
    this.stickhandlingFrequency = 0
    this.stickhandlingStreakStart = 0
    this.stickhandlingLastActiveTime = 0
    this.touchSimulation = null
  }

  beginPlaying(now: number): void {
    this.syncTime(now)
    this.screen = 'playing'
    this.startTime = now
    this.elapsed = 0
    this.resetStickhandling()
    this.run.lastSurvivalTick = now
    this.touchBaseline = null
    this.pendingTouches = 0
  }

  setLane(lane: Lane, now: number, control: 'keyboard' | 'ball' = 'keyboard'): void {
    this.syncTime(now)
    if (this.lane !== lane) {
      this.lane = lane
      this.targetAvatarX = GameState.LANE_X[lane]
      this.laneTravelMs = control === 'ball' ? TRACKED_MOVE_MS : GameState.LANE_TRANSITION_MS
      this.transitionEnd = now + GameState.LANE_TRANSITION_MS
    }
  }

  updatePosition(dt: number): void {
    // Speed up the visual response without taking away collision protection.
    const moveStart = this.transitionEnd - GameState.LANE_TRANSITION_MS
    this.avatarX = updateAvatarPosition(this.avatarX, this.targetAvatarX, dt, moveStart + this.laneTravelMs - this.now)
  }

  updateSpeed(): void {
    this.speed = computeSpeed(this.elapsed)
  }

  addScore(points: number): void {
    this.score += points * this.multiplier
  }

  collectCoin(now: number): void {
    this.syncTime(now)
    const nextState = applyCoinCollection({
      coinStreak: this.coinStreak,
      multiplier: this.multiplier,
    })
    this.coinStreak = nextState.coinStreak
    this.multiplier = nextState.multiplier
    this.score += nextState.scoreDelta
    this.lastCoinCollectTime = now
  }

  updateGameOverAction(lane: Lane | null, confidence: number): GameOverAction | null {
    const nextState = updateGameOverActionState({
      screen: this.rush?.phase === 'complete' || this.penalty?.phase === 'complete' || this.stickhandle?.phase === 'complete' ? 'game_over' : this.screen,
      now: this.now,
      lane,
      confidence,
      gameOverAction: this.gameOverAction,
      gameOverActionStartedAt: this.gameOverActionStartedAt,
    })
    this.gameOverAction = nextState.action
    this.gameOverActionStartedAt = nextState.startedAt
    this.gameOverActionProgress = nextState.progress
    return nextState.resolvedAction
  }

  breakStreak(): void {
    this.coinStreak = 0
    this.multiplier = 1
  }

  loseLife(): void {
    this.lastHitTime = this.now
    const result = resolveLifeLost({
      lives: this.lives,
      score: this.score,
      highScore: this.highScore,
      personalBest: this.personalBest,
    })
    this.lives = result.lives
    this.screen = result.screen
    this.highScore = result.highScore
    this.isNewHighScore = result.isNewHighScore
    this.isTopScore = result.isTopScore
    if (result.screen === 'game_over') this.loseGameOverCenter()
  }

  /**
   * The lane a run ended in must never choose replay or menu, so the ball has
   * to rest at center first. So does a ball that was lost and put back down.
   * `lane` is null while the ball is not clearly seen.
   */
  trackGameOverCenter(lane: Lane | null): boolean {
    if (lane === null) {
      this.gameOverUnseenAt ??= this.now
      if (this.now - this.gameOverUnseenAt > BLINK_MS) this.gameOverCentered = false
      this.gameOverCenterAt = null
      return this.gameOverCentered
    }
    this.gameOverUnseenAt = null
    if (this.gameOverCentered) return true
    if (lane !== 'center') this.gameOverCenterAt = null
    else {
      this.gameOverCenterAt ??= this.now
      this.gameOverCentered = this.now - this.gameOverCenterAt >= GAME_OVER_CENTER_MS
    }
    return this.gameOverCentered
  }

  loseGameOverCenter(): void {
    this.gameOverCentered = false
    this.gameOverCenterAt = this.gameOverUnseenAt = null
  }

  resetWorldObjects(): void {
    for (const obstacle of this.obstacles) {
      resetObstacle(obstacle)
    }
    for (const coin of this.coins) {
      resetCoin(coin)
    }
  }
}
