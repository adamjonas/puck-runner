import { mkdirSync, createWriteStream, type WriteStream } from 'node:fs'
import path from 'node:path'
import type { Plugin, ViteDevServer } from 'vite'
import { WebSocketServer, WebSocket, type RawData } from 'ws'
import { MESSAGE_TYPES, WS_ENDPOINTS, type TrackerStatusMessage } from '../../shared/protocol'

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

  return (ws: WebSocket, role: 'tracker' | 'game'): void => {
    const tracker = role === 'tracker'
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
}

export function wsRelayPlugin(): Plugin {
  const shouldRecordTracking = process.env.RECORD_TRACKING === '1'

  return {
    name: 'ws-relay',

    configureServer(server: ViteDevServer) {
      let trackingLog: WriteStream | undefined
      if (shouldRecordTracking) {
        const recordingsDir = path.resolve(process.cwd(), 'recordings')
        mkdirSync(recordingsDir, { recursive: true })
        const sessionTimestamp = new Date().toISOString().replaceAll(':', '-')
        const recordingPath = path.join(recordingsDir, `session-${sessionTimestamp}.ndjson`)
        trackingLog = createWriteStream(recordingPath, { flags: 'a' })
        server.httpServer?.once('close', () => trackingLog?.end())
        console.log(`[ws-relay] Recording tracker messages to ${recordingPath}`)
      }

      const relay = createRelay(trackingLog)
      const wss = new WebSocketServer({ noServer: true })
      server.httpServer?.on('upgrade', (request, socket, head) => {
        const path = request.url?.split('?', 1)[0]
        // Leave Vite's hot reload socket alone.
        if (path !== trackerPath && path !== gamePath) return
        wss.handleUpgrade(request, socket, head, ws => relay(ws, path === trackerPath ? 'tracker' : 'game'))
      })
      server.httpServer?.once('close', () => {
        for (const client of wss.clients) client.terminate()
        wss.close()
      })
    },
  }
}
