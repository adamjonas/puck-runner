import { describe, expect, it } from 'vitest'
import { PenaltySeries, type PenaltyEvent } from './penalty-series'

function turn(s: PenaltySeries, goal: boolean) {
  s.cut(-1)
  s.update(750)
  if (goal) {
    s.cut(1)
    s.update(160)
  }
  s.shoot()
  s.update(400)
  expect(s.phase).toBe('result')
  expect(s.shot?.goal).toBe(goal)
}

function play(s: PenaltySeries, goal: boolean) {
  turn(s, goal)
  s.update(1900)
}

describe('Colby vs Cora', () => {
  it('keeps the shooter and goalie through the verdict, then trades roles at the same difficulty', () => {
    const events: PenaltyEvent[] = []
    const s = new PenaltySeries(0, event => events.push(event), 'duel')
    const duel = s.duel!
    for (let i = 0; i < 10; i++) {
      const shooter = i % 2 ? 'Cora' : 'Colby'
      const goalie = i % 2 ? 'Colby' : 'Cora'
      expect(duel.shooter.name).toBe(shooter)
      expect(duel.goalie.name).toBe(goalie)
      expect(duel.round).toBe(1 + Math.floor(i / 2))
      expect(s.clockMs).toBe(5250 - 250 * Math.floor(i / 2))
      expect(s.phase).toBe('ready')
      turn(s, !(i % 2))
      expect(duel.shooter.name).toBe(shooter)
      expect(duel.goalie.name).toBe(goalie)
      expect(duel.winner?.name).toBe(i < 9 ? undefined : 'Colby')
      s.update(1900)
    }
    expect(duel.colby.goals).toBe(5)
    expect(duel.cora.goals).toBe(0)
    expect(duel.colby.results).toEqual(Array(5).fill(true))
    expect(duel.cora.results).toEqual(Array(5).fill(false))
    expect(s.phase).toBe('complete')
    expect(events.filter(e => e === 'ready')).toHaveLength(9)
    expect(events.filter(e => e === 'release')).toHaveLength(10)
    s.cut(1)
    s.shoot()
    s.update(5000)
    expect(s.results).toHaveLength(10)
  })

  it('each goalie only learns from shots they faced', () => {
    const s = new PenaltySeries(0, undefined, 'duel')
    play(s, true)
    expect(s.goalieX).toBe(0)
    play(s, false)
    expect(s.goalieX).toBeCloseTo(.42)
    play(s, false)
    expect(s.goalieX).toBe(0)
  })

  it.each(['Colby', 'Cora'])('plays paired sudden death until %s wins with equal shots', winner => {
    const s = new PenaltySeries(0, undefined, 'duel')
    const d = s.duel!
    for (let i = 0; i < 10; i++) play(s, i < 6)
    expect(d.round).toBe(6)
    expect(d.winner).toBeNull()
    for (const goal of [true, false, false, true]) {
      for (let player = 0; player < 2; player++) {
        expect(s.clockMs).toBe(4250)
        play(s, goal)
        expect(d.winner).toBeNull()
      }
    }
    expect(d.round).toBe(10)
    play(s, winner === 'Colby')
    expect(d.winner).toBeNull()
    expect(s.phase).toBe('ready')
    play(s, winner === 'Cora')
    expect(d.winner?.name).toBe(winner)
    expect(d.winner?.goals).toBe(6)
    expect(d.colby.results.length).toBe(d.cora.results.length)
    expect(s.phase).toBe('complete')
  })

  it('waits for a new steady center hold during the handoff and fires at zero for both players', () => {
    const s = new PenaltySeries(0, undefined, 'duel')
    let now = 1000
    for (let i = 0; i < 2; i++) {
      s.update(25000)
      s.track(1, .9, now)
      s.track(0, .9, now += 50)
      s.track(0, .9, now += 150)
      s.track(-1, .9, now += 50)
      s.track(-1, .9, now += 50)
      expect(s.phase).toBe('ready')
      expect(s.remainingMs).toBe(5250)
      for (let j = 0; j <= 10; j++) s.track(0, .9, now += 50)
      expect(s.centered).toBe(true)
      s.track(-1, .9, now += 50)
      s.track(-1, .9, now += 50)
      s.update(s.clockMs - 750)
      s.track(1, .9, now += 4500)
      s.shoot()
      s.update(745)
      expect(s.shot).toBeNull()
      s.update(5)
      expect(s.shot?.goal).toBe(true)
      s.update(2300)
      now += 3050
      expect(s.centered).toBe(false)
    }
    expect(s.duel!.colby.goals).toBe(1)
    expect(s.duel!.cora.goals).toBe(1)
  })

  it('shows handoff progress only for a steady, visible puck at center', () => {
    const s = new PenaltySeries(0, undefined, 'duel')
    s.track(0, .9, 1000)
    s.track(0, .9, 1250)
    expect(s.centerProgress).toBe(.5)
    s.track(1, .9, 1300)
    expect(s.centerProgress).toBe(0)
    s.track(0, .9, 1400)
    s.track(0, .9, 1800)
    expect(s.centerProgress).toBe(.8)
    s.track(0, 0, 1900)
    expect(s.centerProgress).toBe(0)
    s.track(0, .9, 1950)
    s.track(0, .9, 2500)
    expect(s.centerProgress).toBe(1)
    expect(s.centered).toBe(true)
  })
})
