import { describe, expect, it, vi } from 'vitest'
import { DefenderRush, RUSH_WAVES, ZONES } from './defender-rush'

function advance(run: DefenderRush) { run.update(run.duration - run.phaseMs) }

describe('Defender Rush', () => {
  it('keeps all three pairs in the opening six waves and double-teams every wave after that', () => {
    const run = new DefenderRush(true)
    run.track('center', 0)
    advance(run)
    const pairs = new Set<string>()
    const startingWidths = new Set<number>()
    for (let wave = 1; wave <= RUSH_WAVES; wave++) {
      expect(run.wave).toBe(wave)
      const doubled = wave === 5 || wave > 6
      const handles = [2, 4, 6].includes(wave)
      expect(run.kind).toBe(handles ? 'stickhandle' : doubled ? 'trap' : 'dodge')
      expect(!!run.deke).toBe(handles)
      if (run.deke) {
        const d = run.deke
        expect(run.threats).toHaveLength(1)
        expect(run.ready).toBe(false)
        expect(d.crossings).toBe(0)
        pairs.add(d.pair.join('/'))
        const visit = (lane: typeof run.lane) => {
          run.track(lane, run.time)
          run.update(40)
          run.track(lane, run.time)
          run.update(100)
        }
        if (!d.next) visit(d.pair[0])
        visit(d.next!)
        expect(d.crossings).toBe(1)
        expect(run.ready).toBe(false)
        visit(d.next!)
        expect(run.ready).toBe(true)
        expect(d.pair).not.toContain(run.threats[0].lane)
        advance(run)
        advance(run)
        continue
      }
      expect(run.threats).toHaveLength(doubled ? 2 : 1)
      expect(run.blocked(run.origin)).toBe(true)
      const open = ZONES.filter(lane => !run.blocked(lane))
      expect(open).toHaveLength(doubled ? 1 : 2)
      if (wave > 6) startingWidths.add(run.threats[1].from - run.threats[0].from)
      // Staying put never clears a wave, however the ball moves inside the zone.
      run.track(run.origin, run.time)
      run.track(run.origin, run.time + 1)
      expect(run.ready).toBe(false)
      for (const threat of run.threats) {
        run.track(threat.lane, run.time + 2)
        expect(run.ready).toBe(false)
      }
      run.track(open[0], run.time + 3)
      expect(run.ready).toBe(true)
      advance(run)
      expect(run.results.at(-1)).toBe(true)
      advance(run)
    }
    expect(run.phase).toBe('complete')
    expect(pairs).toEqual(new Set(['left/right', 'left/center', 'center/right']))
    expect(startingWidths.size).toBeGreaterThan(1)
    expect(run.score).toBe(RUSH_WAVES)
  })

  it('ignores repeats and center transit, requires a round trip, then turns the defender only once', () => {
    const event = vi.fn()
    const run = new DefenderRush(false, 0, event)
    advance(run)
    advance(run)
    advance(run)
    const d = run.deke!
    expect(d.next).toBeNull()
    run.move('right')
    run.move('center')
    run.move('right')
    expect(d.next).toBe('left')
    expect(d.crossings).toBe(0)
    run.move('center')
    run.move('left')
    run.move('left')
    expect(d.crossings).toBe(1)
    expect(d.next).toBe('right')
    expect(run.threats[0].turn).toBeUndefined()
    run.move('center')
    run.move('right')
    const turn = run.threats[0].turn
    expect(turn).toBeDefined()
    expect(run.threats[0].lane).toBe('center')
    run.move('center')
    run.move('left')
    expect(run.threats[0].turn).toBe(turn)
    expect(event.mock.calls.filter(([event]) => event === 'cross')).toHaveLength(2)
    advance(run)
    expect(run.results).toEqual([false, true])
    advance(run)
    expect(run.deke).toBeNull()
  })

  it('rejects a one-frame jump, keeps a short blink and reanchors after a tracking loss', () => {
    const run = new DefenderRush(true)
    run.track('left', 5)
    for (let i = 0; i < 3; i++) advance(run)
    const d = run.deke!
    run.track('right', 100)
    run.track('left', 117)
    expect(d.crossings).toBe(0)
    run.blink(132)
    run.track('right', 150)
    run.track('right', 180)
    expect(d.crossings).toBe(1)
    run.blink(200)
    run.blink(220)
    run.blink(240)
    run.track('left', 260)
    run.track('left', 300)
    expect(d.crossings).toBe(1)
    expect(d.next).toBe('right')
    advance(run)
    run.track('right', 400)
    run.track('right', 450)
    expect(run.results).toEqual([false, false])
    expect(d.crossings).toBe(1)
  })

  it.each([30, 60, 120])('recognizes quick round trips at %i Hz without credit for a single noisy reading', fps => {
    const run = new DefenderRush(true)
    const dt = 1000 / fps
    run.track('left', 0)
    for (let i = 0; i < 3; i++) advance(run)
    const visit = (lane: typeof run.lane, frames: number) => {
      for (let i = 0; i < frames; i++) {
        run.track(lane, run.time)
        run.update(dt)
      }
    }
    const quick = Math.ceil(40 / dt) + 1
    visit('right', 1)
    visit('left', quick)
    expect(run.deke!.crossings).toBe(0)
    visit('center', quick)
    visit('right', quick)
    expect(run.deke!.crossings).toBe(1)
    visit('center', quick)
    visit('left', quick)
    expect(run.ready).toBe(true)
  })

  it('keeps a keyboard deke intact when a tracker connects or disconnects', () => {
    const run = new DefenderRush(false)
    run.move('left')
    for (let i = 0; i < 3; i++) advance(run)
    run.move('right')
    run.loseSignal()
    run.move('left')
    expect(run.ready).toBe(true)
  })

  it('shortens each approach by 100 ms and each break by 30 ms through wave 15', () => {
    const run = new DefenderRush(false)
    expect(RUSH_WAVES).toBe(15)
    expect(run.duration).toBe(3000)
    advance(run)
    for (let i = 0; i < RUSH_WAVES; i++) {
      expect(run.phase).toBe('attack')
      expect(run.wave).toBe(i + 1)
      expect(run.rampProgress).toBeCloseTo(i / (RUSH_WAVES - 1))
      expect(run.duration).toBe(2300 - i * 100)
      expect(run.approachMs).toBe(run.duration)
      advance(run)
      expect(run.phase).toBe('result')
      expect(run.duration).toBe(1100 - 30 * i)
      advance(run)
    }
    expect(run.phase).toBe('complete')
    expect(run.time).toBe(40350)
  })

  it('allows a last-second dodge until the 900 ms deadline on the final wave', () => {
    const run = new DefenderRush(false)
    advance(run)
    for (let wave = 1; wave < RUSH_WAVES; wave++) {
      advance(run)
      advance(run)
    }
    run.update(899)
    expect(run.wave).toBe(15)
    expect(run.phase).toBe('attack')
    expect(run.results).toHaveLength(14)
    run.move(ZONES.find(lane => !run.blocked(lane))!)
    run.update(1)
    expect(run.phase).toBe('result')
    expect(run.results).toHaveLength(15)
    expect(run.score).toBe(1)
    advance(run)
    expect(run.phase).toBe('complete')
  })

  it('locks the starting zone, judges at contact and never awards a late dodge', () => {
    const run = new DefenderRush(true)
    run.track('right', 1)
    advance(run)
    expect(run.kind).toBe('dodge')
    expect(run.threats.map(t => t.lane)).toEqual(['right'])
    run.track('center', 2)
    expect(run.ready).toBe(true)
    run.track('right', 3)
    advance(run)
    run.track('left', 4)
    expect(run.results).toEqual([false])
    advance(run)
    expect(run.origin).toBe('left')
    expect(run.deke!.next).toBe('right')
    run.track('right', 80)
    run.track('right', 120)
    run.track('left', 180)
    run.track('left', 220)
    advance(run)
    expect(run.results).toEqual([false, true])
  })

  it('keeps a defender on its line until a completed deke', () => {
    const run = new DefenderRush(true)
    run.track('left', 1)
    advance(run)
    for (let wave = 1; wave <= RUSH_WAVES; wave++) {
      const aimed = run.threats.map(t => t.lane)
      // Single-frame lane changes cannot fake out a defender.
      for (let i = 0; i < 12; i++) {
        run.track(ZONES[i % 3], run.time + i)
        run.update(run.duration / 13)
        if (run.phase === 'attack') expect(run.threats.map(t => t.lane)).toEqual(aimed)
      }
      advance(run)
      expect(run.threats.map(t => t.lane)).toEqual(aimed)
      advance(run)
    }
    expect(run.phase).toBe('complete')
  })

  it('mixes diagonal approaches and double teams, signals each crossing and finishes once', () => {
    const event = vi.fn()
    const run = new DefenderRush(false, 6, event)
    advance(run)
    const angles = new Set<number>()
    let doubles = 0
    for (let i = 0; i < RUSH_WAVES; i++) {
      expect(run.phase).toBe('attack')
      expect(run.ready).toBe(false)
      for (const t of run.threats) angles.add(Math.sign(t.from - ZONES.indexOf(t.lane) + 1))
      const safe = ZONES.filter(lane => !run.blocked(lane))
      if (run.threats.length === 2) {
        expect(safe).toHaveLength(1)
        doubles++
      }
      if (run.deke) {
        if (!run.deke.next) run.move(run.deke.pair[0])
        run.move(run.deke.next!)
        run.move(run.deke.next!)
      } else run.move(safe[0])
      expect(run.ready).toBe(true)
      advance(run)
      expect(run.score).toBe(i + 1)
      advance(run)
    }
    expect([...angles]).toEqual(expect.arrayContaining([-1, 1]))
    expect(doubles).toBe(10)
    expect(run.phase).toBe('complete')
    expect(run.newBest).toBe(true)
    run.update(2000)
    expect(event.mock.calls.filter(([name]) => name === 'complete')).toHaveLength(1)
    expect([...new Set(event.mock.calls.map(([name]) => name))].sort()).toEqual(['attack', 'clear', 'complete', 'cross'])
  })

  it('is independent of frame cadence and ignores the arrow keys during phone play', () => {
    const a = new DefenderRush(true), b = new DefenderRush(true)
    a.update(6123)
    for (let i = 0; i < 6123; i++) b.update(1)
    expect([a.wave, a.phaseMs, a.phase]).toEqual([b.wave, b.phaseMs, b.phase])
    const run = new DefenderRush(true)
    run.track('left', 1)
    advance(run)
    run.move('center')
    expect(run.lane).toBe('left')
  })
})
