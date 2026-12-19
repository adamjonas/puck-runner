import type { Lane } from '@shared/protocol'

export type GameScreenState =
  | 'title'
  | 'calibrating'
  | 'countdown'
  | 'playing'
  | 'penalty'
  | 'stickhandle'
  | 'paused'
  | 'game_over'
  | 'tutorial'

export interface Obstacle {
  lane: Lane
  y: number
  type: 'boards' | 'zamboni' | 'crack' | 'snow' | 'gate'
  active: boolean
  passed: boolean
  width: number
  secondLane?: Lane
  moving: boolean
  movingX: number
  movingTargetX: number
  movingSpeed: number
}

export interface Coin {
  lane: Lane
  y: number
  active: boolean
  collected: boolean
}

export interface RunState {
  lastSurvivalTick: number
  lastSpeedMilestone: number
  firstCoinAnnounced: boolean
  dekeUnlockAnnounced: boolean
  onFireAnnounced: boolean
  lastObstacleSpawnTime: number
  nextObstacleSpawnInterval: number
  lastCoinSpawnTime: number
  nextCoinSpawnInterval: number
}

export type GameOverAction = 'menu' | 'replay' | null
