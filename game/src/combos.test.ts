import { describe, it, expect, beforeEach } from 'vitest'
import { ComboDetector, type GameEvent } from './combos'
import { GameState } from './game-state'

describe('ComboDetector', () => {
  let detector: ComboDetector
  let state: GameState

  beforeEach(() => {
    detector = new ComboDetector()
    state = new GameState()
    state.start(1000)
    state.beginPlaying(4000)
  })

  // ---------------------------------------------------------------------------
  // check() — no combo
  // ---------------------------------------------------------------------------

  it('returns null when no combo conditions are met', () => {
    const result = detector.check(state, {
      type: 'coin_collected',
      time: 1000,
      lane: 'center',
    })
    expect(result).toBeNull()
  })

  it('returns null for an obstacle_dodged without stickhandling', () => {
    const result = detector.check(state, {
      type: 'obstacle_dodged',
      time: 1000,
    })
    expect(result).toBeNull()
  })

  // ---------------------------------------------------------------------------
  // COAST TO COAST
  // ---------------------------------------------------------------------------

  describe('COAST TO COAST', () => {
    it('triggers when coins collected in all 3 lanes within 3 seconds', () => {
      detector.check(state, {
        type: 'coin_collected',
        time: 10_000,
        lane: 'left',
      })
      detector.check(state, {
        type: 'coin_collected',
        time: 11_000,
        lane: 'center',
      })
      const result = detector.check(state, {
        type: 'coin_collected',
        time: 12_000,
        lane: 'right',
      })
      expect(result).toBe('COAST TO COAST')
    })

    it('triggers at exactly 3 second boundary', () => {
      detector.check(state, {
        type: 'coin_collected',
        time: 10_000,
        lane: 'left',
      })
      detector.check(state, {
        type: 'coin_collected',
        time: 11_500,
        lane: 'center',
      })
      const result = detector.check(state, {
        type: 'coin_collected',
        time: 13_000,
        lane: 'right',
      })
      expect(result).toBe('COAST TO COAST')
    })

    it('does NOT trigger if earliest coin is older than 3 seconds', () => {
      detector.check(state, {
        type: 'coin_collected',
        time: 10_000,
        lane: 'left',
      })
      detector.check(state, {
        type: 'coin_collected',
        time: 11_000,
        lane: 'center',
      })
      // 3001ms after the first coin
      const result = detector.check(state, {
        type: 'coin_collected',
        time: 13_001,
        lane: 'right',
      })
      expect(result).toBeNull()
    })

    it('does NOT trigger with only 2 distinct lanes', () => {
      detector.check(state, {
        type: 'coin_collected',
        time: 10_000,
        lane: 'left',
      })
      detector.check(state, {
        type: 'coin_collected',
        time: 10_500,
        lane: 'left',
      })
      const result = detector.check(state, {
        type: 'coin_collected',
        time: 11_000,
        lane: 'center',
      })
      expect(result).toBeNull()
    })

    it('awards 75 bonus points', () => {
      const scoreBefore = state.score
      detector.check(state, {
        type: 'coin_collected',
        time: 10_000,
        lane: 'left',
      })
      detector.check(state, {
        type: 'coin_collected',
        time: 11_000,
        lane: 'center',
      })
      detector.check(state, {
        type: 'coin_collected',
        time: 12_000,
        lane: 'right',
      })
      expect(state.score).toBe(scoreBefore + 75)
    })
  })

  // ---------------------------------------------------------------------------
  // Combo state effects
  // ---------------------------------------------------------------------------

  describe('combo state effects', () => {
    function coastToCoast(endTime = 12_000): void {
      detector.check(state, { type: 'coin_collected', time: endTime - 2000, lane: 'left' })
      detector.check(state, { type: 'coin_collected', time: endTime - 1000, lane: 'center' })
      detector.check(state, { type: 'coin_collected', time: endTime, lane: 'right' })
    }

    it('sets state.comboText with combo name and points', () => {
      coastToCoast()
      expect(state.comboText).toBe('COAST TO COAST +75')
    })

    it('sets state.comboTextUntil to event time + 2000ms', () => {
      coastToCoast(12_000)
      expect(state.comboTextUntil).toBe(14_000)
    })

    it('combo points respect the state multiplier', () => {
      state.multiplier = 3
      coastToCoast()
      // 75 * 3 = 225
      expect(state.score).toBe(225)
    })
  })

  // ---------------------------------------------------------------------------
  // Coins in one lane
  // ---------------------------------------------------------------------------

  it('has no combo for coins collected one after another in a single lane', () => {
    state.stickhandlingActive = true
    for (const time of [5000, 5400, 5800, 6200]) {
      expect(detector.check(state, { type: 'coin_collected', time, lane: 'center' })).toBeNull()
    }
    expect(state.score).toBe(0)
    expect(state.comboText).toBe('')
  })

  // ---------------------------------------------------------------------------
  // reset()
  // ---------------------------------------------------------------------------

  describe('reset()', () => {
    it('clears lane coin history', () => {
      detector.check(state, {
        type: 'coin_collected',
        time: 10_000,
        lane: 'left',
      })
      detector.check(state, {
        type: 'coin_collected',
        time: 10_500,
        lane: 'center',
      })
      detector.reset()

      // Even though we add a third lane, the old history was cleared
      const result = detector.check(state, {
        type: 'coin_collected',
        time: 11_000,
        lane: 'right',
      })
      expect(result).toBeNull()
    })
  })
})
