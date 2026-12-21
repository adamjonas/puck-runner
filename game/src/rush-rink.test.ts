import * as THREE from 'three'
import { expect, it } from 'vitest'
import { rushCamera, rushX, zoneCenter, defenderPosition } from './rush-motion'
import { DefenderRush, ZONES } from './defender-rush'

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
      const middle = defenderPosition({ lane, from }, .5, 1000)
      const end = defenderPosition({ lane, from }, 1, 2000)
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

it.each(ZONES)('carves away from %s without jumping, even when the fake comes just before contact', lane => {
  for (const remaining of [1200, 1]) {
    const run = new DefenderRush(false)
    run.move(lane)
    while (run.kind !== 'protect') run.update(run.duration)
    run.update(run.duration - remaining)
    const pose = () => defenderPosition(run.threats[0], run.phase === 'result' ? 1 : run.phaseMs / run.duration, run.time)
    const incoming = pose()
    run.handle()
    run.handle()
    const destination = run.threats[0].lane
    expect(destination).not.toBe(lane)
    expect(pose()).toEqual(incoming)
    run.update(200)
    const midway = pose()
    const target = zoneCenter(destination)
    expect(Math.abs(midway.x - target)).toBeLessThan(Math.abs(incoming.x - target))
    expect(midway.z).toBeGreaterThanOrEqual(incoming.z)
    run.update(550)
    expect(pose().x).toBeCloseTo(target)
    if (run.phase === 'attack') run.update(run.duration - run.phaseMs)
    expect(pose().x).toBeCloseTo(target)
    expect(run.score).toBe(1)
  }
})

it('keeps the skater and stick continuous if the player abandons a fake mid-turn', () => {
  const run = new DefenderRush(false)
  while (run.kind !== 'protect') run.update(run.duration)
  run.update(1500)
  run.handle()
  run.handle()
  run.update(260)
  const pose = () => defenderPosition(run.threats[0], run.phaseMs / run.duration, run.time)
  const midway = pose()
  expect(midway.pullback).toBeGreaterThan(.8)
  run.move('right')
  expect(pose()).toEqual(midway)
  run.update(600)
  expect(pose().x).toBeCloseTo(zoneCenter('center'))
  expect(pose().pullback).toBeCloseTo(0)
  run.update(run.duration - run.phaseMs)
  expect(run.score).toBe(0)
})
