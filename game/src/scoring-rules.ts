import type { SoundName } from './audio'

export type ScoringAnnouncement =
  | 'first_coin'
  | 'multiplier_5x'
  | 'life_lost'
  | 'speed_milestone'

export interface HitResolution {
  sounds: SoundName[]
  announcements: ScoringAnnouncement[]
  clearAnnouncer: boolean
  muteAudio: boolean
  persistRunScore: number | null
}

export interface CoinCollectionResolution {
  sounds: SoundName[]
  announcements: ScoringAnnouncement[]
  firstCoinAnnounced: boolean
  onFireAnnounced: boolean
}

export interface SurvivalResolution {
  scoreDelta: number
  lastSurvivalTick: number
}

export interface SpeedAnnouncementResolution {
  announcements: ScoringAnnouncement[]
  lastSpeedMilestone: number
}

export function resolveHitEffects(params: {
  lives: number
  score: number
  /** The run beat the skater's own best. */
  record: boolean
  playerName: string
}): HitResolution {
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
    // The run goes quiet after these, so a new best has to sound now.
    sounds: ['hit', params.record ? 'silky_mitts' : 'game_over'],
    announcements: [],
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
}): CoinCollectionResolution {
  if (params.collected <= 0) {
    return {
      sounds: [],
      announcements: [],
      firstCoinAnnounced: params.firstCoinAnnounced,
      onFireAnnounced: params.onFireAnnounced,
    }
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
}): SpeedAnnouncementResolution {
  const announcements: ScoringAnnouncement[] = []
  let lastSpeedMilestone = params.lastSpeedMilestone

  if (params.speed >= lastSpeedMilestone + 0.5) {
    lastSpeedMilestone = Math.floor(params.speed * 2) / 2
    announcements.push('speed_milestone')
  }

  return {
    announcements,
    lastSpeedMilestone,
  }
}
