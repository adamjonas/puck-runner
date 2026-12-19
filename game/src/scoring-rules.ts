import type { Lane } from '@shared/protocol'
import type { GameEvent } from './combos'
import type { SoundName } from './audio'
import { SILKY_MITTS_THRESHOLD_MS } from './game-state-config'

export type ScoringAnnouncement =
  | 'deke_success'
  | 'first_coin'
  | 'multiplier_5x'
  | 'life_lost'
  | 'game_over'
  | 'new_high_score'
  | 'speed_milestone'
  | 'deke_unlocked'

export interface HitResolution {
  sounds: SoundName[]
  announcements: ScoringAnnouncement[]
  clearAnnouncer: boolean
  muteAudio: boolean
  persistRunScore: number | null
}

export interface CoinCollectionResolution {
  events: GameEvent[]
  sounds: SoundName[]
  announcements: ScoringAnnouncement[]
  firstCoinAnnounced: boolean
  onFireAnnounced: boolean
}

export interface StickhandlingResolution {
  scoreDelta: number
  silkyMittsAwarded: boolean
  comboText: string | null
  comboTextUntil: number | null
  sound: SoundName | null
}

export interface SurvivalResolution {
  scoreDelta: number
  lastSurvivalTick: number
}

export interface SpeedAnnouncementResolution {
  announcements: ScoringAnnouncement[]
  lastSpeedMilestone: number
  dekeUnlockAnnounced: boolean
}

export function resolveHitEffects(params: {
  lives: number
  score: number
  highScore: number
  playerName: string
}): HitResolution {
  const reachedNewHighScore = params.score >= params.highScore && params.score > 0

  if (params.lives > 0) {
    return {
      sounds: ['hit', 'life_lost'],
      announcements: ['life_lost'],
      clearAnnouncer: false,
      muteAudio: false,
      persistRunScore: null,
    }
  }

  return {
    sounds: ['hit', 'game_over'],
    announcements: reachedNewHighScore ? ['game_over', 'new_high_score'] : ['game_over'],
    clearAnnouncer: true,
    muteAudio: true,
    persistRunScore: params.playerName ? params.score : null,
  }
}

export function resolveCoinCollectionEffects(params: {
  collected: number
  firstCoinAnnounced: boolean
  multiplier: number
  onFireAnnounced: boolean
  lane: Lane
  now: number
}): CoinCollectionResolution {
  if (params.collected <= 0) {
    return {
      events: [],
      sounds: [],
      announcements: [],
      firstCoinAnnounced: params.firstCoinAnnounced,
      onFireAnnounced: params.onFireAnnounced,
    }
  }

  const events: GameEvent[] = []
  for (let i = 0; i < params.collected; i++) {
    events.push({ type: 'coin_collected', time: params.now, lane: params.lane })
  }

  const announcements: ScoringAnnouncement[] = []
  let firstCoinAnnounced = params.firstCoinAnnounced
  let onFireAnnounced = params.onFireAnnounced

  if (!firstCoinAnnounced) {
    announcements.push('first_coin')
    firstCoinAnnounced = true
  }

  if (params.multiplier < 5) {
    onFireAnnounced = false
  } else if (!onFireAnnounced) {
    announcements.push('multiplier_5x')
    onFireAnnounced = true
  }

  return {
    events,
    sounds: ['coin'],
    announcements,
    firstCoinAnnounced,
    onFireAnnounced,
  }
}

export const TOUCH_POINTS = 1
export const MAX_TOUCHES_PER_MESSAGE = 4

export function resolveTouchDelta({ reported, baseline }: {
  reported: number | undefined
  baseline: number | null
}): { paid: number; baseline: number | null } {
  if (reported === undefined) return { paid: 0, baseline: null }
  if (baseline === null || reported < baseline) return { paid: 0, baseline: reported }
  // Consume the full counter even when capping a burst, so a repeated frame pays nothing.
  return { paid: Math.min(reported - baseline, MAX_TOUCHES_PER_MESSAGE), baseline: reported }
}

export function resolveStickhandlingUpdate(params: {
  screen: string
  stickhandlingActive: boolean
  stickhandlingStreakStart: number
  silkyMittsAwarded: boolean
  now: number
}): StickhandlingResolution {
  if (params.screen !== 'playing' || !params.stickhandlingActive || params.silkyMittsAwarded ||
      params.stickhandlingStreakStart <= 0 || params.now - params.stickhandlingStreakStart < SILKY_MITTS_THRESHOLD_MS) {
    return {
      scoreDelta: 0,
      silkyMittsAwarded: params.silkyMittsAwarded,
      comboText: null,
      comboTextUntil: null,
      sound: null,
    }
  }

  return {
    scoreDelta: 50,
    silkyMittsAwarded: true,
    comboText: 'SILKY MITTS!',
    comboTextUntil: params.now + 2000,
    sound: 'silky_mitts',
  }
}

export function resolveSurvivalScore(params: {
  lastSurvivalTick: number
  now: number
}): SurvivalResolution {
  if (params.now - params.lastSurvivalTick < 1000) {
    return {
      scoreDelta: 0,
      lastSurvivalTick: params.lastSurvivalTick,
    }
  }

  return {
    scoreDelta: 1,
    lastSurvivalTick: params.now,
  }
}

export function resolveSpeedAnnouncements(params: {
  speed: number
  lastSpeedMilestone: number
  isDekeUnlocked: boolean
  dekeUnlockAnnounced: boolean
}): SpeedAnnouncementResolution {
  const announcements: ScoringAnnouncement[] = []
  let lastSpeedMilestone = params.lastSpeedMilestone
  let dekeUnlockAnnounced = params.dekeUnlockAnnounced

  if (params.speed >= lastSpeedMilestone + 0.5) {
    lastSpeedMilestone = Math.floor(params.speed * 2) / 2
    announcements.push('speed_milestone')
  }

  if (params.isDekeUnlocked && !dekeUnlockAnnounced) {
    dekeUnlockAnnounced = true
    announcements.push('deke_unlocked')
  }

  return {
    announcements,
    lastSpeedMilestone,
    dekeUnlockAnnounced,
  }
}
