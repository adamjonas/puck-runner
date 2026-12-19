// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TrackingInput } from '@shared/protocol'
import { Announcer } from './announcer'
import { GameState } from './game-state'
import { InputManager } from './input'
import { RunScoringSystem } from './run-scoring-system'
import { playSound } from './audio'

vi.mock('./audio', () => ({ playSound: vi.fn(), muteAudio: vi.fn() }))

describe('in-lane touch scoring', () => {
  let state: GameState
  let input: InputManager
  let scoring: RunScoringSystem

  beforeEach(() => {
    vi.clearAllMocks()
    state = new GameState()
    state.beginPlaying(1000)
    input = new InputManager(state)
    scoring = new RunScoringSystem(state, new Announcer())
  })
  afterEach(() => {
    input.destroy()
    vi.restoreAllMocks()
  })

  function packet(now: number, touches?: number, overrides: Partial<TrackingInput> = {}) {
    input['handleTrackingInput']({
      type: 'input', ts: now, raw: { x: .45, y: .5 }, lane: 'center', deke: false, confidence: .95,
      stickhandling: { active: false, cooldown: false, frequency: 0, amplitude: 0, touches },
      ...overrides,
    }, now)
  }

  function step(now: number) {
    state.syncTime(now)
    scoring.update(now, null)
  }

  it.each([1, 5])('pays one flat point per touch at a %dx coin multiplier', multiplier => {
    state.multiplier = multiplier
    packet(1000, 100)
    packet(1040, 102)
    packet(1070, 106)
    packet(1120, 110)
    step(1120)
    step(1130)
    expect(state.score).toBe(10)
    expect(state.pendingTouches).toBe(0)
    expect(state.touchStreak).toBe(10)
    expect(playSound).not.toHaveBeenCalled()
  })

  it('uses a fresh baseline for an older client, a restart, and a tracker reconnect', () => {
    packet(1010, 500)
    packet(1020, 3)
    step(1020)
    expect(state.score).toBe(0)
    packet(1030, 4)
    packet(1040, 34)
    step(1040)
    expect(state.score).toBe(5)
    packet(1050)
    packet(1060, 48)
    input['trackerConnection']['handlers'].onTrackerDisconnected()
    packet(1070, 80)
    packet(1080, 81)
    step(1080)
    expect(state.score).toBe(6)
  })

  it.each(['countdown', 'tutorial', 'paused', 'game_over', 'calibrating'] as const)(
    'throws away the total accumulated in %s, including the first playing frame', screen => {
      packet(1010, 50)
      state.screen = screen
      packet(1100, 70)
      packet(1200, 76)
      expect(state.pendingTouches).toBe(0)
      state.screen = 'playing'
      packet(1300, 80)
      step(1300)
      expect(state.score).toBe(0)
      packet(1350, 81)
      step(1350)
      expect(state.score).toBe(1)
    })

  it('does not back-pay paused or weak detections', () => {
    packet(1000, 10)
    packet(1020, 13, { confidence: .14 })
    packet(1040, 16, { confidence: 0, trackingPause: 'marking', cameraConfidence: .95 })
    packet(1060, 16)
    packet(1080, 17, { confidence: .15 })
    step(1100)
    expect(state.score).toBe(1)
  })

  it('expires the chip after one second and starts the next streak at one', () => {
    packet(1010, 3)
    packet(1030, 6)
    step(1030)
    step(2029)
    expect(state.touchStreak).toBe(3)
    step(2030)
    expect(state.touchStreak).toBe(0)
    packet(2031, 7)
    step(2031)
    expect(state.touchStreak).toBe(1)
    packet(3040, 8)
    step(3040)
    expect(state.touchStreak).toBe(1)
    state.reset()
    expect([state.touchStreak, state.pendingTouches, state.lastTouchTime]).toEqual([0, 0, 0])
  })

  it('awards only survival and SILKY MITTS for 60 s with an unchanged active counter', () => {
    for (let now = 1000; now <= 61000; now += 100) {
      packet(now, 5, { stickhandling: { active: true, cooldown: false, frequency: 4.5, amplitude: .05, touches: 5 } })
      step(now)
    }
    expect(state.score).toBe(60 + 50)
    expect(state.touchStreak).toBe(0)
    expect(playSound).toHaveBeenCalledExactlyOnceWith('silky_mitts')
  })

  it('simulates six touches per second only when S is toggled on without a phone', () => {
    input.setupKeyboard()
    const clock = vi.spyOn(performance, 'now').mockReturnValue(1000)
    const toggle = () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 's' }))
    toggle()
    for (let now = 1000; now < 2000; now += 17) step(now)
    step(2000)
    expect(state.touchStreak).toBe(6)
    expect(state.score).toBe(7)
    clock.mockReturnValue(2000)
    toggle()
    step(3000)
    expect(state.touchStreak).toBe(0)
    state.trackerConnected = true
    clock.mockReturnValue(3000)
    toggle()
    step(4000)
    expect(state.score).toBe(9)
    expect(state.touchStreak).toBe(0)
  })
})
