import { describe, it, expect, beforeEach, vi } from 'vitest'
import {
  BUILTIN_PROFILES,
  addProfile,
  deleteProfile,
  getLeaderboard,
  loadProfiles,
  recordPenaltyResult,
  recordRushResult,
  recordStickhandleResult,
  recordRunResult,
  resetProfileStats,
  markTutorialComplete,
  setTutorialComplete,
  updateProfile,
} from './profiles'

const storage = new Map<string, string>()
const SCORE_RESET_MIGRATION_KEY = 'puck-runner-score-reset-cora-colby-v1'

vi.stubGlobal('localStorage', {
  getItem: (key: string) => storage.get(key) ?? null,
  setItem: (key: string, value: string) => storage.set(key, value),
  removeItem: (key: string) => storage.delete(key),
  clear: () => storage.clear(),
})

beforeEach(() => {
  storage.clear()
})

it('stores a separate best, ignores invalid scores, and includes it in profile reset', () => {
  expect(recordRushResult('cora', 7)?.rushBest).toBe(7)
  recordRushResult('Cora', 4)
  expect(recordRushResult('Cora', 16)).toBeNull()
  expect(loadProfiles().find(p => p.name === 'Cora')).toMatchObject({ rushBest: 7, highScore: 0, gamesPlayed: 0 })
  expect(resetProfileStats('Cora')?.rushBest).toBeUndefined()
})

it('keeps a previous 12-wave best and accepts new Rush scores through 15', () => {
  storage.set('puck-runner-profiles', JSON.stringify([{ ...BUILTIN_PROFILES[0], rushBest: 12 }]))
  expect(loadProfiles().find(p => p.name === 'Cora')?.rushBest).toBe(12)
  for (const score of [13, 14, 15]) {
    expect(recordRushResult('Cora', score)?.rushBest).toBe(score)
    expect(loadProfiles().find(p => p.name === 'Cora')?.rushBest).toBe(score)
  }
})

describe('stickhandle records', () => {
  it('reuses unchanged stored data without sharing mutable profiles or hiding external edits', () => {
    const key = 'puck-runner-profiles'
    const saved = { name: 'Updated', highScore: 21, gamesPlayed: 1, bestCombo: 'fast' }
    storage.set(key, JSON.stringify([saved]))
    const parse = vi.spyOn(JSON, 'parse')
    try {
      loadProfiles().find(p => p.name === saved.name)!.highScore = 5
      const same = loadProfiles().find(p => p.name === saved.name)
      const reads = parse.mock.calls.length
      expect(same?.highScore).toBe(21)
      expect(reads).toBe(1)
      storage.set(key, JSON.stringify([{ ...saved, highScore: 33 }]))
      expect(loadProfiles().find(p => p.name === saved.name)?.highScore).toBe(33)
    } finally {
      parse.mockRestore()
    }
  })

  it.each(['Cora', 'Jamie'])('round trips the personal best for %s with other scores intact', name => {
    addProfile('Jamie')
    recordPenaltyResult(name, 4)
    recordRunResult(name, { score: 80 })
    expect(recordStickhandleResult(name.toUpperCase(), 84)?.stickhandleBest).toBe(84)
    recordStickhandleResult(name, 12)
    recordPenaltyResult(name, 5)
    expect(loadProfiles().find(p => p.name === name)).toMatchObject({
      highScore: 80, gamesPlayed: 1, penaltyBest: 5, stickhandleBest: 84, tutorialComplete: false,
    })
    expect(loadProfiles().find(p => p.name === 'Colby')?.stickhandleBest).toBeUndefined()
  })

  it('saves only a new record and never writes an anonymous result', () => {
    loadProfiles()
    const save = vi.spyOn(localStorage, 'setItem')
    try {
      recordStickhandleResult('', 21)
      recordStickhandleResult('Cora', 0)
      recordStickhandleResult('Cora', 54)
      recordStickhandleResult('Cora', 54)
      recordStickhandleResult('Cora', 23)
      expect(save).toHaveBeenCalledTimes(1)
    } finally { save.mockRestore() }
  })

  it.each([-1, 1.5, '27', null, 2 ** 53])('drops an invalid record %s without losing the profile', stickhandleBest => {
    const profile = { ...BUILTIN_PROFILES[0], name: 'Sam', highScore: 31, stickhandleBest }
    storage.set('puck-runner-profiles', JSON.stringify([profile]))
    const sam = loadProfiles().find(p => p.name === 'Sam')!
    expect(sam.stickhandleBest).toBeUndefined()
    expect(sam.highScore).toBe(31)
    expect(recordStickhandleResult('Sam', Number.NaN)).toBeNull()
  })
})

