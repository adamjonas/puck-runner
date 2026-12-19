import { describe, expect, it } from 'vitest'
import type { Lane } from '@shared/protocol'
import { STICKHANDLE_COUNTDOWN_MS, STICKHANDLE_MS, StickhandleRun, type StickhandleEvent } from './stickhandle-run'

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
