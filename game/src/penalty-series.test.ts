import { describe, expect, it } from 'vitest'
import { PerspectiveCamera, Vector3 } from 'three'
import { flightPoint, penaltyCamera, PUCK_HEIGHT, puckPosition } from './penalty-motion'
import { NET, PenaltySeries, type PenaltyEvent, type Side } from './penalty-series'
import { TRACKED_MOVE_MS } from './runtime-config'

function deke(s: PenaltySeries, side: Side = -1, wait = 225) {
  s.cut(side)
  s.update(750)
  s.cut(side === -1 ? 1 : -1)
  s.update(wait)
}

function play(s: PenaltySeries, goal: boolean) {
  if (goal) deke(s)
  else s.cut(-1)
  s.shoot()
  s.update(2300)
}

describe('penalty shootout', () => {
  it('waits for a side, then takes one automatic shot if time runs out', () => {
    const events: PenaltyEvent[] = []
    const s = new PenaltySeries(0, name => events.push(name))
    s.shoot()
    s.update(9000)
    expect(s.phase).toBe('ready')
    expect(s.remainingMs).toBe(s.clockMs)
    s.cut(1)
    s.update(s.clockMs - 5)
    expect(s.shot).toBeNull()
    s.update(5)
    expect(s.phase).toBe('flight')
    expect(s.puckZ).toBeCloseTo(NET.puckEndZ)
    s.shoot()
    s.cut(-1)
    s.update(400)
    expect(s.results).toEqual([false])
    expect(s.shot?.targetX).toBe(NET.targetX)
    expect(events).toEqual(['cut', 'release', 'save'])
    s.update(1850)
    expect(s.attempt).toBe(2)
    expect(s.aim).toBe(0)
    expect(s.controls).toBeNull()
    expect(s.shot).toBeNull()
    expect(events.at(-1)).toBe('ready')
  })

  it.each([-1, 1] as const)('rewards a convincing fake to side %i and scores only at the goal line', side => {
    const s = new PenaltySeries()
    s.cut(side)
    s.update(150)
    expect(s.committed).toBe(0)
    s.update(600)
    expect(s.committed).toBe(side)
    expect(s.goalieX * side).toBeGreaterThan(2)
    expect(s.open).toBe(false)
    s.cut(side === -1 ? 1 : -1)
    s.update(225)
    expect(s.open).toBe(true)
    s.shoot()
    const shot = s.shot!
    expect(shot.goal).toBe(true)
    expect(shot.targetX).toBe(-side * NET.targetX)
    const contact = flightPoint(shot, shot.contactMs / s.flightMs)
    expect(contact.z).toBeCloseTo(NET.contactZ)
    expect(contact.x).toBeCloseTo(shot.contactX)
    expect(flightPoint(shot, 1).y).toBeCloseTo(NET.targetY)
    s.update(s.flightMs - 5)
    expect(puckPosition(s).z).toBeGreaterThan(0)
    expect(s.results).toEqual([])
    s.update(10)
    expect(s.phase).toBe('result')
    expect(s.goals).toBe(1)
    expect(s.results).toEqual([true])
  })

  it('saves a rushed fake and deflects the puck back out before the line', () => {
    const s = new PenaltySeries()
    s.cut(1)
    s.update(135)
    s.cut(-1)
    s.update(150)
    expect(s.open).toBe(false)
    s.shoot()
    s.update(s.shot!.contactMs + 5)
    expect(s.phase).toBe('result')
    expect(s.shot?.feedback).toMatch(/wait/i)
    const atPad = puckPosition(s)
    expect(atPad.z).toBeGreaterThanOrEqual(NET.contactZ)
    s.update(300)
    expect(puckPosition(s).z).toBeGreaterThan(atPad.z)
    expect(s.goals).toBe(0)
  })

  it('recovers if the shooter hesitates, but can be faked again', () => {
    const s = new PenaltySeries()
    deke(s)
    expect(s.open).toBe(true)
    s.update(1400)
    expect(s.open).toBe(false)
    s.shoot()
    expect(s.shot?.feedback).toMatch(/sooner/)
    s.update(2300)
    deke(s, -1, 1550)
    expect(s.committed).toBe(1)
    s.cut(-1)
    s.update(175)
    expect(s.open).toBe(true)
  })

  it('shades the corner just beaten and waits longer before falling for the same fake', () => {
    const repeat = new PenaltySeries()
    const vary = new PenaltySeries()
    for (const s of [repeat, vary]) {
      play(s, true)
      expect(s.goalieX).toBeGreaterThan(0)
    }
    repeat.cut(-1)
    vary.cut(1)
    repeat.update(510)
    vary.update(510)
    expect(repeat.committed).toBe(0)
    expect(vary.committed).toBe(1)
    repeat.update(200)
    repeat.cut(1)
    expect(repeat.open).toBe(true)
  })

  it.each([0, 2, 3, 5])('plays exactly five shots for a %i goal finish', goals => {
    const s = new PenaltySeries(4)
    for (let i = 0; i < 5; i++) {
      expect(s.phase).toBe('ready')
      expect(s.attempt).toBe(i + 1)
      play(s, i < goals)
    }
    expect(s.phase).toBe('complete')
    expect(s.won).toBe(goals >= 3)
    expect(s.goalieWon).toBe(goals < 3)
    expect(s.goals).toBe(goals)
    expect(s.previousBest).toBe(4)
    s.cut(1)
    s.shoot()
    s.update(8000)
    expect(s.results).toHaveLength(5)
    expect(s.attempt).toBe(5)
  })

  it('tightens the window on later shots and always honors the green cue', () => {
    const s = new PenaltySeries()
    let last = Infinity
    for (let i = 0; i < 5; i++) {
      deke(s, -1, 0)
      const start = s.elapsed
      while (s.open) s.update(5)
      const duration = s.elapsed - start
      expect(duration).toBeGreaterThan(450)
      expect(duration).toBeLessThan(last)
      last = duration
      s.shoot()
      s.update(2300)
      expect(s.results[i]).toBe(false)
    }
    const clean = new PenaltySeries()
    for (let i = 0; i < 5; i++) {
      deke(clean, i % 2 ? 1 : -1, 450)
      expect(clean.open).toBe(true)
      clean.shoot()
      clean.update(2300)
      expect(clean.results[i]).toBe(true)
    }
  })

  it('keeps puck and goalie motion consistent across frame rates', () => {
    const sample = (step: number) => {
      const s = new PenaltySeries()
      const advance = (ms: number) => {
        for (let t = 0; t < ms; t += step) s.update(Math.min(ms - t, step))
      }
      s.cut(1)
      advance(670)
      s.cut(-1)
      advance(865)
      s.shoot()
      advance(135)
      return [s.goalieX, puckPosition(s), s.shot]
    }
    for (const frame of [8, 16, 33, 50]) expect(sample(frame)).toEqual(sample(5))
  })
})

