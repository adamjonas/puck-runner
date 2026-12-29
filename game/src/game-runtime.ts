import type { Announcer } from './announcer'
import { playSound, unmuteAudio } from './audio'
import { spawnCoins, updateCoins } from './coins'
import type { GameState } from './game-state'
import type { InputManager } from './input'
import { checkCollisions, spawnObstacle, updateObstacles } from './obstacles'
import {
  BALL_LOST_GRACE_MS,
  recentTrackingSample,
  TRACKING_CONFIDENCE_MIN,
  PAUSE_RESUME_INPUT_WINDOW_MS,
} from './runtime-config'
import type { RunScoringSystem } from './run-scoring-system'
import { pauseGuidance, TrackingRecovery } from './tracking-recovery'
import { PENALTY_CONFIDENCE } from './penalty-series'
import type { TutorialSession } from './tutorial-session'

interface GameRuntimeDependencies {
  announcer: Pick<Announcer, 'announce' | 'update'>
  input: Pick<InputManager, 'expireStaleInput' | 'updateInputRate' | 'inputRate'>
  scoring: Pick<RunScoringSystem, 'update'>
  tutorial: Pick<TutorialSession, 'update'>
}

export class GameRuntime {
  private frameCount = 0
  private fpsTimer = 0
  private trackingLostSince: number | null = null
  private pausedAt: number | null = null
  private resumeScreen: 'playing' | 'tutorial' | 'penalty' | 'stickhandle' | 'rush' = 'playing'
  private recovery = new TrackingRecovery()
  private lastFrameAt: number | null = null

  constructor(
    private readonly state: GameState,
    private readonly deps: GameRuntimeDependencies,
  ) {}

  update(now: number, dt: number): void {
    const gap = this.lastFrameAt === null ? 0 : now - this.lastFrameAt
    this.lastFrameAt = now
    this.state.syncTime(now)
    if (!['playing', 'paused', 'tutorial', 'penalty', 'stickhandle', 'rush'].includes(this.state.screen)) {
      this.trackingLostSince = null
      this.state.ballUnseen = false
      this.pausedAt = null
      this.recovery.reset()
      this.state.trackingRecoveryText = ''
    }
    this.deps.input.expireStaleInput(now)

    if (this.state.screen === 'rush') {
      const run = this.state.rush!
      if (run.phase !== 'complete') {
        if (run.tracked && (!this.state.trackerConnected || !this.state.trackingFresh())) {
          if (!recentTrackingSample(this.state.lastInputTime, now)) run.loseSignal()
          this.trackingLostSince ??= now
          if (now - this.trackingLostSince >= BALL_LOST_GRACE_MS) this.pause(now, 'rush')
        } else {
          this.trackingLostSince = null
          run.update(dt)
        }
      }
      this.finalizeFrame(now)
      return
    }

    if (this.state.screen === 'stickhandle') {
      this.updateStickhandle(now, dt)
      this.finalizeFrame(now)
      return
    }

    if (this.state.screen === 'penalty') {
      this.updatePenalty(now, dt)
      this.finalizeFrame(now)
      return
    }

    if (this.state.screen === 'tutorial') {
      if (this.shouldPauseForLostTracking(now)) this.pause(now, 'tutorial')
      else this.deps.tutorial.update(now, dt)
      this.finalizeFrame(now)
      return
    }

    if (this.state.screen === 'countdown') {
      this.updateCountdown(now, dt)
    }

    if (this.state.screen === 'playing') {
      // A hidden tab draws no frames. The run picks up where it was, no faster.
      if (gap > PAUSE_RESUME_INPUT_WINDOW_MS) this.leaveOut(gap - dt)
      this.updatePlaying(now, dt)
    }

    if (this.state.screen === 'paused') {
      this.updatePaused(now)
    }

    this.finalizeFrame(now)
  }

  private finalizeFrame(now: number): void {
    this.deps.announcer.update(now)
    this.updatePerformanceMetrics(now)
  }

  private updateCountdown(now: number, dt: number): void {
    if (now >= this.state.countdownEnd) {
      this.state.beginPlaying(now)
      unmuteAudio()
      playSound('go')
      this.deps.announcer.announce('🏒 Drop the puck!', null, 5)
      return
    }

    const remaining = Math.ceil((this.state.countdownEnd - now) / 1000)
    const prev = Math.ceil((this.state.countdownEnd - (now - dt)) / 1000)
    if (remaining !== prev && remaining > 0) {
      playSound('countdown')
    }
  }

