import { mkdirSync, createWriteStream, type WriteStream } from 'node:fs'
import path from 'node:path'
import type { Plugin, ViteDevServer } from 'vite'
import { WebSocketServer, WebSocket } from 'ws'
import { MESSAGE_TYPES, WS_ENDPOINTS, type TrackerStatusMessage } from '../../shared/protocol'

const { trackerPath, gamePath } = WS_ENDPOINTS
const connected = JSON.stringify({ type: MESSAGE_TYPES.trackerConnected } satisfies TrackerStatusMessage)
const disconnected = JSON.stringify({ type: MESSAGE_TYPES.trackerDisconnected } satisfies TrackerStatusMessage)

function broadcast(peers: Set<WebSocket>, text: string): void {
  for (const peer of peers) {
    if (peer.readyState === WebSocket.OPEN) peer.send(text)
  }
}

/** Tracker input and clock replies go to displays. Clock requests take the reverse path. */
export function createRelay(log?: WriteStream) {
  const trackers = new Set<WebSocket>()
  const games = new Set<WebSocket>()

  return (ws: WebSocket, role: 'tracker' | 'game'): void => {
    const tracker = role === 'tracker'
    const clients = tracker ? trackers : games
    const peers = tracker ? games : trackers
    clients.add(ws)
    if (tracker && trackers.size === 1) broadcast(games, connected)
    if (!tracker && trackers.size) ws.send(connected)

    // Keep an interrupted client from taking down the relay. Cleanup runs on close.
    ws.on('error', () => ws.terminate())
    ws.on('message', data => {
      const text = data.toString()
      if (tracker) log?.write(text + '\n')
      broadcast(peers, text)
    })
    ws.once('close', () => {
      clients.delete(ws)
      if (tracker && !trackers.size) broadcast(games, disconnected)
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
