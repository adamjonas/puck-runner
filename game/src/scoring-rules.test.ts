import { describe, expect, it } from 'vitest'
import {
  resolveCoinCollectionEffects,
  resolveHitEffects,
  resolveSpeedAnnouncements,
  resolveStickhandlingUpdate,
  resolveSurvivalScore,
  resolveTouchDelta,
} from './scoring-rules'

describe('scoring-rules', () => {
  it('returns life-lost effects when lives remain', () => {
    expect(resolveHitEffects({
      lives: 2,
      score: 50,
      highScore: 100,
      playerName: 'Cora',
    })).toEqual({
      sounds: ['hit', 'life_lost'],
      announcements: ['life_lost'],
      clearAnnouncer: false,
      muteAudio: false,
      persistRunScore: null,
    })
  })

  it('returns game-over effects and persistence when no lives remain', () => {
    expect(resolveHitEffects({
      lives: 0,
      score: 120,
      highScore: 120,
      playerName: 'Cora',
    })).toEqual({
      sounds: ['hit', 'game_over'],
      announcements: ['game_over', 'new_high_score'],
      clearAnnouncer: true,
      muteAudio: true,
      persistRunScore: 120,
    })
  })

  it('resolves first-coin and on-fire announcements from collection events', () => {
    expect(resolveCoinCollectionEffects({
      collected: 2,
      firstCoinAnnounced: false,
      multiplier: 5,
      onFireAnnounced: false,
      lane: 'left',
      now: 1000,
    })).toEqual({
      events: [
        { type: 'coin_collected', time: 1000, lane: 'left' },
        { type: 'coin_collected', time: 1000, lane: 'left' },
      ],
      sounds: ['coin'],
      announcements: ['first_coin', 'multiplier_5x'],
      firstCoinAnnounced: true,
      onFireAnnounced: true,
    })
  })

  it.each([
    [100, null, 0, 100],
    [103, 100, 3, 103],
    [103, 103, 0, 103],
    [103, 73, 4, 103],
    [3, 500, 0, 3],
    [undefined, 12, 0, null],
  ])('resolves touch total %s from baseline %s', (reported, baseline, paid, next) => {
    expect(resolveTouchDelta({ reported, baseline })).toEqual({ paid, baseline: next })
  })

  it('preserves the silky mitts bonus without paying by time', () => {
    expect(resolveStickhandlingUpdate({
      screen: 'playing',
      stickhandlingActive: true,
      stickhandlingStreakStart: 0,
      silkyMittsAwarded: false,
      now: 1000,
    }).scoreDelta).toBe(0)

    expect(resolveStickhandlingUpdate({
      screen: 'playing',
      stickhandlingActive: true,
      stickhandlingStreakStart: 1000,
      silkyMittsAwarded: false,
      now: 6100,
    })).toMatchObject({
      scoreDelta: 50,
      silkyMittsAwarded: true,
      comboText: 'SILKY MITTS!',
      comboTextUntil: 8100,
      sound: 'silky_mitts',
    })
  })

  it('resolves survival and speed announcement updates', () => {
    expect(resolveSurvivalScore({ lastSurvivalTick: 1000, now: 2000 })).toEqual({
      scoreDelta: 1,
      lastSurvivalTick: 2000,
    })

    expect(resolveSpeedAnnouncements({
      speed: 1.5,
      lastSpeedMilestone: 1,
    })).toEqual({
      announcements: ['speed_milestone'],
      lastSpeedMilestone: 1.5,
    })
    expect(resolveSpeedAnnouncements({
      speed: 1.9,
      lastSpeedMilestone: 1.5,
    })).toEqual({
      announcements: [],
      lastSpeedMilestone: 1.5,
    })
  })
})
