import {
  MESSAGE_TYPES,
  WS_ENDPOINTS,
  type ClockSyncRequestMessage,
  type ClockSyncResponseMessage,
  type TrackingInput,
} from '@shared/protocol'

import { isTrackingInput, isClockSyncResponse } from './tracking-validation'

interface TrackerConnectionHandlers {
  onRelayChange: (connected: boolean) => void
  onTrackingInput: (input: TrackingInput, recvTs: number) => void
  onClockSyncResponse: (message: ClockSyncResponseMessage, recvTs: number) => void
  onTrackerConnected: () => void
  onTrackerDisconnected: () => void
}

export class TrackerConnection {
  private ws: WebSocket | null = null
  private reconnectTimer: number | null = null
  private reconnectDelay = 1000
  private readonly maxReconnectDelay = 10000
  private destroyed = false

  constructor(private readonly handlers: TrackerConnectionHandlers) {}

  connect(): void {
    if (this.destroyed || this.ws) return

    const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
    const url = `${protocol}//${location.host}${WS_ENDPOINTS.gamePath}`

    try {
      this.ws = new WebSocket(url)
    } catch {
      this.scheduleReconnect()
      return
    }

    this.ws.onopen = () => {
      this.handlers.onRelayChange(true)
      console.log('[input] Connected to relay')
      this.reconnectDelay = 1000
    }

    this.ws.onmessage = (event) => {
      try {
        const recvTs = performance.now()
        const msg = JSON.parse(event.data)
        if (isTrackingInput(msg)) {
          this.handlers.onTrackingInput(msg, recvTs)
        } else if (isClockSyncResponse(msg)) {
          this.handlers.onClockSyncResponse(msg, recvTs)
        } else if (msg?.type === MESSAGE_TYPES.trackerConnected) {
          this.handlers.onTrackerConnected()
        } else if (msg?.type === MESSAGE_TYPES.trackerChanged) {
          // Run the same cleanup and handshake as a reconnect, keeping this socket open.
          this.handlers.onTrackerDisconnected()
          this.handlers.onTrackerConnected()
        } else if (msg?.type === MESSAGE_TYPES.trackerDisconnected) {
          this.handlers.onTrackerDisconnected()
        }
      } catch {
        // Drop malformed messages
      }
    }

    this.ws.onclose = () => {
      this.handlers.onRelayChange(false)
      console.log('[input] Disconnected from relay')
      this.handlers.onTrackerDisconnected()
      this.ws = null
      this.scheduleReconnect()
    }

    this.ws.onerror = () => {}
  }

  destroy(): void {
    this.destroyed = true

    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer)
      this.reconnectTimer = null
    }

    if (this.ws) {
      this.ws.onopen = null
      this.ws.onmessage = null
      this.ws.onerror = null
      this.ws.onclose = null
      this.ws.close()
      this.ws = null
    }
  }

  send(message: ClockSyncRequestMessage): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return false
    }

    this.ws.send(JSON.stringify(message))
    return true
  }

  private scheduleReconnect(): void {
    if (this.destroyed || this.reconnectTimer !== null) return

    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null
      this.reconnectDelay = Math.min(this.reconnectDelay * 2, this.maxReconnectDelay)
      this.connect()
    }, this.reconnectDelay)
  }
}