describe('penalty shot with a tracked ball', () => {
  /** Hold center, then move to a side for long enough to count as a first move. */
  function drawOut(s: PenaltySeries, side: Side) {
    s.track(0, .9, 0)
    s.track(0, .9, 150)
    s.track(side, .9, 200)
    s.track(side, .9, 250)
    expect(s.controls).toBe('ball')
  }

  it.each([-1, 1] as const)('releases the puck by itself once a cut from side %i has beaten the goalie', side => {
    const events: PenaltyEvent[] = []
    const s = new PenaltySeries(0, name => events.push(name))
    drawOut(s, side)
    s.update(700)
    expect(s.committed).toBe(side)
    expect(s.shot).toBeNull()
    s.track(-side as Side, .9, 1000)
    expect(s.open).toBe(true)
    // The puck is carried across first, so the shot leaves from the open side.
    s.update(TRACKED_MOVE_MS - 5)
    expect(s.shot).toBeNull()
    s.update(5)
    expect(s.phase).toBe('flight')
    expect(s.shot?.goal).toBe(true)
    expect(s.shot?.originX).toBeCloseTo(-side * NET.carryX)
    expect(s.shot?.targetX).toBe(-side * NET.targetX)
    expect(s.remainingMs).toBeGreaterThan(0)
    expect(events).toEqual(['cut', 'cut', 'release'])
    s.update(400)
    expect(s.results).toEqual([true])
  })

  it('plays an early cut as another fake and leaves the shot to the clock', () => {
    const s = new PenaltySeries()
    drawOut(s, -1)
    s.update(150)
    s.track(1, .9, 400)
    expect(s.open).toBe(false)
    s.update(s.remainingMs - 5)
    expect(s.shot).toBeNull()
    s.update(5)
    expect(s.shot?.goal).toBe(false)
    expect(s.shot?.feedback).toMatch(/wait/i)
  })

  it('scores with the next fake after an early cut', () => {
    const s = new PenaltySeries()
    drawOut(s, -1)
    s.update(150)
    s.track(1, .9, 400)
    s.update(700)
    expect(s.committed).toBe(1)
    expect(s.shot).toBeNull()
    s.track(-1, .9, 1100)
    s.update(TRACKED_MOVE_MS)
    expect(s.shot?.goal).toBe(true)
    expect(s.shot?.targetX).toBe(-NET.targetX)
  })

  it('holds the shot when a winning cut is taken straight back, and says why if time runs out', () => {
    const s = new PenaltySeries()
    drawOut(s, -1)
    s.update(700)
    s.track(1, .9, 1000)
    s.update(40)
    s.track(-1, .9, 1040)
    s.update(400)
    expect(s.shot).toBeNull()
    s.update(s.remainingMs)
    expect(s.shot?.goal).toBe(false)
    expect(s.shot?.feedback).toMatch(/stay on the open side/i)
  })

  it('wins all five shots on cuts alone', () => {
    const s = new PenaltySeries()
    let now = 0
    for (let i = 0; i < 5; i++) {
      const side: Side = i % 2 ? 1 : -1
      s.track(0, .9, now)
      s.track(0, .9, now += 150)
      s.track(side, .9, now += 50)
      s.track(side, .9, now += 50)
      s.update(900)
      s.track(-side as Side, .9, now += 900)
      s.update(TRACKED_MOVE_MS)
      expect(s.shot?.goal).toBe(true)
      s.update(2300)
      now += 2300
    }
    expect(s.phase).toBe('complete')
    expect(s.goals).toBe(5)
  })
})

