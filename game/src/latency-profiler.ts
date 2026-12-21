import { MESSAGE_TYPES } from '@shared/protocol'
import type {
  ClockSyncRequestMessage,
  ClockSyncResponseMessage,
  TrackingDebugTiming,
  TrackingInput,
} from '@shared/protocol'

const HISTORY_LIMIT = 30
const EXPORT_LIMIT = 10_000
// Two clocks drift apart by a few milliseconds a minute. Estimate the offset
// from recent replies only, so an hour-old best case cannot misdate live frames.
const CLOCK_SYNC_WINDOW_MS = 45_000
const MAX_SYNC_RTT_MS = 100

interface ClockSyncSample {
  at: number
  rtt: number
  offset: number
}

interface PendingLatencySample {
  frameId: number
  timing: TrackingDebugTiming
  recvTs: number
  applyTs?: number
}

export interface LatencyMetrics {
  frameId: number
  totalMs: number
  cameraToDetectMs: number
  detectToSendMs: number
  sendToRecvMs: number
  recvToApplyMs: number
  applyToRenderMs: number
}

export interface LatencySnapshot {
  current: LatencyMetrics
  average: LatencyMetrics
  summaryText: string
}

interface LatencyRecord extends LatencyMetrics {
  recordedAt: number
  captureTsBrowser: number
  detectDoneTsBrowser: number
  sendTsBrowser: number
  recvTsBrowser: number
  applyTsBrowser: number
  renderTsBrowser: number
  phoneToBrowserOffsetMs: number
  clockSyncRttMs: number
}

/**
 * Splits camera-to-display delay into stages. The last stage ends when the frame's
 * draw calls are submitted (`recordRenderedFrame`). The TV's own processing and
 * scanout come after that and are not measured: a TV outside Game Mode typically
 * adds another 30-100 ms.
 */
export class LatencyProfiler {
  // Controls consume every packet, but only the latest point reaches the display.
  private pending: PendingLatencySample | undefined
  private readonly history: LatencyMetrics[] = []
  private readonly records: LatencyRecord[] = []
  private nextRecord = 0
  private readonly clockSyncs: ClockSyncSample[] = []
  private phoneToBrowserOffsetMs: number | null = null
  private bestClockSyncRttMs: number | null = null

  resetConnection(): void {
    this.pending = undefined
    this.history.length = 0
    this.clockSyncs.length = 0
    this.phoneToBrowserOffsetMs = null
    this.bestClockSyncRttMs = null
  }

  createClockSyncRequest(now: number): ClockSyncRequestMessage {
    return {
      type: MESSAGE_TYPES.clockSyncRequest,
      t1: now,
    }
  }

  recordClockSyncResponse(message: ClockSyncResponseMessage, recvTs: number): void {
    const rtt = recvTs - message.t1
    if (!Number.isFinite(rtt) || rtt <= 0) return

    const midpoint = (message.t1 + recvTs) / 2
    this.clockSyncs.push({ at: recvTs, rtt, offset: midpoint - message.t2 })
    this.refreshClock(recvTs)
  }

  private refreshClock(now: number): void {
    while (this.clockSyncs.length && this.clockSyncs[0].at < now - CLOCK_SYNC_WINDOW_MS) this.clockSyncs.shift()
    if (this.clockSyncs.length === 0) {
      this.resetConnection()
      return
    }

    // The quickest round trip bounds the error best. Prefer the newer of equals.
    const best = this.clockSyncs.reduce((a, b) => (b.rtt <= a.rtt ? b : a))
    if (best.rtt > MAX_SYNC_RTT_MS) {
      this.resetConnection()
      return
    }
    // A slow first handshake, or a long drift, invalidates the stage averages.
    if (this.phoneToBrowserOffsetMs !== null && Math.abs(this.phoneToBrowserOffsetMs - best.offset) > 10) {
      this.history.length = 0
    }
    this.bestClockSyncRttMs = best.rtt
    this.phoneToBrowserOffsetMs = best.offset
  }

  transitTime(input: TrackingInput, recvTs: number): number {
    if (this.clockSyncs.length && this.clockSyncs[0].at < recvTs - CLOCK_SYNC_WINDOW_MS) this.refreshClock(recvTs)
    if (!input.debugTiming || this.phoneToBrowserOffsetMs === null) return 0
    return Math.max(0, recvTs - (input.debugTiming.sendTs + this.phoneToBrowserOffsetMs))
  }

  /** The camera and socket use the same clock, even before the first sync reply. */
  captureAge(input: TrackingInput, recvTs: number): number {
    const timing = input.debugTiming
    const onPhone = timing ? timing.sendTs - timing.captureTs : 0
    return onPhone + this.transitTime(input, recvTs)
  }

  recordReceived(input: TrackingInput, recvTs: number): void {
    const timing = input.debugTiming
    if (!timing) return

    this.pending = { frameId: timing.frameId, timing, recvTs }
  }

  recordApplied(input: TrackingInput, applyTs: number): void {
    const timing = input.debugTiming
    if (!timing) {
      this.pending = undefined
      return
    }
    const recvTs = this.pending?.frameId === timing.frameId ? this.pending.recvTs : applyTs
    this.pending = { frameId: timing.frameId, timing, recvTs, applyTs }
  }

  finalizeRenderedSamples(renderTs: number): LatencySnapshot | null {
    if (this.pending?.applyTs === undefined) return null
    const latest = this.buildMetrics(this.pending, renderTs)
    this.pending = undefined
    if (!latest) return null
    this.history.push(latest)
    if (this.history.length > HISTORY_LIMIT) this.history.shift()
    this.records[this.nextRecord] = latest
    this.nextRecord = (this.nextRecord + 1) % EXPORT_LIMIT

    const average = this.averageMetrics()
    return {
      current: latest,
      average,
      summaryText: this.formatSummary(average),
    }
  }

