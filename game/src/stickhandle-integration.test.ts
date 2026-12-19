// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Lane, TrackingInput } from '@shared/protocol'
import { GameRuntime } from './game-runtime'
import { GameState } from './game-state'
import { InputManager } from './input'

describe('Stickhandle controls and timing', () => {
  let state: GameState
  let input: InputManager
  let runtime: GameRuntime
  const scoring = { update: vi.fn() }
  const tutorial = { update: vi.fn() }

  beforeEach(() => {
    vi.clearAllMocks()
    state = new GameState()
    input = new InputManager(state)
    input.setupKeyboard()
    runtime = new GameRuntime(state, { clientHeight: 720 }, {
      input, scoring, tutorial, announcer: { announce: vi.fn(), update: vi.fn() },
    })
  })
  afterEach(() => { input.destroy() })

  function press(key: string) {
    window.dispatchEvent(new KeyboardEvent('keydown', { key, cancelable: true }))
  }

  function packet(lane: Lane, overrides: Partial<TrackingInput> = {}): TrackingInput {
    return {
      type: 'input', ts: 1000, raw: { x: lane === 'center' ? .52 : lane === 'left' ? .17 : .89, y: .5 },
      lane, deke: false, confidence: .91,
      stickhandling: { active: true, cooldown: false, frequency: 4, amplitude: .15, touches: 991 },
      ...overrides,
    }
  }
  function send(now: number, lane: Lane, overrides?: Partial<TrackingInput>) {
    input['handleTrackingInput'](packet(lane, overrides), now)
  }
  function start() {
    state.trackerConnected = true
    press('H')
    const run = state.stickhandle!
    expect(state.screen).toBe('stickhandle')
    for (let t = 100; t <= 3000; t += 100) {
      send(t, t % 200 ? 'left' : 'right')
      runtime.update(t, 100)
    }
    expect(run.phase).toBe('counting')
    expect(run.count).toBe(0)
    return run
  }
  function finish() {
    const run = start()
    send(3050, 'left')
    send(3150, 'right')
    run.update(60000)
    expect(run.phase).toBe('complete')
    return run
  }

  it('requires a connected tracker at launch, ignores shortcuts while typing and never plays by keyboard', () => {
    press('h')
    expect(state.screen).toBe('title')
    state.trackerConnected = true
    const field = document.createElement('input')
    document.body.append(field)
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'h', bubbles: true }))
    field.remove()
    expect(state.screen).toBe('title')
    const run = start()
    for (const key of ['ArrowLeft', 'ArrowRight', 'S', ' ', 'Enter', 'P', 'H']) press(key)
    expect([run.count, run.side, state.stickhandlingActive]).toEqual([0, 0, false])
    expect(state.stickhandle).toBe(run)
    press('Escape')
    expect(state.screen).toBe('title')
    expect(state.stickhandle).toBeNull()
  })

  it('takes calibrated zones and continuous x without runner controls, prediction, or scoring', () => {
    const run = start()
    send(3010, 'left', { confidence: .15 })
    send(3030, 'center')
    send(3050, 'right', { raw: { x: .63, y: .2 }, deke: true })
    runtime.update(3060, 60)
    expect([run.count, state.rawX, state.rawY]).toEqual([1, .63, .2])
    expect([state.pendingTouches, state.score, state.dekeActive]).toEqual([0, 0, false])
    expect(state.lane).toBe('center')
    expect(scoring.update).not.toHaveBeenCalled()
    expect(tutorial.update).not.toHaveBeenCalled()
    expect(state.obstacles).toEqual([])
    expect(state.coins).toEqual([])
  })

  it.each([
    { confidence: .14 },
    { confidence: 0, trackingPause: 'marking' as const, cameraConfidence: .99 },
  ])('freezes on %j and forgets the side even for a sub-frame interruption', loss => {
    const run = start()
    send(3010, 'left')
    send(3020, 'center', loss)
    send(3030, 'right')
    expect(run.count).toBe(0)
    runtime.update(3040, 40)
    send(3050, 'right', loss)
    runtime.update(3240, 200)
    expect(run.elapsed).toBe(40)
    expect(run.side).toBe(0)
    send(3250, 'left')
    expect(run.count).toBe(0)
    send(3260, 'right')
    expect(run.count).toBe(1)
  })

  it('freezes immediately on disconnect without counting the next side', () => {
    const run = start()
    send(3010, 'left')
    input['trackerConnection']['handlers'].onTrackerDisconnected()
    expect(run.side).toBe(0)
    runtime.update(3050, 50)
    expect(run.elapsed).toBe(0)
    send(3100, 'right')
    expect(run.count).toBe(0)
  })

  it('freezes during countdown if the phone is connected but has sent no frames', () => {
    state.trackerConnected = true
    press('h')
    const run = state.stickhandle!
    for (let t = 100; t <= 1200; t += 100) runtime.update(t, 100)
    expect(run.time).toBe(0)
    expect(state.screen).toBe('paused')
    press('Escape')
    expect(state.screen).toBe('title')
  })

  it('ignores stale packets and clears the side for a silent gap even before rendering', () => {
    const run = start()
    send(3100, 'left')
    input['latencyProfiler'].recordClockSyncResponse({ type: 'clock_sync_response', t1: 95, t2: 1000 }, 105)
    input['receiveTrackingInput'](packet('right', {
      debugTiming: { frameId: 42, captureTs: 3750, detectDoneTs: 3780, sendTs: 3800 },
    }), 3110)
    expect(state.lastInputTime).toBe(3100)
    send(3301, 'right')
    expect(run.count).toBe(0)
    runtime.update(3510, 30)
    expect(run.side).toBe(0)
    expect(run.elapsed).toBe(0)
    runtime.update(4600, 50)
    expect(state.screen).toBe('paused')
  })

  it('counts a full minute of fresh play across a five-second loss and the recovery countdown', () => {
    const run = start()
    let time = 3000
    function frame(lane: Lane, valid = true) {
      time += 10
      send(time, lane, { confidence: valid ? .9 : 0 })
      runtime.update(time, 10)
    }
    for (let i = 0; i < 1000; i++) frame('left')
    for (let i = 0; i < 500; i++) frame('right', false)
    expect(state.screen).toBe('paused')
    expect(run.elapsed).toBe(10000)
    for (let i = 0; i < 261; i++) frame(i % 2 === 0 ? 'left' : 'right')
    expect(state.screen).toBe('stickhandle')
    expect(run.elapsed).toBe(10000)
    frame('right')
    expect(run.count).toBe(0)
    frame('left')
    expect(run.count).toBe(1)
    for (let i = 0; i < 4997; i++) frame('center')
    expect(run.remainingMs).toBe(10)
    expect(run.phase).toBe('counting')
    frame('center')
    expect(run.phase).toBe('complete')
    expect(run.elapsed).toBe(60000)
    for (let i = 0; i < 200; i++) frame('left', false)
    expect(state.screen).toBe('stickhandle')
    expect(run.count).toBe(1)
  })

  it.each(['left', 'right'] as const)('centers before a 700 ms %s hold and ignores stale holds', lane => {
    const run = finish()
    for (let t = 63100; t <= 64000; t += 100) send(t, lane)
    expect(state.gameOverAction).toBeNull()
    send(64100, 'center')
    send(64250, 'center')
    send(64300, lane)
    send(64950, lane)
    expect(state.stickhandle).toBe(run)
    expect(state.gameOverAction).toBeNull()
    send(65000, 'center')
    send(65150, 'center')
    for (let t = 65200; t < 65900; t += 100) send(t, lane)
    expect(state.gameOverActionProgress).toBeGreaterThan(.8)
    send(65900, lane)
    expect(state.screen).toBe(lane === 'left' ? 'title' : 'stickhandle')
    expect(state.stickhandle).not.toBe(run)
    if (lane === 'right') expect(state.stickhandle?.phase).toBe('countdown')
  })

  it.each([' ', 'Enter'])('replays on %s only after completion, when connected', key => {
    const run = finish()
    input['trackerConnection']['handlers'].onTrackerDisconnected()
    press(key)
    expect(state.stickhandle).toBe(run)
    state.trackerConnected = true
    press(key)
    expect(state.stickhandle?.phase).toBe('countdown')
    expect(state.penalty).toBeNull()
  })
})
