import { CONFIDENCE, type Lane, type TrackingInput } from '../../shared/protocol'
import { BLINK_MS, BLINK_SAMPLES, STICKHANDLE_COUNTDOWN_MS, StickhandleRun } from '../src/stickhandle-run'
import { isTrackingInput } from '../src/tracking-validation'
import { PAUSE_RESUME_INPUT_WINDOW_MS } from '../src/runtime-config'

/**
 * What one recorded session (`RECORD_TRACKING=1 npm run dev`) contained.
 * Record the same drill with two phone builds and compare the two summaries.
 */
export interface RecordingSummary {
  samples: number
  /** Lines that were not tracker input: clock replies and anything cut short. */
  skippedLines: number
  seconds: number
  rateHz: number
  longestGapMs: number
  /** Share of samples, 0 to 1, in which the game would have used the ball. */
  seenShare: number
  /** Times the ball was hidden for a frame or two and the game kept its place. */
  blinks: number
  /** Longer disappearances, and phone setup pauses. */
  losses: number
  laneChanges: number
  dekes: number
  touches: number
  crossings: {
    /** Growth in the phone's own total, or null for a phone build without one. */
    phone: number | null
    /** What Stickhandle mode would have scored from this recording. */
    game: number
    /** What it would have scored from the lanes alone, as it did before phones counted. */
    lanes: number
  }
}

/** A running total as the phone sends it: it only grows, and restarts from zero with the app. */
class Growth {
  total = 0
  private last: number | null = null
  add(value: number): void {
    if (this.last !== null) this.total += value >= this.last ? value - this.last : value
    this.last = value
  }
}

function counting(): StickhandleRun {
  const run = new StickhandleRun()
  run.update(STICKHANDLE_COUNTDOWN_MS)
  return run
}

export function summarizeRecording(lines: Iterable<string>): RecordingSummary {
  const inputs: TrackingInput[] = []
  let skippedLines = 0
  for (const line of lines) {
    if (!line.trim()) continue
    let message: unknown
    try { message = JSON.parse(line) } catch { message = null }
    if (isTrackingInput(message)) inputs.push(message)
    else skippedLines++
  }

  // The camera's clock when every sample has it: it leaves out network delay.
  const timed = inputs.every(input => input.debugTiming)
  const time = (input: TrackingInput): number => timed ? input.debugTiming!.captureTs : input.ts

  const touches = new Growth(), phoneCrossings = new Growth()
  const game = counting(), lanes = counting()
  let hasPhoneCrossings = false
  let seen = 0, blinks = 0, losses = 0, laneChanges = 0, dekes = 0, longestGapMs = 0
  let lastLane: Lane | null = null, lastDeke = false
  let lastTime: number | null = null, seenAt: number | null = null
  let hidden = 0, hiddenTooLong = false

  for (const input of inputs) {
    const now = time(input)
    if (lastTime !== null) {
      const gap = now - lastTime
      longestGapMs = Math.max(longestGapMs, gap)
      if (gap >= PAUSE_RESUME_INPUT_WINDOW_MS || gap < 0) {
        hiddenTooLong = true
        game.loseSignal()
        lanes.loseSignal()
      }
    }
    lastTime = now

    // Older phone builds sent neither total.
    if (input.stickhandling.touches !== undefined) touches.add(input.stickhandling.touches)
    const reported = input.stickhandling.zoneCrossings
    if (reported !== undefined) {
      hasPhoneCrossings = true
      phoneCrossings.add(reported)
    }

    if (input.trackingPause || input.confidence < CONFIDENCE.control) {
      hidden++
      if (input.trackingPause || hidden > BLINK_SAMPLES || seenAt === null || now - seenAt > BLINK_MS) hiddenTooLong = true
      for (const run of [game, lanes]) {
        if (input.trackingPause) run.loseSignal()
        else run.blink(now)
      }
      continue
    }

    // Only a gap between two sightings is a blink or a loss, not the wait for the first ball.
    if ((hidden > 0 || hiddenTooLong) && seenAt !== null) {
      if (hiddenTooLong || now - seenAt > BLINK_MS) losses++
      else blinks++
    }
    hidden = 0
    hiddenTooLong = false
    seenAt = now
    seen++
    if (lastLane !== null && input.lane !== lastLane) laneChanges++
    if (input.deke && !lastDeke) dekes++
    lastLane = input.lane
    lastDeke = input.deke
    game.track(input.lane, now, reported)
    lanes.track(input.lane, now)
  }

  const seconds = inputs.length > 1 ? (time(inputs[inputs.length - 1]) - time(inputs[0])) / 1000 : 0
  return {
    samples: inputs.length,
    skippedLines,
    seconds,
    rateHz: seconds > 0 ? (inputs.length - 1) / seconds : 0,
    longestGapMs,
    seenShare: inputs.length > 0 ? seen / inputs.length : 0,
    blinks,
    losses,
    laneChanges,
    dekes,
    touches: touches.total,
    crossings: { phone: hasPhoneCrossings ? phoneCrossings.total : null, game: game.count, lanes: lanes.count },
  }
}

function count(amount: number, one: string, many = `${one}s`): string {
  return `${amount} ${amount === 1 ? one : many}`
}

export function describeRecording(name: string, summary: RecordingSummary): string {
  const { crossings } = summary
  const phone = crossings.phone === null
    ? 'not counted by this phone build'
    : `${crossings.phone} counted by the phone`
  return [
    name,
    `  ${count(summary.samples, 'sample')} over ${summary.seconds.toFixed(1)} s (${summary.rateHz.toFixed(1)} Hz), ` +
      `longest gap ${summary.longestGapMs.toFixed(0)} ms`,
    `  ball seen in ${(summary.seenShare * 100).toFixed(1)}% of samples; ` +
      `${count(summary.blinks, 'blink')} of a frame or two, ${count(summary.losses, 'longer loss', 'longer losses')}`,
    `  ${count(summary.laneChanges, 'lane change')}, ${count(summary.dekes, 'deke')}, ${count(summary.touches, 'touch', 'touches')}`,
    `  crossings: ${phone}, ${crossings.game} scored by the game, ${crossings.lanes} from lanes alone`,
    ...(summary.skippedLines > 0 ? [`  ${count(summary.skippedLines, 'other line')} skipped`] : []),
  ].join('\n')
}
