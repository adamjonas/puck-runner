import { describe, it, expect, vi } from 'vitest'
import type { TrackingInput } from '@shared/protocol'
import { GameState } from './game-state'
import { isInteractiveEventTarget, shouldSuppressGlobalKeydown } from './dom-utils'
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

describe('InputManager reported position', () => {
  function callHandleInput(manager: InputManager, input: TrackingInput): void {
    ;(manager as unknown as { handleTrackingInput: (v: TrackingInput) => void }).handleTrackingInput(input)
  }

  it.each(['playing', 'tutorial', 'calibrating'] as const)('shows the point the phone reported in %s, never a prediction', screen => {
    const state = new GameState()
    state.screen = screen
    const manager = new InputManager(state)
    for (const [x, now] of [[.2, 1000], [.4, 1016], [.6, 1033]] as const) {
      manager['handleTrackingInput']({
        type: 'input', ts: 1000, raw: { x, y: 1 - x },
        lane: 'center', deke: false, confidence: .9,
        stickhandling: { active: false, cooldown: false, frequency: 0, amplitude: 0 },
      }, now)
    }
    manager.expireStaleInput(1060)
    expect([state.rawX, state.rawY]).toEqual([.6, .4])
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
      manager.expireStaleInput(state.now + 16)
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
      expect(original.raw.x).toBe(x)
    }
  })

  it('applies the measurement immediately and ages it from capture in the drill', () => {
    const state = new GameState()
    state.screen = 'calibrating'
    const manager = new InputManager(state)
    const input: TrackingInput = {
      type: 'input', ts: 1000, raw: { x: .2, y: .5 },
      lane: 'left', deke: false, confidence: .95,
      stickhandling: { active: false, cooldown: false, frequency: 0, amplitude: 0 },
    }
    manager['receiveTrackingInput']({ ...input, debugTiming: {
      frameId: 8, captureTs: 6000, detectDoneTs: 6015, sendTs: 6020,
    } }, 1020)
    expect(state.rawX).toBe(.2)
    expect(state.lastInputTime).toBe(1000)
    expect(state.now).toBe(1020)
    expect(state.trackingFresh(.5, 1199)).toBe(true)
    expect(state.trackingFresh(.5, 1200)).toBe(false)
  })

  it('ends an active streak on setup pause or silence, including between display frames', () => {
    const state = new GameState()
    state.screen = 'playing'
    const manager = new InputManager(state)
    const input: TrackingInput = {
      type: 'input', ts: 1000, raw: { x: .2, y: .5 },
      lane: 'left', deke: false, confidence: .95,
      stickhandling: { active: true, cooldown: false, frequency: 3, amplitude: .08 },
    }
    manager['handleTrackingInput'](input, 1000)
    manager['handleTrackingInput']({ ...input, confidence: 0, trackingPause: 'marking' }, 1016)
    expect(state.stickhandlingActive).toBe(false)
    manager['handleTrackingInput'](input, 1032)
    manager['handleTrackingInput'](input, 1600)
    expect(state.stickhandlingStreakStart).toBe(1600)
    manager.expireStaleInput(1850)
    expect(state.stickhandlingActive).toBe(false)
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
    // Even a 5 ms network hop cannot make a shot buffered on the phone fresh.
    input['receiveTrackingInput']({ ...packet, debugTiming: { ...packet.debugTiming!, frameId: 5, sendTs: 1295 } }, 400)
    expect(state.lastInputTime).toBe(0)
    input['receiveTrackingInput']({ ...packet, debugTiming: { frameId: 6, captureTs: 1130, detectDoneTs: 1190, sendTs: 1260 } }, 430)
    expect(state.lastInputTime).toBe(0)
    input['receiveTrackingInput']({ ...packet, debugTiming: { frameId: 7, captureTs: 1300, detectDoneTs: 1310, sendTs: 1320 } }, 440)
    expect(state.rawX).toBe(.2)
    expect(state.lastInputTime).toBe(400)
  })

  it('uses phone processing time to reject stale shots even before clock sync', () => {
    const state = new GameState()
    const input = new InputManager(state)
    input['receiveTrackingInput']({
      type: 'input', ts: 1000, raw: { x: .2, y: .1 }, lane: 'left', deke: true, confidence: .95,
      stickhandling: { active: false, cooldown: false, frequency: 0, amplitude: 0 },
      debugTiming: { frameId: 1, captureTs: 1000, detectDoneTs: 1050, sendTs: 1201 },
    }, 350)
    expect(state.lastInputTime).toBe(0)
  })

  it('computes a rate per second after a delayed display frame', () => {
    const input = new InputManager(new GameState())
    input['inputRateTimer'] = 2000
    input['inputCount'] = 45
    input.updateInputRate(5000)
    expect(input.inputRate).toBe(15)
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

  const center: TrackingInput = { ...right, lane: 'center', raw: { x: .5, y: .5 } }
  const left: TrackingInput = { ...right, lane: 'left', raw: { x: .2, y: .5 } }
  const feed = (manager: InputManager, input: TrackingInput, from: number, to = from, step = 100) => {
    for (let now = from; now <= to; now += step) manager['handleTrackingInput'](input, now)
  }

  it('ignores the side the run ended on until the ball has rested at center', () => {
    const state = new GameState()
    state.screen = 'game_over'
    const onMenuRequested = vi.fn(), onReplayRequested = vi.fn()
    const manager = new InputManager(state, { onMenuRequested, onReplayRequested })
    feed(manager, left, 1000, 3000)
    expect(onMenuRequested).not.toHaveBeenCalled()
    expect([state.gameOverAction, state.gameOverActionProgress, state.gameOverCentered]).toEqual([null, 0, false])

    // Crossing the middle on the way to the other side is not resting there.
    feed(manager, center, 3100)
    feed(manager, right, 3150, 4000)
    expect(onReplayRequested).not.toHaveBeenCalled()
    expect(state.gameOverCentered).toBe(false)

    feed(manager, center, 4100, 4250, 50)
    expect(state.gameOverCentered).toBe(true)
    feed(manager, left, 4300, 5000)
    expect(onMenuRequested).toHaveBeenCalledOnce()
    expect(onReplayRequested).not.toHaveBeenCalled()
  })

  it('asks a ball that was lost on the result screen to come back through center', () => {
    const state = new GameState()
    state.screen = 'game_over'
    const onReplayRequested = vi.fn()
    const manager = new InputManager(state, { onReplayRequested })
    feed(manager, center, 1000, 1200)
    expect(state.gameOverCentered).toBe(true)
    // It rolls off the surface and is put back down on the right.
    feed(manager, { ...right, confidence: 0 }, 1300, 2500)
    expect(state.gameOverCentered).toBe(false)
    feed(manager, right, 2600, 3600)
    expect(onReplayRequested).not.toHaveBeenCalled()
    // One or two hidden frames change nothing.
    feed(manager, center, 3700, 3900)
    feed(manager, { ...right, confidence: 0 }, 3916, 3932, 16)
    feed(manager, right, 3950, 4650)
    expect(onReplayRequested).toHaveBeenCalledOnce()
  })

  it('starts each result screen uncentered', () => {
    const state = new GameState()
    state.beginPlaying(1000)
    state.gameOverCentered = true
    state.loseLife(); state.loseLife(); state.loseLife()
    expect(state.screen).toBe('game_over')
    expect(state.gameOverCentered).toBe(false)
  })

  it('clears the hold meter on a silent stream and on disconnect', () => {
    const state = new GameState()
    state.screen = 'game_over'
    const manager = new InputManager(state)
    feed(manager, center, 700, 900)
    manager['handleTrackingInput'](right, 1000)
    manager['handleTrackingInput'](right, 1150)
    expect(state.gameOverActionProgress).toBeGreaterThan(0)
    manager.expireStaleInput(1400)
    expect(state.gameOverActionProgress).toBe(0)
    expect(state.gameOverAction).toBeNull()
    // The stream went quiet, so the ball has to be seen at center again.
    manager['handleTrackingInput'](right, 1500)
    expect(state.gameOverAction).toBeNull()
    feed(manager, center, 1600, 1800)
    manager['handleTrackingInput'](right, 1900)
    expect(state.gameOverAction).toBe('replay')
    manager.resetTrackingState()
    expect(state.gameOverAction).toBeNull()
  })

  it('requires a new continuous hold when input returns before the next frame', () => {
    const state = new GameState()
    state.screen = 'game_over'
    const onReplayRequested = vi.fn()
    const manager = new InputManager(state, { onReplayRequested })
    feed(manager, center, 700, 900)
    manager['handleTrackingInput'](right, 1000)
    manager['handleTrackingInput'](right, 3000)
    expect(onReplayRequested).not.toHaveBeenCalled()
    expect(state.gameOverActionProgress).toBe(0)
    feed(manager, center, 3100, 3300)
    feed(manager, right, 3400, 4100)
    expect(onReplayRequested).toHaveBeenCalledExactlyOnceWith(4100)
  })
})

describe('InputManager resetTrackingState', () => {
  it('clears the touch baseline', () => {
    const state = new GameState()
    const manager = new InputManager(state)
    state.touchBaseline = 12
    manager.resetTrackingState()
    expect(state.touchBaseline).toBeNull()
  })
})