describe('penalty rink geometry', () => {
  it.each([0, 210])('keeps a cross-crease goal inside the mesh with a %ims release delay', delay => {
    const s = new PenaltySeries()
    s.cut(-1)
    s.update(s.clockMs - 250)
    s.cut(1)
    s.update(delay)
    s.shoot()
    expect(s.shot?.goal).toBe(true)
    s.update(s.flightMs + 5)
    for (let i = 0; i < 100; i++) {
      const point = puckPosition(s)
      expect(Math.abs(point.x)).toBeLessThan(NET.halfWidth)
      expect(point.z).toBeLessThanOrEqual(0)
      expect(point.z).toBeGreaterThan(-NET.depth)
      expect(point.y).toBeGreaterThanOrEqual(PUCK_HEIGHT)
      s.update(10)
    }
  })

  it.each([320 / 640, 390 / 844, 768 / 1024, 16 / 9, 844 / 390])('frames the net and puck at aspect %f', aspect => {
    for (const progress of [0, .5, 1]) {
      const lens = penaltyCamera(aspect, progress)
      const camera = new PerspectiveCamera(lens.fov, aspect, .1, 150)
      camera.position.set(0, lens.height, lens.distance)
      camera.rotation.x = -lens.pitch
      camera.updateMatrixWorld()
      const top = new Vector3(NET.halfWidth, NET.height, 0).project(camera)
      const puckZ = NET.puckStartZ + (NET.puckEndZ - NET.puckStartZ) * progress
      const puck = new Vector3(-NET.carryX, PUCK_HEIGHT, puckZ).project(camera)
      expect(top.x).toBeLessThan(.94)
      expect(top.y).toBeLessThan(.75)
      expect(top.y).toBeGreaterThan(0)
      expect(puck.x).toBeGreaterThan(-.94)
      expect(puck.y).toBeLessThan(0)
      expect(puck.y).toBeGreaterThan(-.65)
    }
  })
})
