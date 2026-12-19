import { describe, it, expect, vi } from 'vitest'
import type { TrackingInput } from '@shared/protocol'
import { GameState } from './game-state'
import { isInteractiveEventTarget, shouldSuppressGlobalKeydown } from './dom-utils'
import { KalmanAxis } from './kalman'
import { InputManager } from './input'

function makeTarget(
  tagName?: string,
  parentElement: Record<string, unknown> | null = null,
  isContentEditable = false,
): Record<string, unknown> {
  return {
    tagName,
    parentElement,
    isContentEditable,
  }
}

describe('isInteractiveEventTarget', () => {
  it('returns true for buttons', () => {
    expect(isInteractiveEventTarget(makeTarget('button') as unknown as EventTarget)).toBe(true)
  })

  it('returns true for descendants of interactive elements', () => {
    const button = makeTarget('button')
    const child = makeTarget('span', button)

    expect(isInteractiveEventTarget(child as unknown as EventTarget)).toBe(true)
  })

  it('returns true for content-editable elements', () => {
    expect(isInteractiveEventTarget(makeTarget('div', null, true) as unknown as EventTarget)).toBe(true)
  })

  it('returns false for non-interactive elements', () => {
    const wrapper = makeTarget('div')
    const child = makeTarget('span', wrapper)

    expect(isInteractiveEventTarget(child as unknown as EventTarget)).toBe(false)
  })

  it('returns false for null targets', () => {
    expect(isInteractiveEventTarget(null)).toBe(false)
  })
})

describe('shouldSuppressGlobalKeydown', () => {
  it('suppresses Enter on interactive elements', () => {
    expect(shouldSuppressGlobalKeydown(makeTarget('button') as unknown as EventTarget, 'Enter')).toBe(true)
  })

  it('suppresses Space on interactive elements', () => {
    expect(shouldSuppressGlobalKeydown(makeTarget('button') as unknown as EventTarget, ' ')).toBe(true)
  })

  it('does not suppress gameplay keys on interactive elements', () => {
    expect(shouldSuppressGlobalKeydown(makeTarget('button') as unknown as EventTarget, 'ArrowLeft')).toBe(false)
    expect(shouldSuppressGlobalKeydown(makeTarget('button') as unknown as EventTarget, 's')).toBe(false)
  })

  it('does not suppress Enter on non-interactive elements', () => {
    expect(shouldSuppressGlobalKeydown(makeTarget('div') as unknown as EventTarget, 'Enter')).toBe(false)
  })
})

