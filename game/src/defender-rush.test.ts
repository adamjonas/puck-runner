import { describe, expect, it, vi } from 'vitest'
import { DefenderRush, RUSH_WAVES, ZONES } from './defender-rush'

function advance(run: DefenderRush) { run.update(run.duration - run.phaseMs) }

function protect() {
  const run = new DefenderRush(true)
  run.track('left', 40, 1)
  advance(run)
  while (run.kind !== 'protect') {
    advance(run)
    advance(run)
  }
  expect(run.origin).toBe('left')
  return run
}

describe('Defender Rush', () => {
  it('limits reversals to waves 3 and 6 and requires a new zone in every later wave', () => {
    const run = new DefenderRush(true)
    run.track('center', 10, 0)
    advance(run)
    for (let wave = 1; wave <= 6; wave++) {
      expect(run.wave).toBe(wave)
      expect(run.required).toBe(wave === 3 ? 2 : wave === 6 ? 3 : 0)
      advance(run)
      advance(run)
    }
    const startingWidths = new Set<number>()
    for (let wave = 7; wave <= RUSH_WAVES; wave++) {
      expect(run.wave).toBe(wave)
      expect(run.required).toBe(0)
      expect(run.threats).toHaveLength(2)
      startingWidths.add(run.threats[1].from - run.threats[0].from)
      const open = ZONES.filter(lane => !run.blocked(lane))
      expect(open).toHaveLength(1)
      expect(open[0]).not.toBe(run.origin)
      // Neither a full count nor a missing counter can affect the movement task.
      run.track(run.origin, 100, run.time)
      run.track(run.origin, 104, run.time + 1)
      expect(run.ready).toBe(false)
      expect(run.touches).toBe(0)
      const otherDefender = run.threats.find(t => t.lane !== run.origin)!
      run.track(otherDefender.lane, undefined, run.time + 2)
      expect(run.ready).toBe(false)
      run.track(open[0], undefined, run.time + 3)
      expect(run.needsCounter).toBe(false)
      expect(run.ready).toBe(true)
      advance(run)
      expect(run.results.at(-1)).toBe(true)
      advance(run)
    }
    expect(run.phase).toBe('complete')
    expect(startingWidths.size).toBeGreaterThan(1)
    expect([run.score, run.protects]).toEqual([6, 0])
  })

  it('shortens the reaction window evenly across dodges, stickhandling and double teams', () => {
    const run = new DefenderRush(false)
    advance(run)
    const step = (2800 - 680) / (RUSH_WAVES - 1)
    for (let i = 0; i < RUSH_WAVES; i++) {
      expect(run.phase).toBe('attack')
      expect(run.wave).toBe(i + 1)
      expect(run.rampProgress).toBeCloseTo(i / (RUSH_WAVES - 1))
      expect(run.duration).toBe(Math.round(2800 - i * step))
      expect(run.approachMs).toBe(run.duration)
      advance(run)
      expect(run.phase).toBe('result')
      expect(run.duration).toBe(1100 - 30 * i)
      advance(run)
    }
    expect(run.phase).toBe('complete')
    expect(run.time).toBe(35100)
  })

  it('sends the check to a different zone on the last reversal and keeps it there through the result', () => {
    const run = protect()
    run.track('left', 40, 10)
    run.track('left', 41, 200)
    expect(run.blocked('left')).toBe(true)
    run.update(680)
    run.track('left', 42, 690)
    expect(run.blocked('left')).toBe(false)
    expect(run.blocked('center')).toBe(true)
    expect(run.score).toBe(0)
    run.update(250)
    run.track('left', 44, 940)
    advance(run)
    run.track('right', 45, 2500)
    expect(run.blocked('center')).toBe(true)
    expect([run.score, run.protects]).toEqual([1, 1])
    advance(run)
    expect(run.blocked('right')).toBe(true)
    expect(run.blocked('center')).toBe(false)
  })

  it('pulls the defender back if you leave early and lets you earn the fake again', () => {
    const run = protect()
    run.track('left', 120, 10)
    run.track('left', 122, 400)
    expect(run.blocked('left')).toBe(false)
    run.update(340)
    run.track('center', 122, 740)
    expect(run.blocked('left')).toBe(true)
    run.track('left', 125, 900)
    expect(run.ready).toBe(false)
    run.track('left', 127, 1300)
    expect(run.blocked('left')).toBe(false)
    advance(run)
    expect(run.score).toBe(1)
  })

  it('locks the starting zone, judges at contact and never awards a late dodge', () => {
    const run = new DefenderRush(true)
    run.track('right', 8, 1)
    advance(run)
    expect(run.kind).toBe('dodge')
    expect(run.threats.map(t => t.lane)).toEqual(['right'])
    run.track('center', 8, 2)
    expect(run.ready).toBe(true)
    run.track('right', 8, 3)
    advance(run)
    run.track('left', 9, 4)
    expect(run.results).toEqual([false])
    advance(run)
    expect(run.origin).toBe('left')
    run.track('center', 9, 5)
    advance(run)
    expect(run.results).toEqual([false, true])
  })

  it('requires new in-zone reversals, ignoring repeats, historical totals and lane changes', () => {
    const run = protect()
    run.track('left', 99, 20)
    expect(run.touches).toBe(0)
    run.track('left', 100, 25)
    run.track('left', 100, 26)
    expect(run.touches).toBe(1)
    run.track('center', 102, 30)
    run.track('left', 103, 40)
    expect(run.touches).toBe(0)
    run.track('left', 103 + run.required, 41)
    expect(run.ready).toBe(true)
    run.track('right', 110, 45)
    advance(run)
    expect(run.results.at(-1)).toBe(false)
  })

  it('rebases after signal loss and a restarted counter, and never counts missing totals', () => {
    const run = protect()
    run.track('left', 57, 1)
    run.loseSignal()
    run.track('left', 112, 7)
    run.track('left', 1, 8)
    run.track('left', undefined, 9)
    expect(run.needsCounter).toBe(true)
    run.track('left', 14, 10)
    expect(run.touches).toBe(0)
    run.track('left', 18, 11)
    expect(run.ready).toBe(true)
    advance(run)
    expect(run.results.at(-1)).toBe(true)
  })

  it('mixes diagonal approaches, double teams and progressively harder holds, then finishes once', () => {
    const event = vi.fn()
    const run = new DefenderRush(false, 6, event)
    advance(run)
    const angles = new Set<number>(), requirements = new Set<number>()
    let doubles = 0
    for (let i = 0; i < RUSH_WAVES; i++) {
      expect(run.phase).toBe('attack')
      expect(run.ready).toBe(false)
      for (const t of run.threats) angles.add(Math.sign(t.from - ZONES.indexOf(t.lane) + 1))
      if (run.kind === 'protect') {
        requirements.add(run.required)
        for (let j = 0; j < run.required; j++) run.handle()
        expect(run.blocked(run.origin)).toBe(false)
      } else {
        const safe = ZONES.filter(lane => !run.blocked(lane))
        if (run.threats.length === 2) {
          expect(safe).toHaveLength(1)
          doubles++
        }
        run.move(safe[0])
      }
      expect(run.ready).toBe(true)
      advance(run)
      expect(run.score).toBe(i + 1)
      advance(run)
    }
    expect([...angles]).toEqual(expect.arrayContaining([-1, 1]))
    expect(doubles).toBeGreaterThan(1)
    expect(requirements.size).toBeGreaterThan(1)
    expect(run.phase).toBe('complete')
    expect(run.newBest).toBe(true)
    run.update(2000)
    expect(event.mock.calls.filter(([name]) => name === 'complete')).toHaveLength(1)
  })

  it('is independent of frame cadence and ignores manual scoring during phone play', () => {
    const a = new DefenderRush(true), b = new DefenderRush(true)
    a.update(6123)
    for (let i = 0; i < 6123; i++) b.update(1)
    expect([a.wave, a.phaseMs, a.phase]).toEqual([b.wave, b.phaseMs, b.phase])
    const run = protect()
    run.handle()
    run.move('center')
    expect([run.touches, run.lane]).toEqual([0, 'left'])
  })
})
