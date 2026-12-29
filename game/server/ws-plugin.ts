import { mkdirSync, createWriteStream, type WriteStream } from 'node:fs'
import type { IncomingMessage } from 'node:http'
import { networkInterfaces } from 'node:os'
import path from 'node:path'
import type { Duplex } from 'node:stream'
import type { Plugin, PreviewServer, ViteDevServer } from 'vite'
import { WebSocketServer, WebSocket, type RawData } from 'ws'
import { MESSAGE_TYPES, WS_ENDPOINTS, type TrackerStatusMessage } from '../../shared/protocol'
import { CABLE_CHECK_MS, cableAddress, CablePreference, linkName } from './cable-link'

const { trackerPath, gamePath } = WS_ENDPOINTS
const connected = JSON.stringify({ type: MESSAGE_TYPES.trackerConnected } satisfies TrackerStatusMessage)
const changed = JSON.stringify({ type: MESSAGE_TYPES.trackerChanged } satisfies TrackerStatusMessage)
const disconnected = JSON.stringify({ type: MESSAGE_TYPES.trackerDisconnected } satisfies TrackerStatusMessage)

/** Every frame goes out as text. A Buffer would otherwise reach the browser as a Blob. */
function broadcast(peers: Set<WebSocket>, frame: string | RawData, binary = false): void {
  for (const peer of peers) {
    if (peer.readyState === WebSocket.OPEN) peer.send(frame, { binary })
  }
}

/** Tracker input and clock replies go to displays. Clock requests take the reverse path. */
export function createRelay(log?: WriteStream) {
  const trackers = new Set<WebSocket>()
  const games = new Set<WebSocket>()
  const localAddresses = new WeakMap<WebSocket, string>()
  const preference = new CablePreference()
  let active: WebSocket | undefined
  let hasPublished = false

  // A reconnect may open before the old TCP connection closes. A display
  // must never mix the clocks, lane edges or running totals of two sockets.
  function useTracker(next: WebSocket | undefined): void {
    if (active === next) return
    if (!next) broadcast(games, disconnected)
    else if (!active) broadcast(games, connected)
    else if (hasPublished) broadcast(games, changed)
    active = next
    hasPublished = false
  }

  function connect(ws: WebSocket, role: 'tracker' | 'game', localAddress = ''): void {
    const tracker = role === 'tracker'
    localAddresses.set(ws, localAddress)
    const clients = tracker ? trackers : games
    clients.add(ws)
    if (tracker) useTracker(ws)
    else if (active) ws.send(connected)

    // Keep an interrupted client from taking down the relay. Cleanup runs on close.
    ws.on('error', () => ws.terminate())
    ws.on('message', (data, isBinary) => {
      if (!tracker) {
        if (active?.readyState === WebSocket.OPEN) active.send(data, { binary: isBinary === true })
        return
      }
      if (ws !== active) return
      hasPublished = true
      if (log) log.write(data.toString() + '\n')
      broadcast(games, data, isBinary === true)
    })
    ws.once('close', () => {
      clients.delete(ws)
      if (ws === active) useTracker([...trackers].at(-1))
    })
  }

  /** Drops a phone that is on Wi-Fi while the cable is ready. It reconnects within about a second, over the cable. */
  function preferCable(cable: string | null): void {
    const phone = active ? localAddresses.get(active) ?? '' : null
    if (!preference.shouldMove(cable, phone)) return
    console.log('[ws-relay] Cable ready. Moving the iPhone over from Wi-Fi.')
    active?.terminate()
  }

  return Object.assign(connect, { preferCable })
}

interface RelayHost {
  on(event: 'upgrade', listener: (request: IncomingMessage, socket: Duplex, head: Buffer) => void): unknown
  once(event: 'close', listener: () => void): unknown
}

/**
 * Serves the tracker and game sockets from `httpServer`. `refuseOthers` closes
 * any other socket request at once: right for the built game, which has no
 * hot reload socket to leave them to.
 */
export function attachRelay(httpServer: RelayHost, { refuseOthers = false } = {}): void {
  let trackingLog: WriteStream | undefined
  if (process.env.RECORD_TRACKING === '1') {
    const recordingsDir = path.resolve(process.cwd(), 'recordings')
    mkdirSync(recordingsDir, { recursive: true })
    const sessionTimestamp = new Date().toISOString().replaceAll(':', '-')
    const recordingPath = path.join(recordingsDir, `session-${sessionTimestamp}.ndjson`)
    trackingLog = createWriteStream(recordingPath, { flags: 'a' })
    console.log(`[ws-relay] Recording tracker messages to ${recordingPath}`)
  }

  const relay = createRelay(trackingLog)
  const wss = new WebSocketServer({ noServer: true })
  httpServer.on('upgrade', (request, socket, head) => {
    const path = request.url?.split('?', 1)[0]
    if (path !== trackerPath && path !== gamePath) {
      // In development this is Vite's hot reload socket. Leave it alone.
      if (refuseOthers) socket.destroy()
      return
    }
    wss.handleUpgrade(request, socket, head, ws => {
      const { localAddress } = request.socket
      if (path === trackerPath) console.log(`[ws-relay] iPhone connected over ${linkName(localAddress)}`)
      relay(ws, path === trackerPath ? 'tracker' : 'game', localAddress)
    })
  })
  const cableCheck = setInterval(() => relay.preferCable(cableAddress(networkInterfaces())), CABLE_CHECK_MS)
  cableCheck.unref()
  httpServer.once('close', () => {
    clearInterval(cableCheck)
    trackingLog?.end()
    for (const client of wss.clients) client.terminate()
    wss.close()
  })
}

/** `npm run dev` serves the source with hot reload. `npm run play` serves the last build, which no edit can disturb. */
export function wsRelayPlugin(): Plugin {
  return {
    name: 'ws-relay',
    configureServer(server: ViteDevServer) {
      if (server.httpServer) attachRelay(server.httpServer)
    },
    configurePreviewServer(server: PreviewServer) {
      attachRelay(server.httpServer, { refuseOthers: true })
    },
  }
}