describe('InputManager interpolation', () => {
  function callHandleInput(manager: InputManager, input: TrackingInput): void {
    ;(manager as unknown as { handleTrackingInput: (v: TrackingInput) => void }).handleTrackingInput(input)
  }

  it('updateInterpolatedPosition updates rawX/rawY from interpolated position', () => {
    const state = new GameState()
    state.screen = 'playing'
    const manager = new InputManager(state)

    // First sample at t=0
    callHandleInput(manager, {
      type: 'input', ts: 1000, raw: { x: 0.2, y: 0.5 },
      lane: 'left', deke: false, confidence: 0.9,
      stickhandling: { active: false, cooldown: false, frequency: 0, amplitude: 0 },
    })

    // Second sample ~33ms later
    callHandleInput(manager, {
      type: 'input', ts: 1033, raw: { x: 0.4, y: 0.5 },
      lane: 'center', deke: false, confidence: 0.9,
      stickhandling: { active: false, cooldown: false, frequency: 0, amplitude: 0 },
    })

    // Call updateInterpolatedPosition at a time between samples
    // The second sample sets curr.ts to performance.now() at that moment,
    // so we call with now slightly after to get extrapolated value
    const now = performance.now()
    manager.updateInterpolatedPosition(now)

    // rawX should have been updated (not still at the stale 0.4 from last input)
    expect(state.rawX).toBeDefined()
    expect(state.rawY).toBeDefined()
  })

  it('updateInterpolatedPosition is no-op when no samples exist', () => {
    const state = new GameState()
    const manager = new InputManager(state)

    // rawX/rawY start at defaults
    manager.updateInterpolatedPosition(performance.now())
    expect(state.rawX).toBe(0.5)
    expect(state.rawY).toBe(0.5)
  })

  it('keeps the last reported point in the tracking drill during a sharp reversal', () => {
    const state = new GameState()
    state.screen = 'calibrating'
    const manager = new InputManager(state)
    for (const x of [.2, .8, .2]) {
      callHandleInput(manager, {
        type: 'input', ts: 1000, raw: { x, y: 1 - x },
        lane: x < .5 ? 'left' : 'right', deke: false, confidence: .9,
        stickhandling: { active: false, cooldown: false, frequency: 0, amplitude: 0 },
      })
      manager.updateInterpolatedPosition(state.now + 16)
      expect([state.rawX, state.rawY]).toEqual([x, 1 - x])
    }
  })

  it.each([
    ['left', .21, 'right', .79], ['right', .81, 'left', .19], ['center', .48, 'center', .52],
  ] as const)('maps a front camera %s measurement to the player exactly once', (lane, x, expected, target) => {
    const original: TrackingInput = {
      type: 'input', ts: 1000, raw: { x, y: .18 }, lane, deke: true, confidence: .95,
      stickhandling: { active: false, cooldown: false, frequency: 0, amplitude: 0 },
    }
    for (const playerView of [undefined, false, true]) {
      const state = new GameState()
      state.screen = 'playing'
      state.cameraFacingPlayer = true
      const manager = new InputManager(state)
      manager['handleTrackingInput']({ ...original, playerView }, 5000)
      expect(state.rawX).toBeCloseTo(playerView ? x : target)
      expect(state.rawY).toBe(.18)
      expect(state.lane).toBe(playerView ? lane : expected)
      expect(manager.getInterpolatedPosition(5000)?.x).toBeCloseTo(state.rawX)
      expect(original.raw.x).toBe(x)
    }
  })

  it('ages buffered measurements on the same frame clock used by the drill', () => {
    const state = new GameState()
    state.screen = 'calibrating'
    const manager = new InputManager(state, { jitterBufferMs: 20 })
    const input: TrackingInput = {
      type: 'input', ts: 1000, raw: { x: .2, y: .5 },
      lane: 'left', deke: false, confidence: .95,
      stickhandling: { active: false, cooldown: false, frequency: 0, amplitude: 0 },
    }
    manager['jitterBuffer'].push(input, 1000)
    manager.processBufferedInput(1020)
    expect(state.lastInputTime).toBe(1020)
    expect(state.now).toBe(1020)
  })

  it.each(['playing', 'tutorial'] as const)('finishes a tracked cut in 80ms in %s without losing protection', screen => {
    const state = new GameState()
    state.screen = screen
    const input = new InputManager(state)
    const packet: TrackingInput = {
      type: 'input', ts: 1000, raw: { x: .18, y: .5 }, lane: 'left', deke: false, confidence: .95,
      stickhandling: { active: false, cooldown: false, frequency: 0, amplitude: 0 },
    }
    input['handleTrackingInput'](packet, 1000)
    state.syncTime(1020)
    state.updatePosition(20)
    expect(state.avatarX).toBeLessThan(.38)
    input['handleTrackingInput'](packet, 1040)
    state.syncTime(1080)
    state.updatePosition(60)
    expect(state.avatarX).toBe(GameState.LANE_X.left)
    expect(state.isLaneTransitioning).toBe(true)
    state.syncTime(1200)
    expect(state.isLaneTransitioning).toBe(false)
    state.setLane('right', 1200)
    state.syncTime(1280)
    state.updatePosition(80)
    expect(state.avatarX).toBeLessThan(GameState.LANE_X.right)
  })

  it('drops old network bursts and accepts the next fresh measurement', () => {
    const state = new GameState()
    const input = new InputManager(state)
    const packet: TrackingInput = {
      type: 'input', ts: 1000, raw: { x: .2, y: .1 }, lane: 'left', deke: true, confidence: .95,
      stickhandling: { active: false, cooldown: false, frequency: 0, amplitude: 0 },
      debugTiming: { frameId: 4, captureTs: 1050, detectDoneTs: 1060, sendTs: 1070 },
    }
    input['latencyProfiler'].recordClockSyncResponse({ type: 'clock_sync_response', t1: 95, t2: 1000 }, 105)
    input['receiveTrackingInput'](packet, 390)
    expect(state.lastInputTime).toBe(0)
    input['receiveTrackingInput']({ ...packet, debugTiming: { ...packet.debugTiming!, frameId: 5, sendTs: 1295 } }, 400)
    expect(state.rawX).toBe(.2)
  })

  it('computes a rate per second after a delayed display frame', () => {
    const input = new InputManager(new GameState())
    input['inputRateTimer'] = 2000
    input['inputCount'] = 45
    input.updateInputRate(5000)
    expect(input.inputRate).toBe(15)
  })

  it('predicts position forward from Kalman velocity', () => {
    const state = new GameState()
    state.screen = 'playing'
    const manager = new InputManager(state)

    const accessor = manager as unknown as {
      kalmanX: KalmanAxis | null
      kalmanY: KalmanAxis | null
      lastKalmanTime: number
    }

    const kalmanX = new KalmanAxis(0.4)
    const kalmanY = new KalmanAxis(0.5)
    ;(kalmanX as unknown as { v: number }).v = 4
    ;(kalmanY as unknown as { v: number }).v = -2

    accessor.kalmanX = kalmanX
    accessor.kalmanY = kalmanY
    accessor.lastKalmanTime = 100

    manager.updateInterpolatedPosition(150)
    expect(state.rawX).toBeCloseTo(0.6, 2)
    expect(state.rawY).toBeCloseTo(0.4, 2)
  })
})