describe('penalty records', () => {
  it('saves built-in and custom personal bests separately from runner progress', () => {
    addProfile('Jamie')
    const before = loadProfiles()
    expect(recordPenaltyResult('Cora', 4)?.penaltyBest).toBe(4)
    expect(recordPenaltyResult('Cora', 2)?.penaltyBest).toBe(4)
    expect(recordPenaltyResult('Jamie', 5)?.penaltyBest).toBe(5)
    const bests: Record<string, number> = { Cora: 4, Jamie: 5 }
    expect(loadProfiles()).toEqual(before.map(p => p.name in bests ? { ...p, penaltyBest: bests[p.name] } : p))
    recordRunResult('Jamie', { score: 73 })
    expect(loadProfiles().find(p => p.name === 'Jamie')?.penaltyBest).toBe(5)
  })

  it('ignores impossible bests without losing the player or their run scores', () => {
    const key = 'puck-runner-profiles'
    const player = { ...BUILTIN_PROFILES[0], name: 'Alex', highScore: 145, penaltyBest: 8 }
    storage.set(key, JSON.stringify([player]))
    const profile = loadProfiles().find(p => p.name === 'Alex')!
    expect(profile.highScore).toBe(145)
    expect(profile.penaltyBest).toBeUndefined()
    expect(recordPenaltyResult('Alex', 1.5)).toBeNull()
    expect(recordPenaltyResult('Guest', 5)).toBeNull()
  })
})

describe('loadProfiles', () => {
  it('returns builtin profiles when no profiles are saved', () => {
    expect(loadProfiles()).toEqual(BUILTIN_PROFILES)
  })

  it('merges saved builtin progress and appends custom profiles', () => {
    storage.set(SCORE_RESET_MIGRATION_KEY, '1')
    storage.set(
      'puck-runner-profiles',
      JSON.stringify([
        {
          name: 'Cora',
          highScore: 240,
          gamesPlayed: 5,
          bestCombo: 'THE SNIPE',
          tutorialComplete: true,
          avatar: '/avatars/not-cora.jpg',
        },
        {
          name: 'Colby',
          highScore: 80,
          gamesPlayed: 2,
          bestCombo: '',
          tutorialComplete: false,
        },
        {
          name: 'Wayne',
          highScore: 999,
          gamesPlayed: 9,
          bestCombo: 'LEGACY',
          tutorialComplete: true,
        },
      ]),
    )

    const profiles = loadProfiles()

    expect(profiles.map((profile) => profile.name)).toEqual(['Cora', 'Colby', 'Caleb', 'Wayne'])
    expect(profiles[0]).toMatchObject({
      name: 'Cora',
      highScore: 240,
      avatar: '/avatars/cora.jpg',
      jerseyNumber: 15,
    })
    expect(profiles[1]).toMatchObject({
      name: 'Colby',
      highScore: 80,
      avatar: '/avatars/colby.jpg',
      jerseyNumber: 27,
    })
    expect(profiles[3]).toMatchObject({
      name: 'Wayne',
      highScore: 999,
      gamesPlayed: 9,
      tutorialComplete: true,
    })
  })

  it('loads players saved with a best combo and players saved without one, and drops the combo', () => {
    storage.set(SCORE_RESET_MIGRATION_KEY, '1')
    storage.set('puck-runner-profiles', JSON.stringify([
      { name: 'Cora', highScore: 240, gamesPlayed: 5, bestCombo: 'COAST TO COAST', tutorialComplete: true },
      { name: 'Wayne', highScore: 999, gamesPlayed: 9, tutorialComplete: true },
    ]))
    const profiles = loadProfiles()
    expect(profiles.find(p => p.name === 'Cora')).toMatchObject({ highScore: 240, gamesPlayed: 5 })
    expect(profiles.find(p => p.name === 'Wayne')).toMatchObject({ highScore: 999, gamesPlayed: 9 })
    for (const profile of profiles) expect(profile).not.toHaveProperty('bestCombo')
  })

  it('still saves the empty combo that a copy of the game from before 28 December needs to read a player', () => {
    addProfile('Wayne')
    recordRunResult('Wayne', { score: 40 })
    const saved = JSON.parse(storage.get('puck-runner-profiles')!) as Record<string, unknown>[]
    expect(saved.map(p => p.name)).toEqual(['Cora', 'Colby', 'Caleb', 'Wayne'])
    expect(saved.every(p => p.bestCombo === '')).toBe(true)
    expect(loadProfiles().find(p => p.name === 'Wayne')).toMatchObject({ highScore: 40, gamesPlayed: 1 })
  })

  it('has Caleb as a family skater with his photo and number 26', () => {
    expect(loadProfiles()[2]).toMatchObject({
      name: 'Caleb',
      jerseyNumber: 26,
      avatar: '/avatars/caleb.jpg',
      highScore: 0,
    })
  })

  it('keeps the scores of a Caleb who was added by hand before he had a photo', () => {
    storage.set(SCORE_RESET_MIGRATION_KEY, '1')
    storage.set(
      'puck-runner-profiles',
      JSON.stringify([
        { name: 'Wayne', highScore: 10, gamesPlayed: 1, bestCombo: '', tutorialComplete: false },
        { name: 'caleb', highScore: 430, gamesPlayed: 6, bestCombo: 'THE DANGLE', tutorialComplete: true, penaltyBest: 3 },
      ]),
    )

    const profiles = loadProfiles()

    expect(profiles.map((profile) => profile.name)).toEqual(['Cora', 'Colby', 'Caleb', 'Wayne'])
    expect(profiles[2]).toMatchObject({
      name: 'Caleb',
      jerseyNumber: 26,
      avatar: '/avatars/caleb.jpg',
      highScore: 430,
      gamesPlayed: 6,
      tutorialComplete: true,
      penaltyBest: 3,
    })
  })

  it('handles corrupted localStorage gracefully', () => {
    storage.set('puck-runner-profiles', 'not valid json{{{')

    expect(loadProfiles()).toEqual(BUILTIN_PROFILES)
  })

  it('resets saved scores for Cora and Colby once', () => {
    storage.set(
      'puck-runner-profiles',
      JSON.stringify([
        {
          name: 'Cora',
          highScore: 240,
          gamesPlayed: 5,
          bestCombo: 'THE SNIPE',
          tutorialComplete: true,
        },
        {
          name: 'Colby',
          highScore: 80,
          gamesPlayed: 2,
          bestCombo: 'WHEELS',
          tutorialComplete: true,
        },
        {
          name: 'Wayne',
          highScore: 999,
          gamesPlayed: 9,
          bestCombo: 'LEGACY',
          tutorialComplete: true,
        },
      ]),
    )

    const profiles = loadProfiles()

    expect(profiles[0]).toMatchObject({
      name: 'Cora',
      highScore: 0,
      gamesPlayed: 5,
    })
    expect(profiles[1]).toMatchObject({
      name: 'Colby',
      highScore: 0,
      gamesPlayed: 2,
    })
    expect(profiles[3]).toMatchObject({
      name: 'Wayne',
      highScore: 999,
    })
    expect(storage.get(SCORE_RESET_MIGRATION_KEY)).toBe('1')
  })
})

