import type { Lane } from '@shared/protocol'
import {
  BASE_SCROLL_SPEED,
  GAME_OVER_ACTION_HOLD_MS,
  LANE_TRANSITION_MS,
  MAX_MULTIPLIER,
  SPEED_RAMP_RATE,
  STREAK_FOR_MULTIPLIER,
} from './game-state-config'
import type { GameOverAction, RunState } from './game-state-types'
import { TRACKING_CONFIDENCE_SOLID } from './runtime-config'

interface CoinCollectionState {
  coinStreak: number
  multiplier: number
}

interface GameOverActionState {
  screen: string
  now: number
  lane: Lane | null
  confidence: number
  gameOverAction: GameOverAction
  gameOverActionStartedAt: number
}

export interface GameOverActionUpdate {
  action: GameOverAction
  startedAt: number
  progress: number
  resolvedAction: GameOverAction
}

export interface ResetStateValues {
  screen: 'title'
  avatarX: number
  targetAvatarX: number
  lane: Lane
  isTransitioning: boolean
  transitionEnd: number
  rawX: number
  rawY: number
  confidence: number
  startTime: number
  elapsed: number
  score: number
  lives: number
  speed: number
  stickhandlingActive: boolean
  stickhandlingFrequency: number
  stickhandlingStreakStart: number
  stickhandlingLastActiveTime: number
  pendingTouches: number
  touchStreak: number
  lastTouchTime: number
  touchBaseline: number | null
  touchSimulation: { since: number; paid: number } | null
  coinStreak: number
  multiplier: number
  lastCoinCollectTime: number
  isNewHighScore: boolean
  isTopScore: boolean
  gameOverAction: GameOverAction
  gameOverActionStartedAt: number
  gameOverActionProgress: number
  tutorialActive: boolean
  tutorialText: string
  run: RunState
}

export function createRunState(random: () => number = Math.random): RunState {
  return {
    lastSurvivalTick: 0,
    lastSpeedMilestone: 1.0,
    firstCoinAnnounced: false,
    onFireAnnounced: false,
    lastObstacleSpawnTime: 0,
    nextObstacleSpawnInterval: 3000 + random() * 1000,
    lastCoinSpawnTime: 0,
    nextCoinSpawnInterval: 2000 + random() * 1000,
  }
}

export function createResetStateValues(): ResetStateValues {
  return {
    screen: 'title',
    avatarX: 0.5,
    targetAvatarX: 0.5,
    lane: 'center',
    isTransitioning: false,
    transitionEnd: 0,
    rawX: 0.5,
    rawY: 0.5,
    confidence: 0,
    startTime: 0,
    elapsed: 0,
    score: 0,
    lives: 3,
    speed: 1.0,
    stickhandlingActive: false,
    stickhandlingFrequency: 0,
    stickhandlingStreakStart: 0,
    stickhandlingLastActiveTime: 0,
    pendingTouches: 0,
    touchStreak: 0,
    lastTouchTime: 0,
    touchBaseline: null,
    touchSimulation: null,
    coinStreak: 0,
    multiplier: 1,
    lastCoinCollectTime: 0,
    isNewHighScore: false,
    isTopScore: false,
    gameOverAction: null,
    gameOverActionStartedAt: 0,
    gameOverActionProgress: 0,
    tutorialActive: false,
    tutorialText: '',
    run: createRunState(),
  }
}

export function getCurrentSpeed(speed: number): number {
  return BASE_SCROLL_SPEED * speed
}

export function updateAvatarPosition(
  avatarX: number,
  targetAvatarX: number,
  dt: number,
  remainingMs = LANE_TRANSITION_MS - dt,
): number {
  if (remainingMs <= 0 || Math.abs(targetAvatarX - avatarX) < 0.001) return targetAvatarX
  if (dt <= 0) return avatarX
  // Quadratic deceleration from the visible position. Ratios telescope across
  // frames, so the puck reaches its lane at the specified time on any display.
  const ratio = remainingMs / (remainingMs + dt)
  return targetAvatarX + (avatarX - targetAvatarX) * ratio * ratio
}

export function computeSpeed(elapsed: number): number {
  const tenSecIntervals = Math.floor(elapsed / 10000)
  return 1.0 + tenSecIntervals * SPEED_RAMP_RATE
}

export function applyCoinCollection(state: CoinCollectionState): CoinCollectionState & { scoreDelta: number } {
  let coinStreak = state.coinStreak + 1
  let multiplier = state.multiplier

  if (coinStreak >= STREAK_FOR_MULTIPLIER) {
    multiplier = Math.min(multiplier + 1, MAX_MULTIPLIER)
    coinStreak = 0
  }

  return {
    coinStreak,
    multiplier,
    scoreDelta: 10 * multiplier,
  }
}

export function updateGameOverActionState(state: GameOverActionState): GameOverActionUpdate {
  if (state.screen !== 'game_over') {
    return {
      action: null,
      startedAt: 0,
      progress: 0,
      resolvedAction: null,
    }
  }

  if (state.confidence < TRACKING_CONFIDENCE_SOLID || state.lane === null || state.lane === 'center') {
    return {
      action: null,
      startedAt: 0,
      progress: 0,
      resolvedAction: null,
    }
  }

  const action: GameOverAction = state.lane === 'left' ? 'menu' : 'replay'
  if (state.gameOverAction !== action) {
    return {
      action,
      startedAt: state.now,
      progress: 0,
      resolvedAction: null,
    }
  }

  const elapsed = state.now - state.gameOverActionStartedAt
  const progress = Math.min(1, elapsed / GAME_OVER_ACTION_HOLD_MS)
  return {
    action,
    startedAt: state.gameOverActionStartedAt,
    progress,
    resolvedAction: progress >= 1 ? action : null,
  }
}

export function resolveLifeLost(params: {
  lives: number
  score: number
  /** The top of the board: the best run of any saved player. */
  highScore: number
  /** The best run of the skater who is playing. Null for a guest, who has none to beat and is not on the board. */
  personalBest: number | null
}): { lives: number; screen: 'playing' | 'game_over'; highScore: number; isNewHighScore: boolean; isTopScore: boolean } {
  const lives = params.lives - 1
  if (lives > 0) {
    return { lives, screen: 'playing', highScore: params.highScore, isNewHighScore: false, isTopScore: false }
  }

  const isNewHighScore = params.personalBest !== null && params.score > params.personalBest
  const isTopScore = isNewHighScore && params.score > params.highScore
  return {
    lives,
    screen: 'game_over',
    highScore: isTopScore ? params.score : params.highScore,
    isNewHighScore,
    isTopScore,
  }
}
