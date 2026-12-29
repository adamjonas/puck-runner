import { EventEmitter, once } from 'node:events'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { WriteStream } from 'node:fs'
import { WebSocket } from 'ws'
import { describe, expect, it, vi } from 'vitest'
import config from '../../shared/tracker-config.json'
import { CONFIDENCE, MESSAGE_TYPES, type ServerMessage } from '../../shared/protocol'
import { TRACKING_CONFIDENCE_MIN, TRACKING_CONFIDENCE_SOLID } from '../src/runtime-config'
import { PENALTY_CONFIDENCE } from '../src/penalty-series'
import { attachRelay, createRelay, wsRelayPlugin } from './ws-plugin'

function client() {
  const send = vi.fn<(data: string | Buffer, options?: { binary: boolean }) => void>()
  const socket = Object.assign(new EventEmitter(), {
    readyState: Number(WebSocket.OPEN), send, terminate: vi.fn(() => { socket.emit('close') }),
  })
  return {
    socket: socket as unknown as WebSocket, send,
    messages: () => send.mock.calls.map(([data]) => JSON.parse(String(data))),
    publish: (message: ServerMessage) => socket.emit('message', Buffer.from(JSON.stringify(message))),
    close: () => socket.emit('close'),
    terminate: socket.terminate,
    closing: () => { socket.readyState = WebSocket.CLOSING },
  }
}

describe('tracker relay', () => {
  it('keeps the typed protocol in sync with the wire names', () => {
    expect(MESSAGE_TYPES).toEqual(config.messageTypes)
    expect(Object.values(MESSAGE_TYPES).sort()).toEqual([
      'clock_sync_request', 'clock_sync_response', 'input', 'tracker_changed', 'tracker_connected', 'tracker_disconnected',
    ])
  })

  it('takes every confidence threshold from the shared config', () => {
    expect(CONFIDENCE).toEqual({ classify: 0.1, control: 0.15, solid: 0.5 })
    expect([TRACKING_CONFIDENCE_MIN, TRACKING_CONFIDENCE_SOLID, PENALTY_CONFIDENCE])
      .toEqual([config.confidence.control, config.confidence.solid, config.confidence.solid])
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

  it('keeps overlapping tracker streams and their clocks separate, including on failover', () => {
    const connect = createRelay()
    const game = client(), first = client(), next = client()
    connect(game.socket, 'game')
    connect(first.socket, 'tracker')
    const reply = { type: MESSAGE_TYPES.clockSyncResponse, t1: 10, t2: 77 }
    first.publish(reply)
    connect(next.socket, 'tracker')
    const sync = { type: MESSAGE_TYPES.clockSyncRequest, t1: 20 }
    game.publish(sync)
    expect(first.messages()).toEqual([])
    expect(next.messages()).toEqual([sync])
    first.publish({ ...reply, t1: 20 })
    const current = { ...reply, t1: 20, t2: 800 }
    next.publish(current)
    next.close()
    first.publish({ ...reply, t1: 30 })
    first.close()
    expect(game.messages()).toEqual([
      { type: 'tracker_connected' }, reply,
      { type: 'tracker_changed' }, current,
      { type: 'tracker_changed' }, { ...reply, t1: 30 },
      { type: 'tracker_disconnected' },
    ])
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

  it('passes each frame through as the text it arrived as, without decoding it', () => {
    const connect = createRelay()
    const game = client(), tracker = client()
    connect(game.socket, 'game')
    connect(tracker.socket, 'tracker')
    const frame = Buffer.from('{"type":"input","ts":1}')
    const decode = vi.spyOn(frame, 'toString')
    tracker.socket.emit('message', frame, false)
    expect(decode).not.toHaveBeenCalled()
    expect(game.send).toHaveBeenLastCalledWith(frame, { binary: false })
    const request = Buffer.from('{"type":"clock_sync_request","t1":4}')
    game.socket.emit('message', request, false)
    expect(tracker.send).toHaveBeenLastCalledWith(request, { binary: false })
    // Status messages are text frames too. A browser cannot JSON.parse a Blob.
    expect(game.send).toHaveBeenNthCalledWith(1, JSON.stringify({ type: 'tracker_connected' }), { binary: false })
  })

  it('decodes tracker frames only to record them', () => {
    const write = vi.fn()
    const connect = createRelay({ write } as unknown as WriteStream)
    const game = client(), tracker = client()
    connect(game.socket, 'game')
    connect(tracker.socket, 'tracker')
    const response = { type: MESSAGE_TYPES.clockSyncResponse, t1: 10, t2: 77 }
    tracker.publish(response)
    game.publish({ type: MESSAGE_TYPES.clockSyncRequest, t1: 11 })
    expect(write.mock.calls).toEqual([[JSON.stringify(response) + '\n']])
    expect(game.messages()).toEqual([{ type: 'tracker_connected' }, response])
  })

  it('drops a phone on Wi-Fi so it reconnects over a cable that is ready, and only that phone', () => {
    const connect = createRelay()
    const game = client(), old = client(), phone = client(), wired = client()
    connect(game.socket, 'game')
    connect(old.socket, 'tracker', '192.168.1.20')
    connect(phone.socket, 'tracker', '192.168.1.20')
    old.close()
    for (let beat = 0; beat < 2; beat++) connect.preferCable('169.254.10.20')
    expect(phone.terminate).not.toHaveBeenCalled()
    connect.preferCable('169.254.10.20')
    expect(phone.terminate).toHaveBeenCalledOnce()
    connect(wired.socket, 'tracker', '169.254.10.20')
    for (let beat = 0; beat < 60; beat++) connect.preferCable('169.254.10.20')
    expect(wired.terminate).not.toHaveBeenCalled()
    expect(game.terminate).not.toHaveBeenCalled()
    expect(game.messages()).toEqual([
      { type: 'tracker_connected' }, { type: 'tracker_disconnected' }, { type: 'tracker_connected' },
    ])
  })

  it('serves the game and its finished build from the same relay', async () => {
    const plugin = wsRelayPlugin()
    expect(typeof plugin.configureServer).toBe('function')
    expect(typeof plugin.configurePreviewServer).toBe('function')

    const server = createServer()
    attachRelay(server, { refuseOthers: true })
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const { port } = server.address() as AddressInfo
    const open = async (path: string) => {
      const socket = new WebSocket(`ws://127.0.0.1:${port}${path}`)
      const inbox: unknown[] = []
      socket.on('message', data => inbox.push(JSON.parse(String(data))))
      await once(socket, 'open')
      return { socket, inbox }
    }
    try {
      const game = await open('/ws/game')
      const tracker = await open('/ws/tracker?from=phone')
      tracker.socket.send('{"type":"input","ts":1}')
      game.socket.send('{"type":"clock_sync_request","t1":4}')
      await vi.waitFor(() => {
        expect(game.inbox).toEqual([{ type: 'tracker_connected' }, { type: 'input', ts: 1 }])
        expect(tracker.inbox).toEqual([{ type: 'clock_sync_request', t1: 4 }])
      })
      // A page left open from `npm run dev` keeps asking for its reload socket. Answer at once.
      const stale = new WebSocket(`ws://127.0.0.1:${port}/`)
      await expect(once(stale, 'open')).rejects.toThrow()
    } finally {
      server.closeAllConnections()
      server.close()
    }
  })
})
