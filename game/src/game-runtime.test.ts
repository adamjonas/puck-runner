import { beforeEach, describe, expect, it, vi } from 'vitest'
import { GameRuntime } from './game-runtime'
import { GameState } from './game-state'

vi.mock('./audio', () => ({
  playSound: vi.fn(),
  unmuteAudio: vi.fn(),
}))

vi.mock('./announcer', async () => {
  const actual = await vi.importActual<typeof import('./announcer')>('./announcer')
  return {
    ...actual,
    announceGameStart: vi.fn(),
  }
})

interface StubInput {
  inputRate: number
  expireStaleInput: ReturnType<typeof vi.fn>
  updateInputRate: ReturnType<typeof vi.fn>
}

describe('GameRuntime', () => {
  let state: GameState
  let input: StubInput
  let announcer: { announce: ReturnType<typeof vi.fn>; update: ReturnType<typeof vi.fn> }
  let scoring: { update: ReturnType<typeof vi.fn> }
  let tutorial: { update: ReturnType<typeof vi.fn> }
  let runtime: GameRuntime

  beforeEach(() => {
    state = new GameState()
    input = {
      inputRate: 24,
      expireStaleInput: vi.fn(),
      updateInputRate: vi.fn(),
    }
    announcer = { announce: vi.fn(), update: vi.fn() }
    scoring = { update: vi.fn() }
    tutorial = { update: vi.fn() }
    runtime = new GameRuntime(state, { announcer, input, scoring, tutorial })
  })

  it('delegates tutorial frames to TutorialSession only', () => {
    state.screen = 'tutorial'
    state.startTime = 1000

    runtime.update(1500, 16)

    expect(tutorial.update).toHaveBeenCalledWith(1500, 16)
    expect(scoring.update).not.toHaveBeenCalled()
    expect(announcer.update).toHaveBeenCalledWith(1500)
  })

  it('transitions from countdown to playing and runs playing systems in the same frame', () => {
    state.startCountdown(1000)

    runtime.update(4000, 16)

    expect(state.screen).toBe('playing')
    expect(scoring.update).toHaveBeenCalledOnce()
    expect(scoring.update).toHaveBeenCalledWith(4000, null)
  })

  it('pauses when tracker confidence stays below the shared minimum after the grace window', () => {
    state.screen = 'playing'
    state.startTime = 1000
    state.trackerConnected = true
    state.lastInputTime = 1000
    state.confidence = 0.1

    runtime.update(2101, 16)

    expect(state.screen).toBe('paused')
  })

  it('pauses on continuous lost-ball packets and skips scoring on the pause frame', () => {
    state.screen = 'playing'
    state.trackerConnected = true
    state.confidence = 0
    for (const now of [1000, 1500, 2001]) {
      state.lastInputTime = now
      runtime.update(now, 16)
    }
    expect(state.screen).toBe('paused')
    expect(scoring.update).toHaveBeenCalledTimes(2)
  })

  it('marks the ball unseen from its first missing frame until it is back, and never without a phone', () => {
    state.screen = 'playing'
    runtime.update(900, 16)
    expect(state.ballUnseen).toBe(false) // keyboard play
    state.trackerConnected = true
    const frame = (now: number, confidence: number) => {
      state.lastInputTime = now
      state.confidence = confidence
      runtime.update(now, 16)
      return state.ballUnseen
    }
    expect(frame(1000, .9)).toBe(false)
    expect(frame(1100, 0)).toBe(true)
    expect(state.screen).toBe('playing')
    expect(frame(1200, .9)).toBe(false)
    // After the pause and the countdown back, the run starts seen.
    for (let now = 1300; now <= 2400; now += 100) frame(now, 0)
    expect(state.screen).toBe('paused')
    for (let now = 2500; now <= 5300; now += 100) frame(now, .9)
    expect(state.screen).toBe('playing')
    expect(state.ballUnseen).toBe(false)
  })

  it('pauses after silent disconnection even if the last sample had high confidence', () => {
    state.screen = 'playing'
    state.trackerConnected = false
    state.lastInputTime = 1000
    state.confidence = 0.9
    runtime.update(2101, 16)
    expect(state.screen).toBe('paused')
  })

  it('does not pause keyboard-only games', () => {
    state.screen = 'playing'
    runtime.update(5000, 16)
    expect(state.screen).toBe('playing')
  })

  it('allows keyboard play after leaving a run paused by a disconnected tracker', () => {
    state.screen = 'playing'
    state.trackerConnected = false
    state.lastInputTime = 1000
    runtime.update(2300, 16)
    expect(state.screen).toBe('paused')
    state.reset()
    state.startCountdown(3000)
    runtime.update(6100, 16)
    expect(state.screen).toBe('playing')
    expect(state.lastInputTime).toBe(0)
  })

  it('resumes only after stabilization and countdown with fresh confident input', () => {
    state.screen = 'paused'
    state.lastInputTime = 5000
    state.confidence = 0.9

    runtime.update(5199, 16)
    expect(state.screen).toBe('paused')
    for (let now = 5299; now <= 7799; now += 100) {
      state.lastInputTime = now
      runtime.update(now, 16)
    }
    expect(state.screen).toBe('playing')
  })

  it('freezes gameplay timers while paused and resumes the tutorial where it stopped', () => {
    state.screen = 'tutorial'
    state.startTime = 1000
    state.lastInputTime = 1000
    state.confidence = 0
    state.transitionEnd = 3000
    state.run.lastSurvivalTick = 1000
    runtime.update(2101, 16)
    expect(state.screen).toBe('paused')
    expect(tutorial.update).not.toHaveBeenCalled()
    state.confidence = 0.9
    for (let now = 3000; now <= 5600; now += 100) {
      state.lastInputTime = now
      runtime.update(now, 16)
    }
    expect(state.screen).toBe('tutorial')
    expect(state.startTime).toBe(4499)
    expect(state.transitionEnd).toBe(6499)
    expect(state.run.lastSurvivalTick).toBe(4499)
    expect(scoring.update).not.toHaveBeenCalled()
  })

  it('leaves a long gap between frames, such as a hidden tab, out of the run', () => {
    state.startCountdown(1000)
    runtime.update(4000, 16)
    for (let now = 4100; now <= 5000; now += 100) runtime.update(now, 16)
    expect(state.elapsed).toBe(1000)
    const { speed } = state
    const survived = state.run.lastSurvivalTick

    // The tab was hidden for a minute. The loop never steps more than 50 ms.
    runtime.update(65000, 50)
    expect(state.screen).toBe('playing')
    expect(state.elapsed).toBe(1050)
    expect(state.speed).toBeCloseTo(speed, 2)
    expect(state.run.lastSurvivalTick).toBe(survived + 59950)
    runtime.update(65100, 16)
    expect(state.elapsed).toBe(1150)
  })

  it('tracks fps and mirrors input rate into GameState', () => {
    runtime.update(1000, 16)

    expect(input.updateInputRate).toHaveBeenCalledWith(1000)
    expect(state.fps).toBe(1)
    expect(state.inputRate).toBe(24)
  })
})