  private updatePlaying(now: number, dt: number): void {
    this.state.elapsed = now - this.state.startTime
    this.state.updateSpeed()

    const lost = this.shouldPauseForLostTracking(now)
    this.state.ballUnseen = this.trackingLostSince !== null
    if (lost) {
      this.pause(now, 'playing')
      return
    }

    this.state.updatePosition(dt)

    spawnObstacle(this.state, now)
    updateObstacles(this.state, dt)
    spawnCoins(this.state, now)
    updateCoins(this.state, dt)
    this.deps.scoring.update(now, checkCollisions(this.state))
  }

  private updateStickhandle(now: number, dt: number): void {
    const run = this.state.stickhandle!
    if (run.phase === 'complete') return
    const fresh = this.state.trackerConnected && this.state.trackingFresh()
    if (!fresh) {
      // The clock stops at once. The side survives a frame or two behind the stick.
      if (!run.holding(now)) run.loseSignal()
      this.trackingLostSince ??= now
      if (now - this.trackingLostSince >= BALL_LOST_GRACE_MS) this.pause(now, 'stickhandle')
      return
    }
    this.trackingLostSince = null
    run.update(dt)
  }

  private updatePenalty(now: number, dt: number): void {
    const series = this.state.penalty!
    const fresh = this.state.trackingFresh(PENALTY_CONFIDENCE)
    if (!fresh) series.loseSignal()
    if (!fresh && series.controls === 'ball' && series.phase === 'approach') {
      // Freeze immediately so an unseen ball can never trigger the timed shot.
      if (this.shouldPauseForLostTracking(now, PENALTY_CONFIDENCE)) this.pause(now, 'penalty')
      return
    }
    this.trackingLostSince = null
    series.update(dt)
  }

  private shouldPauseForLostTracking(now: number, minimum = TRACKING_CONFIDENCE_MIN): boolean {
    // A silent/disconnected phone and a stream of zero-confidence frames are both loss.
    // Packet arrival is not evidence that the ball is visible.
    if (this.state.lastInputTime <= 0) {
      this.trackingLostSince = null
      return false
    }
    if (this.state.trackingFresh(minimum)) {
      this.trackingLostSince = null
      return false
    }
    this.trackingLostSince ??= recentTrackingSample(this.state.lastInputTime, now) ? now : this.state.lastInputTime
    return now - this.trackingLostSince >= BALL_LOST_GRACE_MS
  }

  private pause(now: number, resumeScreen: 'playing' | 'tutorial' | 'penalty' | 'stickhandle' | 'rush'): void {
    this.state.screen = 'paused'
    this.pausedAt = now
    this.resumeScreen = resumeScreen
    this.recovery.reset()
    this.state.trackingRecoveryText = 'Tracking lost — bring the ball back into view'
  }

  private updatePaused(now: number): void {
    const result = this.recovery.update(now, this.state.lastInputTime, this.state.confidence)
    this.state.trackingRecoveryText = this.state.trackingPause && recentTrackingSample(this.state.lastInputTime, now)
      ? pauseGuidance[this.state.trackingPause] : result.text
    if (!result.ready) return
    this.leaveOut(this.pausedAt === null ? 0 : now - this.pausedAt)
    this.state.resetStickhandling()
    this.state.touchBaseline = null
    this.state.pendingTouches = 0
    this.state.screen = this.resumeScreen
    this.pausedAt = null
    this.trackingLostSince = null
    this.state.trackingRecoveryText = ''
    this.recovery.reset()
  }

  /** Time the run did not see, such as a pause or a hidden tab, moves no clock and earns no points. */
  private leaveOut(duration: number): void {
    this.state.startTime += duration
    if (this.state.transitionEnd > 0) this.state.transitionEnd += duration
    for (const key of ['lastSurvivalTick', 'lastObstacleSpawnTime', 'lastCoinSpawnTime'] as const) {
      if (this.state.run[key] > 0) this.state.run[key] += duration
    }
  }

  private updatePerformanceMetrics(now: number): void {
    this.deps.input.updateInputRate(now)

    this.frameCount++
    if (now - this.fpsTimer >= 1000) {
      this.state.fps = this.frameCount
      this.frameCount = 0
      this.fpsTimer = now
    }
    this.state.inputRate = this.deps.input.inputRate
  }
}