describe('saved players the game cannot use', () => {
  it('keeps a copy of data it cannot read before starting over', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    storage.set('puck-runner-profiles', '[{"name":"Cora","highScore":900')
    expect(loadProfiles()).toEqual(BUILTIN_PROFILES)
    expect(storage.get('puck-runner-profiles-damaged')).toBe('[{"name":"Cora","highScore":900')
    storage.set('puck-runner-profiles', '{"name":"Cora","highScore":901}')
    expect(loadProfiles()).toEqual(BUILTIN_PROFILES)
    expect(storage.get('puck-runner-profiles-damaged')).toBe('{"name":"Cora","highScore":901}')
    warn.mockRestore()
  })

  it('keeps a copy when it has to leave one player out', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const raw = JSON.stringify([{ name: 'Wayne', highScore: '999', gamesPlayed: 9 }, { name: 'Maya', highScore: 5, gamesPlayed: 1 }])
    storage.set('puck-runner-profiles', raw)
    expect(loadProfiles().map(p => p.name)).toEqual(['Cora', 'Colby', 'Caleb', 'Maya'])
    expect(storage.get('puck-runner-profiles-damaged')).toBe(raw)
    expect(warn).toHaveBeenCalledOnce()
    warn.mockRestore()
  })

  it('keeps this visit’s scores when the browser will not save them, and saves them when it can', () => {
    recordRunResult('Cora', { score: 100 })
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const setItem = vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new DOMException('full', 'QuotaExceededError') })
    try {
      expect(recordRunResult('Cora', { score: 250 })?.highScore).toBe(250)
      expect(loadProfiles()[0]).toMatchObject({ name: 'Cora', highScore: 250, gamesPlayed: 2 })
    } finally {
      setItem.mockRestore()
      warn.mockRestore()
    }
    recordRunResult('Cora', { score: 10 })
    expect(JSON.parse(storage.get('puck-runner-profiles')!)[0]).toMatchObject({ name: 'Cora', highScore: 250, gamesPlayed: 3 })
    expect(loadProfiles()[0]).toMatchObject({ highScore: 250, gamesPlayed: 3 })
  })
})

