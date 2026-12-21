import { describe, expect, it } from 'vitest'
import type { ClockSyncResponseMessage, TrackingInput } from '@shared/protocol'
import { LatencyProfiler } from './latency-profiler'

function makeInput(frameId: number): TrackingInput {
  return {
    type: 'input',
    ts: 1_700_000_000_000,
    raw: { x: 0.4, y: 0.5 },
    lane: 'center',
    deke: false,
    confidence: 0.9,
    stickhandling: {
      active: false,
      cooldown: false,
      frequency: 0,
      amplitude: 0,
    },
    debugTiming: {
      frameId,
      captureTs: 1_000,
      detectDoneTs: 1_012,
      sendTs: 1_015,
    },
  }
}

describe('LatencyProfiler', () => {
  it('derives a browser-time offset from clock sync', () => {
    const profiler = new LatencyProfiler()
    const response: ClockSyncResponseMessage = {
      type: 'clock_sync_response',
      t1: 100,
      t2: 1_000,
    }

    profiler.recordClockSyncResponse(response, 110)

    expect(profiler.hasClockSync()).toBe(true)
  })

  it('computes stage timings after receive, apply, and render', () => {
    const profiler = new LatencyProfiler()
    profiler.recordClockSyncResponse({
      type: 'clock_sync_response',
      t1: 100,
      t2: 1_000,
    }, 110)

    const input = makeInput(7)
    profiler.recordReceived(input, 123)
    profiler.recordApplied(input, 125)

    const snapshot = profiler.finalizeRenderedSamples(141)

    expect(snapshot).not.toBeNull()
    expect(snapshot?.current.totalMs).toBeCloseTo(36, 3)
    expect(snapshot?.current.cameraToDetectMs).toBeCloseTo(12, 3)
    expect(snapshot?.current.detectToSendMs).toBeCloseTo(3, 3)
    expect(snapshot?.current.sendToRecvMs).toBeCloseTo(3, 3)
    expect(snapshot?.current.recvToApplyMs).toBeCloseTo(2, 3)
    expect(snapshot?.current.applyToRenderMs).toBeCloseTo(16, 3)
  })

  it('discards stale clock offsets and in-flight timing on a phone restart', () => {
    const profiler = new LatencyProfiler()
    profiler.recordClockSyncResponse({ type: 'clock_sync_response', t1: 100, t2: 1000 }, 110)
    profiler.recordApplied(makeInput(12), 120)
    profiler.resetConnection()
    expect(profiler.hasClockSync()).toBe(false)
    profiler.recordClockSyncResponse({ type: 'clock_sync_response', t1: 200, t2: 2000 }, 230)
    expect(profiler.finalizeRenderedSamples(240)).toBeNull()
  })

  // The phone answers `t2` on its own clock. `ahead` is how far that clock leads the browser's.
  function sync(profiler: LatencyProfiler, at: number, rtt: number, ahead: number) {
    profiler.recordClockSyncResponse({ type: 'clock_sync_response', t1: at, t2: at + rtt / 2 + ahead }, at + rtt)
  }
  function sentFrom(phoneTime: number): TrackingInput {
    return { ...makeInput(1), debugTiming: { frameId: 1, captureTs: phoneTime - 20, detectDoneTs: phoneTime - 2, sendTs: phoneTime } }
  }

  it('keeps the best round trip of the last 45 seconds, not of the whole session', () => {
    const profiler = new LatencyProfiler()
    sync(profiler, 1_000, 2, 500)
    sync(profiler, 3_000, 30, 512)
    // The slower reply is noisier, so the earlier, tighter one still sets the offset.
    expect(profiler.transitTime(sentFrom(3_500 + 500), 3_505)).toBeCloseTo(5)
    expect(profiler.getStatusText()).toContain('RTT 2.0ms')
  })

  it('follows a drifting phone clock so live frames are never judged against a stale offset', () => {
    const profiler = new LatencyProfiler()
    sync(profiler, 1_000, 2, 500)
    // The phone gains 0.5 ms a second: 450 ms over a 15 minute session.
    const ahead = (at: number) => 500 + (at - 1_000) * 0.0005
    for (let at = 3_000; at <= 901_000; at += 2_000) sync(profiler, at, 6, ahead(at))
    const now = 901_100
    // Sent 5 ms ago. The session's best round trip would call it 455 ms old and drop it.
    expect(profiler.transitTime(sentFrom(now - 5 + ahead(now)), now)).toBeCloseTo(5, 0)
    // Drifting the other way must not hide a frame that really is stale.
    const slow = new LatencyProfiler()
    sync(slow, 1_000, 2, 500)
    for (let at = 3_000; at <= 901_000; at += 2_000) sync(slow, at, 6, 1_000 - ahead(at))
    expect(slow.transitTime(sentFrom(now - 300 + 1_000 - ahead(now)), now)).toBeCloseTo(300, 0)
  })

  it('restarts the stage averages when the estimate jumps', () => {
    const profiler = new LatencyProfiler()
    sync(profiler, 1_000, 40, 500)
    const input = makeInput(3)
    profiler.recordReceived(input, 1_123)
    profiler.recordApplied(input, 1_125)
    expect(profiler.finalizeRenderedSamples(1_141)).not.toBeNull()
    expect(profiler.getStatusText()).toContain('C>D')
    sync(profiler, 3_000, 4, 530)
    expect(profiler.getStatusText()).toBe('LAT waiting for samples | RTT 4.0ms')
  })

  it('expires a good offset even when no more replies arrive', () => {
    const profiler = new LatencyProfiler()
    sync(profiler, 1_000, 4, 500)
    expect(profiler.transitTime(sentFrom(61_000), 61_000)).toBe(0)
    expect(profiler.hasClockSync()).toBe(false)
  })

  it('trusts no transit time while every recent round trip is slow', () => {
    const profiler = new LatencyProfiler()
    sync(profiler, 1_000, 4, 500)
    for (let at = 3_000; at <= 61_000; at += 2_000) sync(profiler, at, 140, 500)
    expect(profiler.transitTime(sentFrom(60_000 + 500), 61_500)).toBe(0)
    expect(profiler.hasClockSync()).toBe(false)
    profiler.recordApplied(sentFrom(62_000), 61_504)
    expect(profiler.finalizeRenderedSamples(61_510)).toBeNull()
  })

  it('measures the point shown at render when the camera is faster than the display', () => {
    const profiler = new LatencyProfiler()
    sync(profiler, 100, 4, 500)
    const older = sentFrom(700)
    const latest = sentFrom(708)
    latest.debugTiming!.frameId = 2
    profiler.recordApplied(older, 203)
    profiler.recordApplied(latest, 211)
    const shown = profiler.finalizeRenderedSamples(215)
    expect(shown?.average.totalMs).toBe(27)
    expect(shown?.current.frameId).toBe(2)
  })

  it('keeps the most recent timing samples in order after wrapping', () => {
    const profiler = new LatencyProfiler()
    sync(profiler, 100, 10, 500)
    for (let i = 0; i < 10_003; i++) {
      profiler.recordApplied(makeInput(i), 200 + i)
      profiler.finalizeRenderedSamples(201 + i)
    }
    const csv = profiler.buildCsv()!.split('\n')
    expect(csv.length).toBe(10001)
    expect(csv[1].split(',')[1]).toBe('3')
    expect(csv[10000].split(',')[1]).toBe('10002')
  })

  it('builds CSV output for recorded samples', () => {
    const profiler = new LatencyProfiler()
    profiler.recordClockSyncResponse({
      type: 'clock_sync_response',
      t1: 100,
      t2: 1_000,
    }, 110)

    const input = makeInput(9)
    profiler.recordReceived(input, 123)
    profiler.recordApplied(input, 125)
    profiler.finalizeRenderedSamples(141)

    const csv = profiler.buildCsv()

    expect(csv).toContain('recordedAtIso,frameId,totalMs')
    expect(csv).toContain(',9,')
  })
})
