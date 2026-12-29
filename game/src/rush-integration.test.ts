// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Lane } from '@shared/protocol'
import { RUSH_WAVES, ZONES } from './defender-rush'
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
/** One frame from the phone. A build that counts in-lane touches also sends `touches`. */
function send(now: number, lane: Lane, confidence = .9, touches?: number) {
  input['handleTrackingInput']({
    type: 'input', ts: now, playerView: true, lane, confidence, deke: true,
    raw: { x: lane === 'left' ? .2 : lane === 'center' ? .5 : .8, y: .3 },
    stickhandling: { active: false, frequency: 0, amplitude: 0, cooldown: false, ...(touches === undefined ? {} : { touches }) },
  }, now)
}

it.each([
  ['sends no touch count', undefined],
  ['counts touches', 500],
])('plays every wave by zone alone with a phone build that %s', (_, touches) => {
  let now = 10
  send(now, 'center', .9, touches)
  press('r')
  const run = state.rush!
  expect(state.screen).toBe('rush')
  for (let frame = 0; frame < 4000 && run.phase !== 'complete'; frame++) {
    now += 20
    const open = ZONES.find(lane => !run.blocked(lane))
    const target = run.deke ? run.deke.next ?? run.deke.pair[0] : open
    send(now, run.phase === 'attack' && target ? target : run.lane, .9, touches === undefined ? undefined : touches + frame)
    runtime.update(now, 20)
    expect(state.screen).toBe('rush')
  }
  expect(run.phase).toBe('complete')
  expect(run.score).toBe(RUSH_WAVES)
  expect([state.score, state.pendingTouches]).toEqual([0, 0])
  expect(scoring.update).not.toHaveBeenCalled()
})

it('ignores touch totals, single-frame flicker, key presses and weak readings during a tracked deke', () => {
  send(10, 'left')
  press('r')
  const run = state.rush!
  send(20, 'left')
  for (let i = 0; i < 3; i++) run.update(run.duration)
  for (let i = 0; i < 10; i++) send(40 + i * 20, 'left', .9, i)
  press('ArrowRight')
  press('s')
  send(240, 'right', .1)
  send(260, 'right')
  send(280, 'center')
  expect(run.deke!.crossings).toBe(0)
  send(300, 'right')
  send(340, 'right')
  expect(run.deke!.crossings).toBe(1)
  send(600, 'left')
  send(640, 'left')
  expect(run.ready).toBe(false)
  send(680, 'right')
  send(720, 'right')
  expect(run.ready).toBe(true)
})

it('follows the phone’s zone, not the keyboard, and freezes while the ball is lost', () => {
  send(10, 'left')
  press('r')
  const run = state.rush!
  send(50, 'left')
  runtime.update(50, 3000)
  expect(run.origin).toBe('left')
  press('ArrowRight')
  press('s')
  expect(run.lane).toBe('left')
  expect(run.ready).toBe(false)
  send(100, 'center')
  expect(run.ready).toBe(true)
  runtime.update(100, 500)
  expect([run.phase, run.phaseMs]).toEqual(['attack', 500])

  send(150, 'right', 0)
  runtime.update(150, 100)
  expect(run.phaseMs).toBe(500)
  runtime.update(1160, 1000)
  expect(state.screen).toBe('paused')
  expect(run.phaseMs).toBe(500)
  let resumedAt: number | null = null
  for (let now = 1180; now < 9000 && !run.results.length; now += 20) {
    send(now, 'center')
    runtime.update(now, 20)
    if (state.screen === 'rush') resumedAt ??= run.phaseMs
  }
  expect(state.screen).toBe('rush')
  expect(run.lane).toBe('center')
  // The wave picked up where it froze and the dodge still counted.
  expect(resumedAt).toBeGreaterThanOrEqual(500)
  expect(resumedAt).toBeLessThanOrEqual(520)
  expect(run.results).toEqual([true])

  press('Escape')
  expect(state.screen).toBe('title')
  expect(state.rush).toBeNull()
})

it('supports keyboard practice with the arrow keys alone, replay and exit', () => {
  press('R')
  const run = state.rush!
  runtime.update(4000, 3000)
  press('ArrowRight')
  expect(run.ready).toBe(true)
  for (let i = 0; i < 2; i++) run.update(run.duration)
  expect([run.wave, run.kind, run.lane]).toEqual([2, 'stickhandle', 'right'])
  press('S')
  press('s')
  expect(run.deke!.crossings).toBe(0)
  press('ArrowLeft')
  press('ArrowLeft')
  expect(run.deke!.crossings).toBe(1)
  expect(run.ready).toBe(false)
  press('ArrowRight')
  press('ArrowRight')
  expect(run.ready).toBe(true)
  run.update(run.duration)
  expect(run.results).toEqual([true, true])
  run.update(90000)
  expect(run.phase).toBe('complete')
  press('Enter')
  expect(state.rush?.wave).toBe(1)
  press('Escape')
  expect(state.screen).toBe('title')
})

it('requires a fresh center before a result gesture can start replay', () => {
  send(10, 'right')
  press('r')
  const run = state.rush!
  send(20, 'right')
  run.update(90000)
  for (let t = 40; t < 4000; t += 50) send(t, 'right')
  expect(state.rush).toBe(run)
  send(4000, 'center')
  send(4140, 'center')
  for (let t = 4200; t < 8000; t += 50) send(t, 'right')
  expect(state.rush).not.toBe(run)
  expect(state.rush?.phase).toBe('countdown')
})
