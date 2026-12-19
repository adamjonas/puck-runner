import { EventEmitter } from 'node:events'
import { WebSocket } from 'ws'
import { describe, expect, it, vi } from 'vitest'
import config from '../../shared/tracker-config.json'
import { MESSAGE_TYPES, type ServerMessage } from '../../shared/protocol'
import { createRelay } from './ws-plugin'

function client() {
  const send = vi.fn<(data: string) => void>()
  const socket = Object.assign(new EventEmitter(), { readyState: Number(WebSocket.OPEN), send })
  return {
    socket: socket as unknown as WebSocket, send,
    messages: () => send.mock.calls.map(([data]) => JSON.parse(data)),
    publish: (message: ServerMessage) => socket.emit('message', Buffer.from(JSON.stringify(message))),
    close: () => socket.emit('close'),
    closing: () => { socket.readyState = WebSocket.CLOSING },
  }
}

describe('tracker relay', () => {
  it('keeps the typed protocol in sync with the wire names', () => {
    expect(MESSAGE_TYPES).toEqual(config.messageTypes)
    expect(Object.values(MESSAGE_TYPES).sort()).toEqual([
      'clock_sync_request', 'clock_sync_response', 'input', 'tracker_connected', 'tracker_disconnected',
    ])
  })

  it('announces first connection and last disconnect to both early and late game clients', () => {
    const connect = createRelay()
    const early = client(), late = client(), first = client(), second = client()
    connect(early.socket, 'game')
    expect(early.messages()).toEqual([])
    connect(first.socket, 'tracker')
    connect(late.socket, 'game')
    connect(second.socket, 'tracker')
    first.close()
    for (const game of [early, late]) expect(game.messages()).toEqual([{ type: 'tracker_connected' }])
    second.close()
    for (const game of [early, late]) expect(game.messages()).toEqual([
      { type: 'tracker_connected' }, { type: 'tracker_disconnected' },
    ])
    expect(first.send).not.toHaveBeenCalled()
    expect(second.send).not.toHaveBeenCalled()
  })

  it('forwards text only to open peers on the other side and forgets disconnected games', () => {
    const connect = createRelay()
    const game = client(), closing = client(), gone = client(), tracker = client()
    for (const c of [game, closing, gone]) connect(c.socket, 'game')
    closing.closing()
    gone.close()
    connect(tracker.socket, 'tracker')
    game.publish({ type: MESSAGE_TYPES.clockSyncRequest, t1: 10 })
    const response = { type: MESSAGE_TYPES.clockSyncResponse, t1: 10, t2: 77 }
    tracker.publish(response)
    expect(game.messages()).toEqual([{ type: 'tracker_connected' }, response])
    expect(tracker.messages()).toEqual([{ type: 'clock_sync_request', t1: 10 }])
    expect(closing.send).not.toHaveBeenCalled()
    expect(gone.send).not.toHaveBeenCalled()
  })
})
