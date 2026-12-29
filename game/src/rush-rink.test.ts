import * as THREE from 'three'
import { expect, it } from 'vitest'
import { rushCamera, rushX, zoneCenter, defenderPosition } from './rush-motion'
import { DefenderRush, RUSH_WAVES, ZONES } from './defender-rush'

it.each([9/19, 3/4, 1, 4/3, 16/9, 21/9])('keeps the entire puck and attacking skaters in frame at aspect %f', aspect => {
  const camera = new THREE.PerspectiveCamera(50, aspect, .15, 320)
  rushCamera(camera)
  camera.updateMatrixWorld()
  for (const sign of [-1, 1]) {
    const puck = new THREE.Vector3(sign * (rushX(1) + .69), .17, 0).project(camera)
    expect(Math.abs(puck.x)).toBeLessThan(.94)
    expect(puck.y).toBeLessThan(-.18)
    expect(puck.y).toBeGreaterThan(-.51)
    const shoulder = new THREE.Vector3(sign * 11, 5.55, -27).project(camera)
    expect(Math.abs(shoulder.x)).toBeLessThan(.98)
    expect(shoulder.y).toBeLessThan(.58)
  }
})

it('converges on the signaled zone at the impact deadline from either side', () => {
  for (const lane of ZONES) {
    for (const from of [-1.72, 1.72]) {
      const start = defenderPosition({ lane, from }, 0, 0)
      const middle = defenderPosition({ lane, from }, .5, 0)
      const end = defenderPosition({ lane, from }, 1, 0)
      expect(Math.sign(start.x)).toBe(Math.sign(from))
      expect(end.x).toBeCloseTo(zoneCenter(lane))
      expect(middle.z).toBeGreaterThan(start.z)
      expect(middle.z).toBeLessThan(end.z)
      expect(end.z).toBeCloseTo(-2.9)
    }
  }
  expect(zoneCenter('center')).toBeCloseTo(0)
  expect(rushX(0)).toBeCloseTo(-rushX(1))
})

it('turns smoothly toward the unused zone even on a last-moment return', () => {
  const run = new DefenderRush(false)
  run.move('left')
  for (let i = 0; i < 3; i++) run.update(run.duration)
  run.move('right')
  run.update(run.duration - 1)
  const threat = run.threats[0]
  const pose = () => defenderPosition(threat, run.phase === 'result' ? 1 : run.phaseMs / run.duration, run.time)
  const start = pose()
  run.move('left')
  expect(threat.lane).toBe('center')
  expect(pose()).toMatchObject({ x: start.x, z: start.z, yaw: start.yaw })
  run.update(250)
  expect(pose().x).toBeGreaterThan(start.x)
  expect(pose().x).toBeLessThan(0)
  run.update(300)
  expect(pose().x).toBeCloseTo(0)
  expect(run.results.at(-1)).toBe(true)
})

it('skates each defender toward its original zone without a completed deke', () => {
  const run = new DefenderRush(false)
  run.update(run.duration)
  for (let wave = 1; wave <= RUSH_WAVES; wave++) {
    for (const threat of run.threats) {
      expect(Object.keys(threat).sort()).toEqual(['from', 'lane'])
      const xs = [0, .25, .5, .75, 1].map(progress => defenderPosition(threat, progress, run.time).x)
      const gaps = xs.map(x => Math.abs(x - zoneCenter(threat.lane)))
      // Closer to its zone at every step, and on it at contact.
      for (let i = 1; i < gaps.length; i++) expect(gaps[i]).toBeLessThanOrEqual(gaps[i - 1])
      expect(gaps.at(-1)).toBeCloseTo(0)
    }
    run.move(ZONES.find(lane => !run.blocked(lane))!)
    run.update(run.duration)
    run.update(run.duration)
  }
  expect(run.phase).toBe('complete')
})
