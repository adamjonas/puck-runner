// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Lane } from '@shared/protocol'
import { GameRuntime } from './game-runtime'
import { GameState } from './game-state'
import { InputManager } from './input'

let input: InputManager, state: GameState, runtime: GameRuntime
const scoring = { update: vi.fn() }

beforeEach(() => {
  vi.clearAllMocks()
  state = new GameState()
  input = new InputManager(state)
  input.setupKeyboard()
  runtime = new GameRuntime(state, {
    scoring, input, tutorial: { update: vi.fn() }, announcer: { update: vi.fn(), announce: vi.fn() },
  })
})
afterEach(() => input.destroy())

function press(key: string, repeat = false) {
  window.dispatchEvent(new KeyboardEvent('keydown', { key, repeat }))
}
function send(now: number, lane: Lane, touches: number, confidence = .9) {
  input['handleTrackingInput']({
    type: 'input', ts: now, playerView: true, lane, confidence, deke: true,
    raw: { x: lane === 'left' ? .2 : lane === 'center' ? .5 : .8, y: .3 },
    stickhandling: { active: false, frequency: 0, amplitude: 0, cooldown: false, touches },
  }, now)
}

it('uses the phone lane and reversal totals without changing runner scoring and freezes during loss', () => {
  send(10, 'left', 40)
  press('r')
  const run = state.rush!
  expect(state.screen).toBe('rush')
  send(50, 'left', 41)
  runtime.update(50, 3000)
  expect(run.origin).toBe('left')
  press('ArrowRight')
  expect(run.lane).toBe('left')
  send(100, 'center', 41)
  expect(run.ready).toBe(true)
  for (let i = 0; i < 4; i++) runtime.update(100, run.duration)
  expect(run.kind).toBe('protect')
  send(130, 'center', 90)
  send(145, 'center', 91)
  expect(run.touches).toBe(1)
  send(150, 'right', 92, 0)
  runtime.update(150, 100)
  expect(run.phaseMs).toBe(0)
  runtime.update(1160, 1000)
  expect(state.screen).toBe('paused')
  for (let now = 1180; now < 4100; now += 20) {
    send(now, 'center', 143)
    runtime.update(now, 20)
  }
  expect(state.screen).toBe('rush')
  expect(run.touches).toBe(1)
  send(4100, 'center', 144)
  expect(run.ready).toBe(true)
  expect(run.blocked('center')).toBe(false)
  runtime.update(4100, 80)
  const inTurn = run.time
  send(4120, 'right', 145, 0)
  runtime.update(4130, 30)
  expect(run.time).toBe(inTurn)
  expect(run.ready).toBe(true)
  send(4150, 'center', 144)
  runtime.update(4150, 20)
  expect(run.time).toBe(inTurn + 20)
  expect([state.score, state.pendingTouches]).toEqual([0, 0])
  expect(scoring.update).not.toHaveBeenCalled()
  press('Escape')
  expect(state.screen).toBe('title')
  expect(state.rush).toBeNull()
})

it('supports keyboard practice with one simulated reversal per press, replay and exit', () => {
  press('R')
  const run = state.rush!
  runtime.update(4000, 3000)
  press('ArrowRight')
  expect(run.ready).toBe(true)
  for (let i = 0; i < 4; i++) run.update(run.duration)
  press('S')
  press('S', true)
  expect(run.touches).toBe(1)
  press('s')
  expect(run.ready).toBe(true)
  expect(run.blocked('center')).toBe(true)
  run.update(90000)
  expect(run.phase).toBe('complete')
  press('Enter')
  expect(state.rush?.wave).toBe(1)
  press('Escape')
  expect(state.screen).toBe('title')
})

it('requires a fresh center before a result gesture can start replay', () => {
  send(10, 'right', 10)
  press('r')
  const run = state.rush!
  send(20, 'right', 10)
  run.update(90000)
  for (let t = 40; t < 4000; t += 50) send(t, 'right', 16)
  expect(state.rush).toBe(run)
  send(4000, 'center', 16)
  send(4140, 'center', 16)
  for (let t = 4200; t < 8000; t += 50) send(t, 'right', 16)
  expect(state.rush).not.toBe(run)
  expect(state.rush?.phase).toBe('countdown')
})
