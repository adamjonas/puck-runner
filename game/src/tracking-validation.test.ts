import { describe, expect, it } from 'vitest'
import { isTrackingInput, isClockSyncResponse } from './tracking-validation'
import { InputManager } from './input'
import { GameState } from './game-state'
import type { TrackingInput } from '@shared/protocol'

const sample = (): TrackingInput => ({
  type: 'input', ts: 1000, raw: { x: 0.4, y: 0.5 }, lane: 'center',
  deke: false, confidence: 0.9,
  stickhandling: { active: false, cooldown: false, frequency: 0, amplitude: 0 },
})
const receive = (manager: InputManager, input: TrackingInput) => {
  (manager as unknown as { handleTrackingInput(v: TrackingInput): void }).handleTrackingInput(input)
}

describe('tracking boundary', () => {
  it.each([undefined, 0, 123])('accepts optional running total %s', touches => {
    expect(isTrackingInput({ ...sample(), stickhandling: { ...sample().stickhandling, touches } })).toBe(true)
  })
  it.each([-1, 1.1, NaN, Infinity, null, '4', false, Number.MAX_SAFE_INTEGER + 1])('rejects malformed touch total %s', touches => {
    expect(isTrackingInput({ ...sample(), stickhandling: { ...sample().stickhandling, touches } })).toBe(false)
  })
  it.each([undefined, 0, 57])('accepts optional crossing total %s', zoneCrossings => {
    expect(isTrackingInput({ ...sample(), stickhandling: { ...sample().stickhandling, zoneCrossings } })).toBe(true)
  })
  it.each([-1, 2.5, NaN, Infinity, null, '4', true, Number.MAX_SAFE_INTEGER + 1])('rejects malformed crossing total %s', zoneCrossings => {
    expect(isTrackingInput({ ...sample(), stickhandling: { ...sample().stickhandling, zoneCrossings } })).toBe(false)
  })
  it('accepts valid input with optional timing', () => {
    expect(isTrackingInput(sample())).toBe(true)
    expect(isTrackingInput({ ...sample(), debugTiming: { frameId: 1, captureTs: 10, detectDoneTs: 12, sendTs: 13 } })).toBe(true)
  })
  it.each([null, {}, { ...sample(), lane: 'other' }, { ...sample(), raw: { x: NaN, y: 0 } },
    { ...sample(), confidence: Infinity }, { ...sample(), confidence: -1 }, { ...sample(), lane: ['left'] },
    { ...sample(), raw: { x: 1.01, y: 0 } }, { ...sample(), stickhandling: null },
    { ...sample(), debugTiming: {} }, { ...sample(), deke: 'false' },
    { ...sample(), debugTiming: { frameId: 1, captureTs: 15, detectDoneTs: 12, sendTs: 16 } },
    { ...sample(), debugTiming: { frameId: 1, captureTs: 10, detectDoneTs: 12, sendTs: 11 } },
    { ...sample(), playerView: 1 }, { ...sample(), cameraConfidence: 1.01 },
    { ...sample(), trackingPause: 'moving' }, { ...sample(), confidence: 0, trackingPause: 'unknown' },
  ])('rejects malformed input %j', (input) => expect(isTrackingInput(input)).toBe(false))
  it('rejects invalid clock timestamps', () => {
    expect(isClockSyncResponse({ type: 'clock_sync_response', t1: 1, t2: 2 })).toBe(true)
    expect(isClockSyncResponse({ type: 'clock_sync_response', t1: null, t2: Infinity })).toBe(false)
  })
  it('keeps a paused preview out of the lane controls', () => {
    const state = new GameState()
    const manager = new InputManager(state)
    const paused = { ...sample(), lane: 'left', raw: { x: .2, y: .3 }, playerView: true,
      confidence: 0, cameraConfidence: .91, trackingPause: 'marking' } as const
    state.screen = 'playing'
    receive(manager, paused)
    expect(state.cameraConfidence).toBe(.91)
    expect(state.confidence).toBe(0)
    expect(state.lane).toBe('center')
    expect(state.rawX).toBe(.5)
    state.screen = 'calibrating'
    receive(manager, paused)
    expect(state.rawX).toBe(.2)
    receive(manager, sample())
    expect(state.trackingPause).toBeUndefined()
    expect(state.cameraConfidence).toBe(.9)
  })
  it('keeps a missing detection from moving the reported point', () => {
    const state = new GameState()
    const manager = new InputManager(state)
    receive(manager, sample())
    receive(manager, { ...sample(), confidence: 0, raw: { x: 0.99, y: 0.99 } })
    expect([state.rawX, state.rawY, state.confidence]).toEqual([0.4, 0.5, 0])
    receive(manager, { ...sample(), raw: { x: 0.8, y: 0.2 } })
    expect([state.rawX, state.rawY]).toEqual([0.8, 0.2])
  })
})
