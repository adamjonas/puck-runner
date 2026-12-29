import type { CollisionResult } from './obstacles'
import { collectCoins } from './coins'
import { GameState } from './game-state'
import { muteAudio, playSound } from './audio'
import { recordRunResult } from './profiles'
import {
  Announcer,
  announceFirstCoin,
  announceLifeLost,
  announceMultiplier5x,
  announceSpeedMilestone,
} from './announcer'
import {
  resolveCoinCollectionEffects,
  resolveHitEffects,
  resolveSpeedAnnouncements,
  resolveSurvivalScore,
  TOUCH_POINTS,
  type ScoringAnnouncement,
} from './scoring-rules'

export class RunScoringSystem {
  constructor(
    private readonly state: GameState,
    private readonly announcer: Announcer,
  ) {}

  resetSession(): void {
    this.announcer.clear()
  }

  update(now: number, collisionResult: CollisionResult): void {
    if (collisionResult === 'hit') {
      this.handleHit()
      if (this.state.screen === 'game_over') {
        return
      }
    }

    this.collectPlayingCoins()
    this.payTouches(now)
    this.updateSurvivalScore(now)
    this.updateSpeedAnnouncements()
  }

  private handleHit(): void {
    const resolution = resolveHitEffects({
      lives: this.state.lives,
      score: this.state.score,
      record: this.state.isNewHighScore,
      playerName: this.state.playerName,
    })

    for (const sound of resolution.sounds) {
      playSound(sound)
    }
    if (resolution.clearAnnouncer) {
      this.announcer.clear()
    }
    this.emitAnnouncements(resolution.announcements)
    if (resolution.muteAudio) {
      muteAudio()
    }
    if (resolution.persistRunScore !== null) {
      const saved = recordRunResult(this.state.playerName, { score: resolution.persistRunScore })
      // Playing again from the result screen never passes the menu, so set the next run's target here.
      if (saved) this.state.personalBest = saved.highScore
    }

    this.state.breakStreak()
  }

  private collectPlayingCoins(): void {
    const collected = collectCoins(this.state)
    const resolution = resolveCoinCollectionEffects({
      collected,
      firstCoinAnnounced: this.state.run.firstCoinAnnounced,
      multiplier: this.state.multiplier,
      onFireAnnounced: this.state.run.onFireAnnounced,
    })
    if (resolution.sounds.length === 0) return

    for (const sound of resolution.sounds) {
      playSound(sound)
    }
    this.state.run.firstCoinAnnounced = resolution.firstCoinAnnounced
    this.state.run.onFireAnnounced = resolution.onFireAnnounced
    this.emitAnnouncements(resolution.announcements)
  }

  /** One flat point for each touch inside the lane. Nothing else about stickhandling scores. */
  private payTouches(now: number): void {
    if (this.state.screen !== 'playing') return
    const simulated = this.state.touchSimulation
    if (!this.state.trackerConnected && simulated !== null) {
      const total = Math.floor((now - simulated.since) * 6 / 1000)
      if (total > simulated.paid) {
        this.state.pendingTouches += total - simulated.paid
        simulated.paid = total
      }
    }
    if (now - this.state.lastTouchTime >= 1000) this.state.touchStreak = 0
    if (this.state.pendingTouches > 0) {
      this.state.score += this.state.pendingTouches * TOUCH_POINTS
      this.state.touchStreak += this.state.pendingTouches
      this.state.lastTouchTime = now
      this.state.pendingTouches = 0
    }
  }

  private updateSurvivalScore(now: number): void {
    const resolution = resolveSurvivalScore({
      lastSurvivalTick: this.state.run.lastSurvivalTick,
      now,
    })
    if (resolution.scoreDelta > 0) {
      this.state.score += resolution.scoreDelta
    }
    this.state.run.lastSurvivalTick = resolution.lastSurvivalTick
  }

  private updateSpeedAnnouncements(): void {
    const resolution = resolveSpeedAnnouncements({
      speed: this.state.speed,
      lastSpeedMilestone: this.state.run.lastSpeedMilestone,
    })
    this.state.run.lastSpeedMilestone = resolution.lastSpeedMilestone
    this.emitAnnouncements(resolution.announcements)
  }

  private emitAnnouncements(announcements: ScoringAnnouncement[]): void {
    for (const announcement of announcements) {
      switch (announcement) {
        case 'first_coin':
          announceFirstCoin(this.announcer)
          break
        case 'multiplier_5x':
          announceMultiplier5x(this.announcer)
          break
        case 'life_lost':
          announceLifeLost(this.announcer)
          break
        case 'speed_milestone':
          announceSpeedMilestone(this.announcer)
          break
      }
    }
  }
}