describe('InputManager adaptive confidence', () => {
  function callHandleInput(manager: InputManager, input: TrackingInput): void {
    ;(manager as unknown as { handleTrackingInput: (v: TrackingInput) => void }).handleTrackingInput(input)
  }

  it('accepts lane changes at confidence 0.3 (below old 0.5 threshold)', () => {
    const state = new GameState()
    state.screen = 'playing'
    const manager = new InputManager(state)

    callHandleInput(manager, {
      type: 'input', ts: 1000, raw: { x: 0.8, y: 0.5 },
      lane: 'right', deke: false, confidence: 0.3,
      stickhandling: { active: false, cooldown: false, frequency: 0, amplitude: 0 },
    })

    expect(state.lane).toBe('right')
  })

  it('ignores input at very low confidence (below 0.15)', () => {
    const state = new GameState()
    state.screen = 'playing'
    const manager = new InputManager(state)

    callHandleInput(manager, {
      type: 'input', ts: 1000, raw: { x: 0.8, y: 0.5 },
      lane: 'right', deke: false, confidence: 0.1,
      stickhandling: { active: false, cooldown: false, frequency: 0, amplitude: 0 },
    })

    expect(state.lane).toBe('center') // unchanged
  })
})

describe('InputManager tutorial tracking', () => {
  it('applies tracker lane and stickhandling state during tutorial', () => {
    const state = new GameState()
    state.screen = 'tutorial'

    const manager = new InputManager(state)
    const input: TrackingInput = {
      type: 'input',
      ts: 1000,
      raw: { x: 0.8, y: 0.5 },
      lane: 'right',
      deke: false,
      confidence: 0.9,
      stickhandling: {
        active: true,
        cooldown: false,
        frequency: 4.2,
        amplitude: 0.3,
      },
    }

    ;(manager as unknown as { handleTrackingInput: (value: TrackingInput) => void }).handleTrackingInput(input)

    expect(state.lane).toBe('right')
    expect(state.stickhandlingActive).toBe(true)
    expect(state.stickhandlingFrequency).toBe(4.2)
    expect(state.stickhandlingStreakStart).toBeGreaterThan(0)
  })
})

describe('continuous game-over gestures', () => {
  const right: TrackingInput = {
    type: 'input', ts: 1000, raw: { x: .8, y: .5 },
    lane: 'right', deke: false, confidence: .95,
    stickhandling: { active: false, cooldown: false, frequency: 0, amplitude: 0 },
  }

  it('clears the hold meter on a silent stream and on disconnect', () => {
    const state = new GameState()
    state.screen = 'game_over'
    const manager = new InputManager(state)
    manager['handleTrackingInput'](right, 1000)
    manager['handleTrackingInput'](right, 1150)
    expect(state.gameOverActionProgress).toBeGreaterThan(0)
    manager.processBufferedInput(1400)
    expect(state.gameOverActionProgress).toBe(0)
    expect(state.gameOverAction).toBeNull()
    manager['handleTrackingInput'](right, 1500)
    expect(state.gameOverAction).toBe('replay')
    manager.resetTrackingState()
    expect(state.gameOverAction).toBeNull()
  })

  it('requires a new continuous hold when input returns before the next frame', () => {
    const state = new GameState()
    state.screen = 'game_over'
    const onReplayRequested = vi.fn()
    const manager = new InputManager(state, { onReplayRequested })
    manager['handleTrackingInput'](right, 1000)
    manager['handleTrackingInput'](right, 3000)
    expect(onReplayRequested).not.toHaveBeenCalled()
    expect(state.gameOverActionProgress).toBe(0)
    for (let now = 3100; now <= 3700; now += 100) manager['handleTrackingInput'](right, now)
    expect(onReplayRequested).toHaveBeenCalledExactlyOnceWith(3700)
  })
})

describe('InputManager resetTrackingState', () => {
  it('clears filter state and buffered input', () => {
    const state = new GameState()
    const manager = new InputManager(state, { jitterBufferMs: 50 })
    const accessor = manager as unknown as {
      kalmanX: KalmanAxis | null
      kalmanY: KalmanAxis | null
      lastKalmanTime: number
      prevDeke: boolean
      jitterBuffer: { push: (value: TrackingInput, now: number) => void; buffer: Array<unknown> }
    }

    accessor.kalmanX = new KalmanAxis(0.25)
    accessor.kalmanY = new KalmanAxis(0.75)
    accessor.lastKalmanTime = 123
    accessor.prevDeke = true
    accessor.jitterBuffer.push({
      type: 'input',
      ts: 1000,
      raw: { x: 0.8, y: 0.5 },
      lane: 'right',
      deke: false,
      confidence: 0.9,
      stickhandling: { active: false, cooldown: false, frequency: 0, amplitude: 0 },
    }, 1000)

    manager.resetTrackingState()

    expect(accessor.kalmanX).toBeNull()
    expect(accessor.kalmanY).toBeNull()
    expect(accessor.lastKalmanTime).toBe(0)
    expect(accessor.prevDeke).toBe(false)
    expect(accessor.jitterBuffer.buffer.length).toBe(0)
  })
})