  getStatusText(): string {
    if (this.phoneToBrowserOffsetMs === null) {
      return 'LAT syncing clocks...'
    }

    if (this.history.length === 0) {
      const rtt = this.bestClockSyncRttMs ?? 0
      return `LAT waiting for samples | RTT ${rtt.toFixed(1)}ms`
    }

    return this.formatSummary(this.averageMetrics())
  }

  hasClockSync(): boolean {
    return this.phoneToBrowserOffsetMs !== null
  }

  buildCsv(): string | null {
    if (this.records.length === 0) return null

    const header = [
      'recordedAtIso',
      'frameId',
      'totalMs',
      'cameraToDetectMs',
      'detectToSendMs',
      'sendToRecvMs',
      'recvToApplyMs',
      'applyToRenderMs',
      'captureTsBrowser',
      'detectDoneTsBrowser',
      'sendTsBrowser',
      'recvTsBrowser',
      'applyTsBrowser',
      'renderTsBrowser',
      'phoneToBrowserOffsetMs',
      'clockSyncRttMs',
    ]

    const ordered = this.records.slice(this.nextRecord).concat(this.records.slice(0, this.nextRecord))
    const rows = ordered.map((record) => [
      new Date(record.recordedAt).toISOString(),
      record.frameId,
      record.totalMs.toFixed(3),
      record.cameraToDetectMs.toFixed(3),
      record.detectToSendMs.toFixed(3),
      record.sendToRecvMs.toFixed(3),
      record.recvToApplyMs.toFixed(3),
      record.applyToRenderMs.toFixed(3),
      record.captureTsBrowser.toFixed(3),
      record.detectDoneTsBrowser.toFixed(3),
      record.sendTsBrowser.toFixed(3),
      record.recvTsBrowser.toFixed(3),
      record.applyTsBrowser.toFixed(3),
      record.renderTsBrowser.toFixed(3),
      record.phoneToBrowserOffsetMs.toFixed(3),
      record.clockSyncRttMs.toFixed(3),
    ].join(','))

    return [header.join(','), ...rows].join('\n')
  }

  downloadCsv(): boolean {
    const csv = this.buildCsv()
    if (!csv) return false

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `puck-runner-latency-${new Date().toISOString().replaceAll(':', '-')}.csv`
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
    URL.revokeObjectURL(url)
    return true
  }

  private buildMetrics(
    pending: PendingLatencySample,
    renderTs: number,
  ): LatencyRecord | null {
    if (this.phoneToBrowserOffsetMs === null || pending.applyTs === undefined) {
      return null
    }

    const captureTs = pending.timing.captureTs + this.phoneToBrowserOffsetMs
    const detectDoneTs = pending.timing.detectDoneTs + this.phoneToBrowserOffsetMs
    const sendTs = pending.timing.sendTs + this.phoneToBrowserOffsetMs
    const clockSyncRttMs = this.bestClockSyncRttMs ?? 0

    return {
      recordedAt: Date.now(),
      frameId: pending.frameId,
      totalMs: renderTs - captureTs,
      cameraToDetectMs: detectDoneTs - captureTs,
      detectToSendMs: sendTs - detectDoneTs,
      sendToRecvMs: pending.recvTs - sendTs,
      recvToApplyMs: pending.applyTs - pending.recvTs,
      applyToRenderMs: renderTs - pending.applyTs,
      captureTsBrowser: captureTs,
      detectDoneTsBrowser: detectDoneTs,
      sendTsBrowser: sendTs,
      recvTsBrowser: pending.recvTs,
      applyTsBrowser: pending.applyTs,
      renderTsBrowser: renderTs,
      phoneToBrowserOffsetMs: this.phoneToBrowserOffsetMs,
      clockSyncRttMs,
    }
  }

  private averageMetrics(): LatencyMetrics {
    const total = this.history.reduce(
      (acc, sample) => {
        acc.totalMs += sample.totalMs
        acc.cameraToDetectMs += sample.cameraToDetectMs
        acc.detectToSendMs += sample.detectToSendMs
        acc.sendToRecvMs += sample.sendToRecvMs
        acc.recvToApplyMs += sample.recvToApplyMs
        acc.applyToRenderMs += sample.applyToRenderMs
        return acc
      },
      {
        totalMs: 0,
        cameraToDetectMs: 0,
        detectToSendMs: 0,
        sendToRecvMs: 0,
        recvToApplyMs: 0,
        applyToRenderMs: 0,
      },
    )
    const count = this.history.length || 1
    const latestFrameId = this.history[this.history.length - 1]?.frameId ?? 0

    return {
      frameId: latestFrameId,
      totalMs: total.totalMs / count,
      cameraToDetectMs: total.cameraToDetectMs / count,
      detectToSendMs: total.detectToSendMs / count,
      sendToRecvMs: total.sendToRecvMs / count,
      recvToApplyMs: total.recvToApplyMs / count,
      applyToRenderMs: total.applyToRenderMs / count,
    }
  }

  private formatSummary(metrics: LatencyMetrics): string {
    const rtt = this.bestClockSyncRttMs ?? 0
    return [
      `LAT ${Math.round(metrics.totalMs)}ms`,
      `C>D ${Math.round(metrics.cameraToDetectMs)}`,
      `D>S ${Math.round(metrics.detectToSendMs)}`,
      `S>R ${Math.round(metrics.sendToRecvMs)}`,
      `R>A ${Math.round(metrics.recvToApplyMs)}`,
      `A>R ${Math.round(metrics.applyToRenderMs)}`,
      `RTT ${Math.round(rtt)}ms`,
    ].join(' | ')
  }
}
