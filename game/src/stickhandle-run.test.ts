import { describe, expect, it } from 'vitest'
import type { Lane } from '@shared/protocol'
import {
  BLINK_MS, MAX_CROSSINGS_PER_MESSAGE, STICKHANDLE_COUNTDOWN_MS, STICKHANDLE_MS, StickhandleRun, type StickhandleEvent,
} from './stickhandle-run'

describe('StickhandleRun', () => {
  it('counts down 3, 2, 1 then starts at a full minute and ignores earlier crossings', () => {
    const events: StickhandleEvent[] = []
    const run = new StickhandleRun(5, e => events.push(e))
    expect(run.phase).toBe('countdown')
    for (const [i, lane] of (['left', 'right', 'left'] as const).entries()) {
      expect(run.countdownNumber).toBe(3 - i)
      run.track(lane, i * 1000)
      run.update(1000)
    }
    expect(events).toEqual(['tick', 'tick', 'tick', 'go'])
    expect(run.phase).toBe('counting')
    expect(run.remainingMs).toBe(60_000)
    expect(run.count).toBe(0)
    run.track('right', 3000)
    expect(run.count).toBe(0)
  })

  it.each<[Lane[], number]>([
    [['left', 'right', 'left', 'right'], 3],
    [['left', 'center', 'left'], 0],
    [['left', 'center', 'right'], 1],
    [['center', 'center', 'right', 'right', 'center'], 0],
    [['right', 'left', 'left', 'center', 'center', 'right'], 2],
  ])('counts %j as %i', (lanes, expected) => {
    const run = new StickhandleRun()
    run.update(STICKHANDLE_COUNTDOWN_MS)
    lanes.forEach((lane, i) => run.track(lane, 3000 + i * 16))
    expect(run.count).toBe(expected)
  })

  it('retains only the most recent crossing for the 200 ms ice highlight', () => {
    const events: StickhandleEvent[] = []
    const run = new StickhandleRun(0, e => events.push(e))
    run.update(3010)
    run.track('left', 3010)
    run.update(30)
    run.track('right', 3040)
    expect([run.lastCrossSide, run.lastCrossAt]).toEqual([1, 3040])
    run.update(150)
    run.track('left', 3190)
    expect([run.lastCrossSide, run.lastCrossAt]).toEqual([-1, 3190])
    expect(events.filter(e => e === 'cross')).toHaveLength(2)
  })

  it('forgets the previous side on signal loss', () => {
    const run = new StickhandleRun()
    run.update(3000)
    run.track('left', 3120)
    run.loseSignal()
    run.track('right', 3350)
    expect(run.count).toBe(0)
    run.track('left', 3400)
    expect(run.count).toBe(1)
  })

  describe('with a phone that counts crossings', () => {
    function counting(events?: StickhandleEvent[]) {
      const run = new StickhandleRun(0, events ? e => events.push(e) : undefined)
      run.update(STICKHANDLE_COUNTDOWN_MS)
      return run
    }

    it('takes the first total as the baseline and pays only what is added afterwards', () => {
      const run = counting()
      run.track('left', 3000, 812)
      expect(run.count).toBe(0)
      run.track('left', 3016, 812)
      run.track('right', 3033, 813)
      run.track('right', 3050, 813)
      expect(run.count).toBe(1)
    })

    it('starts from the first outside zone even if the phone remembers a pre-countdown side', () => {
      const run = counting()
      run.track('center', 3000, 4)
      run.track('right', 3016, 5)
      expect(run.count).toBe(0)
      run.track('left', 3033, 6)
      expect(run.count).toBe(1)
      run.loseSignal()
      run.track('center', 3500, 6)
      run.track('right', 3520, 7)
      expect(run.count).toBe(1)
    })

    it('uses the full jump to infer the side even when points are capped', () => {
      const run = counting()
      run.track('left', 3000, 0)
      run.track('center', 3150, 5)
      expect([run.count, run.side]).toEqual([MAX_CROSSINGS_PER_MESSAGE, 1])
    })

    it('counts a zone visit that never arrived as its own frame', () => {
      const events: StickhandleEvent[] = []
      const run = counting(events)
      run.track('left', 3000, 10)
      // Wi-Fi stalled: right and back to left happened between these two frames.
      run.track('left', 3150, 12)
      expect(run.count).toBe(2)
      expect([run.side, run.lastCrossSide, run.lastCrossAt]).toEqual([-1, -1, run.time])
      expect(events.filter(e => e === 'cross')).toHaveLength(1)
      // The newest frame can already be back over the middle.
      run.track('center', 3300, 13)
      expect([run.count, run.side, run.lastCrossSide]).toEqual([3, 1, 1])
    })

    it('trusts the phone over the lane in the frame, in both directions', () => {
      const run = counting()
      run.track('left', 3000, 5)
      run.track('right', 3016, 5)
      expect(run.count).toBe(0)
      run.track('right', 3033, 6)
      expect(run.count).toBe(1)
    })

    it('ignores totals during the countdown and after the minute', () => {
      const run = new StickhandleRun()
      run.track('left', 0, 3)
      run.update(STICKHANDLE_COUNTDOWN_MS - 1)
      run.track('right', 2999, 9)
      run.update(1)
      run.track('right', 3000, 9)
      run.track('left', 3016, 10)
      expect(run.count).toBe(1)
      run.update(STICKHANDLE_MS)
      run.track('right', 63100, 14)
      expect(run.count).toBe(1)
    })

    it('starts a new baseline after signal loss and when the phone app restarts', () => {
      const run = counting()
      run.track('left', 3000, 40)
      run.loseSignal()
      run.track('right', 3400, 44)
      expect(run.count).toBe(0)
      run.track('left', 3416, 45)
      expect(run.count).toBe(1)
      run.track('right', 3433, 2)
      expect(run.count).toBe(1)
      run.track('left', 3450, 3)
      expect(run.count).toBe(2)
    })

    it('caps one frame and still consumes the whole jump', () => {
      const run = counting()
      run.track('left', 3000, 100)
      run.track('right', 3016, 150)
      expect(run.count).toBe(MAX_CROSSINGS_PER_MESSAGE)
      run.track('right', 3033, 150)
      expect(run.count).toBe(MAX_CROSSINGS_PER_MESSAGE)
    })

    it('falls back to lanes for a phone that sends no total', () => {
      const run = counting()
      run.track('left', 3000, 7)
      run.track('right', 3016)
      run.track('left', 3033)
      expect(run.count).toBe(2)
      // A later total is a baseline again, never a jump from the old one.
      run.track('right', 3050, 90)
      expect(run.count).toBe(2)
    })
  })

  describe('when the ball blinks out behind the stick', () => {
    function counting() {
      const run = new StickhandleRun()
      run.update(STICKHANDLE_COUNTDOWN_MS)
      return run
    }

    it('keeps the side through one or two unseen frames', () => {
      const run = counting()
      run.track('left', 3000)
      run.blink(3016)
      expect(run.holding(3020)).toBe(true)
      run.blink(3033)
      run.track('right', 3050)
      expect(run.count).toBe(1)
      expect(run.holding(3050)).toBe(false)
    })

    it('expires a blink before reacquisition even when the game has not rendered', () => {
      const run = counting()
      run.track('left', 3000, 20)
      run.blink(3016)
      run.track('right', 3100, 21)
      expect(run.count).toBe(0)
    })

    it('keeps the phone baseline through a blink', () => {
      const run = counting()
      run.track('left', 3000, 20)
      run.blink(3016)
      run.track('right', 3033, 21)
      expect(run.count).toBe(1)
    })

    it('forgets the side on the third unseen frame', () => {
      const run = counting()
      run.track('left', 3000)
      run.blink(3008)
      run.blink(3016)
      run.blink(3024)
      expect([run.side, run.holding(3024)]).toEqual([0, false])
      run.track('right', 3032)
      expect(run.count).toBe(0)
    })

    it('forgets the side when the gap outlasts the grace, however few frames it took', () => {
      const run = counting()
      run.track('left', 3000)
      run.blink(3000 + BLINK_MS + 1)
      expect(run.side).toBe(0)
      run.track('left', 4000)
      run.blink(4016)
      expect(run.holding(4000 + BLINK_MS)).toBe(true)
      expect(run.holding(4000 + BLINK_MS + 1)).toBe(false)
    })

    it('never forgives a blink with nothing seen before it', () => {
      const run = counting()
      run.blink(3000)
      expect(run.holding(3000)).toBe(false)
      run.track('left', 3016)
      run.loseSignal()
      run.blink(3020)
      expect(run.holding(3020)).toBe(false)
    })
  })

  it('carries excess frame time over the countdown and clamps the last frame exactly once', () => {
    const events: StickhandleEvent[] = []
    const run = new StickhandleRun(1, e => events.push(e))
    run.update(2990)
    run.update(17)
    expect(run.elapsed).toBe(7)
    run.track('left', 3007)
    run.track('right', 3020)
    run.track('left', 3040)
    expect(run.newBest).toBe(false)
    run.update(STICKHANDLE_MS - 8)
    expect(run.remainingMs).toBe(1)
    run.update(17)
    run.track('right', 63100)
    run.update(10000)
    expect(run.phase).toBe('complete')
    expect(run.remainingMs).toBe(0)
    expect(run.elapsed).toBe(60_000)
    expect(run.count).toBe(2)
    expect(run.newBest).toBe(true)
    expect(events.filter(e => e === 'complete')).toHaveLength(1)
    expect(run.centered).toBe(false)
  })

  it('does not claim a tied record and requires fresh centering at the end', () => {
    const run = new StickhandleRun(1)
    run.update(3000)
    run.track('right', 3030)
    run.track('left', 3080)
    run.track('center', 3200)
    run.update(60000)
    expect(run.newBest).toBe(false)
    expect(run.centered).toBe(false)
    run.track('center', 63100)
    run.track('center', 63250)
    expect(run.centered).toBe(true)
    run.loseSignal()
    expect(run.centered).toBe(false)
  })

  it('ignores invalid intervals', () => {
    const run = new StickhandleRun()
    for (const dt of [0, NaN, -100, Infinity]) run.update(dt)
    expect(run.time).toBe(0)
    expect(run.remainingMs).toBe(STICKHANDLE_MS)
  })
})
