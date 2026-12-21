import { describe, expect, it } from 'vitest'
import type { Lane } from '@shared/protocol'
import { MESSAGE_TYPES } from '@shared/protocol'
import { describeRecording, summarizeRecording } from './tracking-replay'

interface Frame {
  lane?: Lane
  deke?: boolean
  confidence?: number
  touches?: number
  zoneCrossings?: number
  pause?: 'marking' | 'moving' | 'moved'
}

/** One recorded line per frame, 60 a second, the way the relay writes them. */
function record(frames: Frame[], stepMs = 1000 / 60): string[] {
  return frames.map((frame, i) => JSON.stringify({
    type: MESSAGE_TYPES.input,
    ts: 1_700_000_000_000 + Math.round(i * stepMs),
    raw: { x: 0.5, y: 0.5 },
    lane: frame.lane ?? 'center',
    deke: frame.deke ?? false,
    confidence: frame.confidence ?? 0.9,
    ...(frame.pause ? { trackingPause: frame.pause } : {}),
    playerView: true,
    stickhandling: {
      active: false, cooldown: false, frequency: 0, amplitude: 0,
      touches: frame.touches ?? 0,
      ...(frame.zoneCrossings === undefined ? {} : { zoneCrossings: frame.zoneCrossings }),
    },
    debugTiming: { frameId: i, captureTs: 5000 + i * stepMs, detectDoneTs: 5001 + i * stepMs, sendTs: 5002 + i * stepMs },
  }))
}

const repeat = (count: number, frame: Frame): Frame[] => Array.from({ length: count }, () => frame)

describe('summarizeRecording', () => {
  it('measures the length and rate of a session from capture times', () => {
    const summary = summarizeRecording(record(repeat(121, {})))
    expect(summary.samples).toBe(121)
    expect(summary.seconds).toBeCloseTo(2, 3)
    expect(summary.rateHz).toBeCloseTo(60, 1)
    expect(summary.longestGapMs).toBeCloseTo(1000 / 60, 3)
  })

  it('skips clock replies, half-written lines and anything else that is not tracker input', () => {
    const lines = record(repeat(3, {}))
    lines.splice(1, 0, JSON.stringify({ type: MESSAGE_TYPES.clockSyncResponse, t1: 1, t2: 2 }), '{"type":"input","ts":', '')
    const summary = summarizeRecording(lines)
    expect(summary.samples).toBe(3)
    expect(summary.skippedLines).toBe(2)
  })

  it('counts lane changes and dekes only while the ball is seen', () => {
    const summary = summarizeRecording(record([
      { lane: 'center' }, { lane: 'left' }, { lane: 'left', deke: true }, { lane: 'left', deke: true },
      { lane: 'right', confidence: 0 }, { lane: 'left' }, { lane: 'center' }, { lane: 'center', deke: true },
    ]))
    expect(summary.laneChanges).toBe(2)
    expect(summary.dekes).toBe(2)
  })

  it('reads touches and crossings as growth in the phone totals', () => {
    const summary = summarizeRecording(record([
      { touches: 40, zoneCrossings: 12 }, { touches: 41, zoneCrossings: 12 },
      { touches: 43, zoneCrossings: 14 }, { touches: 43, zoneCrossings: 15 },
    ]))
    expect(summary.touches).toBe(3)
    expect(summary.crossings.phone).toBe(3)
  })

  it('adds the totals from before and after a phone restart', () => {
    const summary = summarizeRecording(record([
      { touches: 40, zoneCrossings: 12 }, { touches: 42, zoneCrossings: 13 },
      { touches: 0, zoneCrossings: 0 }, { touches: 1, zoneCrossings: 2 },
    ]))
    expect(summary.touches).toBe(3)
    expect(summary.crossings.phone).toBe(3)
  })

  it('has no phone crossing count for a recording from an older phone build', () => {
    expect(summarizeRecording(record(repeat(4, { lane: 'left' }))).crossings.phone).toBeNull()
  })

  it('reads a recording from a phone build that sent no touch total either', () => {
    const lines = record(repeat(3, { lane: 'left' })).map(line => {
      const message = JSON.parse(line)
      delete message.stickhandling.touches
      return JSON.stringify(message)
    })
    expect(summarizeRecording(lines)).toMatchObject({ samples: 3, touches: 0 })
  })

  it('recounts crossings from lanes the way the game does without a phone total', () => {
    const summary = summarizeRecording(record([
      ...repeat(3, { lane: 'left' }), ...repeat(2, { lane: 'center' }), ...repeat(3, { lane: 'right' }),
      ...repeat(2, { lane: 'right', confidence: 0 }), ...repeat(3, { lane: 'left' }),
      ...repeat(4, { lane: 'left', confidence: 0 }), ...repeat(3, { lane: 'right' }),
    ]))
    // Left to right, back after a two-frame blink, then a real loss forgets the side.
    expect(summary.crossings.lanes).toBe(2)
    expect(summary.blinks).toBe(1)
    expect(summary.losses).toBe(1)
    expect(summary.seenShare).toBeCloseTo(14 / 20, 5)
  })

  it('shows what lane-only counting misses when the phone saw a visit between frames', () => {
    const summary = summarizeRecording(record([
      { lane: 'left', zoneCrossings: 0 }, { lane: 'left', zoneCrossings: 2 }, { lane: 'left', zoneCrossings: 2 },
    ]))
    expect(summary.crossings).toEqual({ phone: 2, game: 2, lanes: 0 })
  })

  it('treats a phone setup pause as a loss, whatever the camera saw', () => {
    const summary = summarizeRecording(record([
      ...repeat(2, { lane: 'left' }), { lane: 'left', pause: 'moving', confidence: 0 }, ...repeat(2, { lane: 'right' }),
    ]))
    expect(summary.crossings.lanes).toBe(0)
    expect(summary.losses).toBe(1)
  })

  it('matches gameplay when a blink expires on the returning sample', () => {
    const result = summarizeRecording(record([
      { lane: 'left' }, { confidence: 0 }, { lane: 'right' },
    ], 40))
    expect([result.losses, result.blinks, result.crossings.lanes]).toEqual([1, 0, 0])
  })

  it('does not credit a crossing over a silent gap', () => {
    const result = summarizeRecording(record([
      { lane: 'left', zoneCrossings: 10 }, { lane: 'right', zoneCrossings: 11 },
    ], 350))
    expect(result.losses).toBe(1)
    expect(result.crossings).toEqual({ phone: 1, game: 0, lanes: 0 })
  })

  it('reports an empty recording without dividing by zero', () => {
    const summary = summarizeRecording([])
    expect(summary).toMatchObject({ samples: 0, seconds: 0, rateHz: 0, seenShare: 0, touches: 0 })
  })
})

describe('describeRecording', () => {
  it('prints the counts someone compares between two builds', () => {
    const text = describeRecording('before.ndjson', summarizeRecording(record([
      ...repeat(60, { lane: 'left', zoneCrossings: 0 }), ...repeat(61, { lane: 'right', zoneCrossings: 1, touches: 2 }),
    ])))
    expect(text).toContain('before.ndjson')
    expect(text).toContain('121 samples over 2.0 s (60.0 Hz)')
    expect(text).toContain('1 lane change, 0 dekes, 2 touches')
    expect(text).toContain('1 counted by the phone, 1 scored by the game, 1 from lanes alone')
  })
})
