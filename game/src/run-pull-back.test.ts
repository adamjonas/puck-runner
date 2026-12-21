// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Announcer } from './announcer'
import { GameState } from './game-state'
import { InputManager } from './input'
import { checkCollisions, createObstaclePool } from './obstacles'
import { RunScoringSystem } from './run-scoring-system'

vi.mock('./audio', () => ({ playSound: vi.fn(), muteAudio: vi.fn() }))

// A run has lanes, coins and touches. Pulling the ball back does nothing in it,
// however long the run has lasted.
describe('pull back during a run', () => {
  let state: GameState
  let input: InputManager

  beforeEach(() => {
    state = new GameState()
    state.obstacles = createObstaclePool()
    state.beginPlaying(1000)
    state.elapsed = 90_000
    input = new InputManager(state)
    input.setupKeyboard()
  })
  afterEach(() => { input.destroy() })

  function blockCenter() {
    Object.assign(state.obstacles.find(o => !o.active)!, {
      active: true, passed: false, y: .75, width: 1, type: 'boards', lane: 'center', moving: false,
    })
  }

  function pull(now: number, pulled: boolean) {
    input['handleTrackingInput']({
      type: 'input', ts: now, raw: { x: .5, y: pulled ? .1 : .5 }, lane: 'center', deke: pulled, confidence: .95,
      stickhandling: { active: false, cooldown: false, frequency: 0, amplitude: 0 },
    }, now)
  }

  it('loses a life to an obstacle met just after pulling the ball back', () => {
    pull(91_000, false)
    pull(91_016, true)
    blockCenter()
    expect(checkCollisions(state)).toBe('hit')
    expect(state.lives).toBe(2)
  })

  it('loses a life to an obstacle met just after pressing the down arrow', () => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', cancelable: true }))
    blockCenter()
    expect(checkCollisions(state)).toBe('hit')
    expect(state.lives).toBe(2)
  })

  it('scores and announces nothing for a pull back', () => {
    const announcer = new Announcer()
    const scoring = new RunScoringSystem(state, announcer)
    state.run.lastSurvivalTick = 91_000
    pull(91_000, false)
    pull(91_016, true)
    scoring.update(91_020, null)
    announcer.update(91_020)
    expect(state.score).toBe(0)
    expect(announcer.getCurrentText()).toBeNull()
  })
})