describe('addProfile', () => {
  it('creates and persists a custom profile', () => {
    const created = addProfile('Wayne')

    expect(created).toMatchObject({
      name: 'Wayne',
      highScore: 0,
      gamesPlayed: 0,
      tutorialComplete: false,
    })

    expect(loadProfiles().map((profile) => profile.name)).toEqual(['Cora', 'Colby', 'Caleb', 'Wayne'])
  })

  it('rejects duplicates against builtin names', () => {
    expect(addProfile('cora')).toBeNull()
  })

  it('allows 20 custom profiles in addition to the builtin skaters', () => {
    for (let i = 0; i < 20; i++) {
      expect(addProfile(`Player${i}`)).not.toBeNull()
    }

    expect(addProfile('Player20')).toBeNull()
    expect(loadProfiles()).toHaveLength(23)
  })
})

describe('deleteProfile', () => {
  it('does not delete builtin profiles', () => {
    expect(deleteProfile('Cora')).toBe(false)
    expect(loadProfiles().map((profile) => profile.name)).toEqual(['Cora', 'Colby', 'Caleb'])
  })

  it('deletes custom profiles only', () => {
    addProfile('Wayne')

    expect(deleteProfile('Wayne')).toBe(true)
    expect(loadProfiles().map((profile) => profile.name)).toEqual(['Cora', 'Colby', 'Caleb'])
  })
})

describe('updateProfile', () => {
  it('updates a builtin profile and persists the changes', () => {
    const updated = updateProfile('Cora', 500, true)

    expect(updated).toMatchObject({
      name: 'Cora',
      highScore: 500,
      gamesPlayed: 1,
      tutorialComplete: true,
      avatar: '/avatars/cora.jpg',
      jerseyNumber: 15,
    })
  })

  it('updates custom profiles too', () => {
    addProfile('Wayne')

    const updated = updateProfile('wayne', 300)

    expect(updated?.name).toBe('Wayne')
    expect(updated?.highScore).toBe(300)
  })
})

describe('getLeaderboard', () => {
  it('returns builtin and custom profiles sorted by highScore descending', () => {
    addProfile('Wayne')
    updateProfile('Cora', 100)
    updateProfile('Colby', 300)
    updateProfile('Wayne', 200)

    const board = getLeaderboard()

    expect(board.map((profile) => `${profile.name}:${profile.highScore}`)).toEqual([
      'Colby:300',
      'Wayne:200',
      'Cora:100',
      'Caleb:0',
    ])
  })
})

describe('recordRunResult', () => {
  it('increments games played and preserves tutorial progress updates separately', () => {
    const result = recordRunResult('Cora', { score: 250 })

    expect(result).toMatchObject({
      name: 'Cora',
      highScore: 250,
      gamesPlayed: 1,
      tutorialComplete: false,
    })
  })
})

describe('resetProfileStats', () => {
  it('clears every score and best, and keeps the skater, their tutorial progress and everyone else', () => {
    updateProfile('Cora', 1200, true)
    recordPenaltyResult('Cora', 4)
    recordStickhandleResult('Cora', 37)
    updateProfile('Colby', 300)
    addProfile('Maya')
    updateProfile('Maya', 50)

    expect(resetProfileStats('cora')).toEqual({ ...BUILTIN_PROFILES[0], tutorialComplete: true })

    const [cora, colby, , maya] = loadProfiles()
    expect(cora).toEqual({ ...BUILTIN_PROFILES[0], tutorialComplete: true })
    expect(colby).toMatchObject({ name: 'Colby', highScore: 300, gamesPlayed: 1 })
    expect(maya).toMatchObject({ name: 'Maya', highScore: 50, gamesPlayed: 1 })
    // Nothing is left behind in storage to come back later.
    const stored = JSON.parse(storage.get('puck-runner-profiles')!)[0]
    expect(stored).not.toHaveProperty('penaltyBest')
    expect(stored).not.toHaveProperty('stickhandleBest')
  })

  it('returns null for a player who does not exist', () => {
    expect(resetProfileStats('Nobody')).toBeNull()
  })
})

describe('setTutorialComplete', () => {
  it('marks tutorial complete without incrementing gamesPlayed', () => {
    const result = setTutorialComplete('Cora')

    expect(result).toMatchObject({
      name: 'Cora',
      tutorialComplete: true,
      gamesPlayed: 0,
    })
    expect(loadProfiles().find((p) => p.name === 'Cora')?.tutorialComplete).toBe(true)
    expect(loadProfiles().find((p) => p.name === 'Cora')?.gamesPlayed).toBe(0)
  })

  it('returns null for nonexistent profile', () => {
    expect(setTutorialComplete('Gretzky')).toBeNull()
  })

  it('works with case-insensitive name matching', () => {
    const result = setTutorialComplete('cora')

    expect(result?.name).toBe('Cora')
    expect(result?.tutorialComplete).toBe(true)
  })
})

describe('markTutorialComplete', () => {
  it('keeps tutorial completion separate from run recording', () => {
    expect(markTutorialComplete('Cora')?.gamesPlayed).toBe(0)
    expect(loadProfiles().find((p) => p.name === 'Cora')?.tutorialComplete).toBe(true)
  })
})
