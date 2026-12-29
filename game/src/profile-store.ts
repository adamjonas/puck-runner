import type { PlayerProfile } from './profiles'

const STORAGE_KEY = 'puck-runner-profiles'
// The saved data as it was when the game could not read all of it.
const DAMAGED_KEY = STORAGE_KEY + '-damaged'
const SCORE_RESET_MIGRATION_KEY = 'puck-runner-score-reset-cora-colby-v1'
const BUILTIN_SCORE_RESET_NAMES = new Set(['cora', 'colby'])

interface ProfileStoreOptions {
  isValidProfile: (value: unknown) => value is PlayerProfile
}

// Key by the actual stored string so edits in another tab are visible immediately.
let cached: { raw: string; validate: ProfileStoreOptions['isValidProfile']; profiles: PlayerProfile[] } | undefined

/** What this visit knows that the browser would not store. */
let unsaved: PlayerProfile[] | undefined

function keepDamaged(raw: string): void {
  try {
    localStorage.setItem(DAMAGED_KEY, raw)
  } catch {
    // Nowhere to keep it.
  }
}

export function loadStoredProfiles(options: ProfileStoreOptions): PlayerProfile[] {
  if (unsaved) return unsaved.map(profile => ({ ...profile }))
  let raw: string | null = null
  try {
    raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return []

    if (cached?.raw !== raw || cached.validate !== options.isValidProfile) {
      const parsed: unknown = JSON.parse(raw)
      if (!Array.isArray(parsed)) throw new Error('not a list of players')
      const profiles = parsed.filter(options.isValidProfile)
      if (profiles.length < parsed.length) {
        // The next save writes only the players that could be read.
        console.warn(`puck-runner: left out a saved player that could not be read. A copy of the saved data is under ${DAMAGED_KEY}`)
        keepDamaged(raw)
      }
      cached = { raw, validate: options.isValidProfile, profiles }
    }
    return cached.profiles.map(profile => ({ ...profile }))
  } catch {
    console.warn(`puck-runner: could not read the saved players, so starting over. A copy of the saved data is under ${DAMAGED_KEY}`)
    try {
      if (raw) keepDamaged(raw)
      localStorage.removeItem(STORAGE_KEY)
    } catch {
      // Storage completely unavailable
    }
    return []
  }
}

// A copy of the game from before 28 December 2026 throws away every saved
// player that has no `bestCombo`, so keep writing an empty one.
const forOlderCopies = (profile: PlayerProfile) => ({ ...profile, bestCombo: '' })

export function saveStoredProfiles(profiles: PlayerProfile[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(profiles.map(forOlderCopies)))
    unsaved = undefined
  } catch (err: unknown) {
    // Play on with what this visit knows. The next save that works writes all of it.
    unsaved = profiles.map(profile => ({ ...profile }))
    if (err instanceof DOMException && err.name === 'QuotaExceededError') {
      console.warn('puck-runner: localStorage quota exceeded — profiles not saved')
    } else {
      console.warn('puck-runner: failed to save profiles', err)
    }
  }
}

export function applyBuiltinScoreReset(profiles: PlayerProfile[]): PlayerProfile[] {
  if (hasAppliedScoreResetMigration()) {
    return profiles
  }

  let changed = false
  const nextProfiles = profiles.map((profile) => {
    if (!BUILTIN_SCORE_RESET_NAMES.has(profile.name.toLowerCase())) {
      return profile
    }
    if (profile.highScore === 0) {
      return profile
    }
    changed = true
    return {
      ...profile,
      highScore: 0,
    }
  })

  markScoreResetMigrationApplied()

  if (changed) {
    saveStoredProfiles(nextProfiles)
  }

  return nextProfiles
}

function hasAppliedScoreResetMigration(): boolean {
  try {
    return localStorage.getItem(SCORE_RESET_MIGRATION_KEY) === '1'
  } catch {
    return true
  }
}

function markScoreResetMigrationApplied(): void {
  try {
    localStorage.setItem(SCORE_RESET_MIGRATION_KEY, '1')
  } catch {
    // Storage unavailable; avoid blocking profile reads.
  }
}
