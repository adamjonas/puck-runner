// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { TrackingInput } from '@shared/protocol'
import { GameState } from './game-state'
import { InputManager } from './input'
import { TrackerConnection } from './tracker-connection'

class FakeSocket {
  static readonly OPEN = 1
  static last: FakeSocket
  readyState = FakeSocket.OPEN
  onopen: (() => void) | null = null
  onmessage: ((event: { data: string }) => void) | null = null
  onclose: (() => void) | null = null
  onerror: (() => void) | null = null
  send = vi.fn()
  close = vi.fn()
  constructor(readonly url: string) { FakeSocket.last = this }
  receive(data: unknown) { this.onmessage?.({ data: typeof data === 'string' ? data : JSON.stringify(data) }) }
}

const sample = (): TrackingInput => ({
  type: 'input', ts: 1000, raw: { x: 0.2, y: 0.5 }, lane: 'left', deke: false, confidence: 0.9,
  stickhandling: { active: false, cooldown: false, frequency: 0, amplitude: 0 },
})
const malformed = [
  'not json', { ...sample(), lane: 'other' }, { ...sample(), raw: { x: NaN, y: 0 } },
  { ...sample(), confidence: 4 }, { ...sample(), stickhandling: null }, { type: 'input' },
]

beforeEach(() => { vi.stubGlobal('WebSocket', FakeSocket) })
afterEach(() => { vi.unstubAllGlobals() })

it('checks each message once, where it enters the page', () => {
  const handlers = {
    onRelayChange: vi.fn(), onTrackingInput: vi.fn(), onClockSyncResponse: vi.fn(),
    onTrackerConnected: vi.fn(), onTrackerDisconnected: vi.fn(),
  }
  const connection = new TrackerConnection(handlers)
  connection.connect()
  expect(FakeSocket.last.url).toMatch(/\/ws\/game$/)
  for (const message of malformed) FakeSocket.last.receive(message)
  expect(handlers.onTrackingInput).not.toHaveBeenCalled()
  FakeSocket.last.receive(sample())
  expect(handlers.onTrackingInput).toHaveBeenCalledExactlyOnceWith(sample(), expect.any(Number))
  FakeSocket.last.receive({ type: 'clock_sync_response', t1: 1, t2: 2 })
  FakeSocket.last.receive({ type: 'clock_sync_response', t1: null, t2: 2 })
  expect(handlers.onClockSyncResponse).toHaveBeenCalledOnce()
  FakeSocket.last.receive({ type: 'tracker_connected' })
  FakeSocket.last.receive({ type: 'tracker_disconnected' })
  expect([handlers.onTrackerConnected, handlers.onTrackerDisconnected].map(h => h.mock.calls.length)).toEqual([1, 1])
  connection.destroy()
})

it('synchronizes on tracker presence without waiting for the next periodic request', () => {
  const input = new InputManager(new GameState())
  input.connect()
  const socket = FakeSocket.last
  socket.send.mockClear()
  socket.onopen?.()
  socket.receive({ type: 'tracker_connected' })
  expect(socket.send).toHaveBeenCalledWith(expect.stringContaining('clock_sync_request'))
  input.destroy()
})

it('clears the old clock, gestures and score references when the relay changes phones', () => {
  const state = new GameState()
  state.screen = 'playing'
  const input = new InputManager(state)
  input.connect()
  const socket = FakeSocket.last
  socket.receive({ type: 'tracker_connected' })
  input['latencyProfiler'].recordClockSyncResponse({ type: 'clock_sync_response', t1: 10, t2: 50 }, 20)
  const send = (touches: number) => socket.receive({
    ...sample(), stickhandling: { ...sample().stickhandling, touches },
  })
  send(3)
  socket.send.mockClear()
  socket.receive({ type: 'tracker_changed' })
  expect(socket.send).toHaveBeenCalledOnce()
  expect(input['latencyProfiler'].hasClockSync()).toBe(false)
  expect([state.trackerConnected, state.confidence, state.touchBaseline]).toEqual([true, 0, null])
  send(700)
  expect(state.pendingTouches).toBe(0)
  send(701)
  expect(state.pendingTouches).toBe(1)
  input.destroy()
})

it('keeps malformed frames away from the game and applies the next good one', () => {
  const state = new GameState()
  state.screen = 'playing'
  const input = new InputManager(state)
  input.connect()
  for (const message of malformed) FakeSocket.last.receive(message)
  expect([state.lastInputTime, state.lane, state.rawX, state.trackerConnected]).toEqual([0, 'center', 0.5, false])
  FakeSocket.last.receive(sample())
  expect([state.lane, state.rawX, state.trackerConnected]).toEqual(['left', 0.2, true])
  expect(state.lastInputTime).toBeGreaterThan(0)
  input.destroy()
})

it('reports a fault in the game’s own handling of a message, and keeps listening', () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})
  const fault = new Error('bug in the game')
  const handlers = {
    onRelayChange: vi.fn(), onTrackingInput: vi.fn(() => { throw fault }), onClockSyncResponse: vi.fn(),
    onTrackerConnected: vi.fn(), onTrackerDisconnected: vi.fn(),
  }
  const connection = new TrackerConnection(handlers)
  connection.connect()
  FakeSocket.last.receive('not json')
  expect(error).not.toHaveBeenCalled()
  FakeSocket.last.receive(sample())
  FakeSocket.last.receive(sample())
  expect(error).toHaveBeenCalledOnce() // once, not sixty times a second
  expect(error.mock.calls[0]).toContain(fault)
  FakeSocket.last.receive({ type: 'tracker_connected' })
  expect(handlers.onTrackerConnected).toHaveBeenCalledOnce()
  connection.destroy()
  error.mockRestore()
})
