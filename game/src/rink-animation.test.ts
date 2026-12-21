import * as THREE from 'three'
import { describe, expect, it, vi } from 'vitest'
import { HockeyGoal } from './hockey-goal'
import { ShotTrail } from './shot-trail'
import { bladePosition, flightPoint, meshImpact, saveKick } from './penalty-motion'
import { NET, PenaltySeries } from './penalty-series'
import { CrowdLights } from './crowd-lights'
import { CutWake } from './cut-wake'

vi.mock('./rink-art', async importOriginal => ({
  ...await importOriginal<typeof import('./rink-art')>(),
  paintTexture: () => new THREE.Texture(),
  shadowTexture: () => new THREE.Texture(),
}))

it('keeps crowd lighting on the game clock in one batch and hides it in reduced effects', () => {
  const crowd = new CrowdLights(-70, 120)
  crowd.update(7, 700, false, 240)
  const flashes = crowd.mesh
  expect(flashes.count).toBeGreaterThan(0)
  const first = flashes.instanceMatrix.array.slice(0, flashes.count * 16)
  expect(first.every(Number.isFinite)).toBe(true)
  crowd.update(7, 700, false, 240)
  expect(flashes.instanceMatrix.array.slice(0, flashes.count * 16)).toEqual(first)
  crowd.update(7, 700, true, 240)
  expect(flashes.visible).toBe(false)
})

describe('penalty contact', () => {
  it.each([-1, 0, 1] as const)('flexes only the struck net panel, side %i', side => {
    const root = new THREE.Group()
    const goal = new HockeyGoal(root)
    const s = new PenaltySeries()
    s.cut(side || 1)
    s.puckX = side ? -side * NET.carryX : NET.carryX
    s.shoot()
    const shot = s.shot!
    shot.goal = true
    s.phase = 'result'
    const hit = meshImpact(shot)
    expect(hit.side).toBe(!!side)
    const panels = root.children.filter((mesh): mesh is THREE.Mesh<THREE.PlaneGeometry> =>
      mesh instanceof THREE.Mesh && mesh.geometry instanceof THREE.PlaneGeometry && mesh.position.y === NET.height / 2)
    expect(panels).toHaveLength(3)
    const before = panels.map(p => p.geometry.attributes.position.clone())
    const changed = () => panels.map((p, i) => !p.geometry.attributes.position.array.every((v, k) => v === before[i].array[k]))
    s.phaseMs = hit.travel * s.flightMs - 1
    goal.update(s, false)
    expect(changed().some(Boolean)).toBe(false)
    s.phaseMs += 80
    goal.update(s, false)
    const touched = before.findIndex(p => Math.sign(p.getX(0) + p.getX(p.count - 1)) === side)
    expect(changed()).toEqual(panels.map((_, i) => i === touched))
    const pos = panels[touched].geometry.attributes.position
    const rest = before[touched]
    let peak = 0
    for (let i = 0; i < pos.count; i++) {
      const movement = side ? side * (pos.getX(i) - rest.getX(i)) : rest.getZ(i) - pos.getZ(i)
      if (Math.abs(pos.getY(i)) >= NET.height / 2 - .001 || pos.getZ(i) === 0) expect(movement).toBeCloseTo(0)
      peak = Math.max(peak, movement)
    }
    expect(peak).toBeGreaterThan(.18)
    goal.update(s, true)
    expect(changed().some(Boolean)).toBe(false)
    goal.update(s, false)
    s.phaseMs = 1200
    goal.update(s, false)
    expect(changed().some(Boolean)).toBe(false)
  })

  it.each([false, true])('anchors the trail to the shot and fades at contact (goal %s)', goal => {
    const trail = new ShotTrail()
    const s = new PenaltySeries()
    s.cut(1)
    s.shoot()
    const shot = s.shot!
    shot.goal = goal
    s.phaseMs = 65
    trail.update(s, false)
    expect(trail.mesh.visible).toBe(true)
    const vertices = trail.mesh.geometry.attributes.position
    const center = (i: number) => new THREE.Vector3().fromBufferAttribute(vertices, i)
      .lerp(new THREE.Vector3().fromBufferAttribute(vertices, i + 1), .5)
    const head = flightPoint(shot, s.phaseMs / s.flightMs)
    expect(center(0).distanceTo(new THREE.Vector3(head.x, head.y, head.z))).toBeLessThan(.0001)
    expect(center(vertices.count - 2).z).toBeCloseTo(shot.originZ)
    trail.update(s, true)
    expect(trail.mesh.visible).toBe(false)
    s.phase = 'result'
    s.phaseMs = 25
    trail.update(s, false)
    expect(center(0).z).toBeCloseTo(goal ? -shot.originZ * 25 / s.flightMs : NET.contactZ)
    s.phaseMs = 300
    trail.update(s, false)
    expect(trail.mesh.visible).toBe(false)
  })

  it.each([-1, 1] as const)('follows a shot to side %d and returns the stick to center', side => {
    const s = new PenaltySeries()
    s.cut(side)
    const start = bladePosition(s)
    s.shoot()
    expect(bladePosition(s)).toEqual(start)
    s.phaseMs = 150
    const swing = bladePosition(s)
    expect(swing.x * side).toBeGreaterThan(0)
    expect(swing.y).toBeGreaterThan(0)
    expect(swing.z).toBeLessThan(start.z)
    s.phaseMs = s.shot!.contactMs
    const contact = bladePosition(s)
    s.phase = 'result'
    s.phaseMs = 0
    expect(bladePosition(s)).toEqual(contact)
    s.phaseMs = 1850
    expect(bladePosition(s)).toEqual(bladePosition(new PenaltySeries()))
  })

  it('absorbs the shot at contact then settles before reset', () => {
    expect(saveKick(0)).toBe(0)
    expect(saveKick(65)).toBeGreaterThan(.75)
    expect(Math.abs(saveKick(390))).toBeLessThan(.06)
    expect(saveKick(900)).toBe(0)
  })
})

it('puts the cut wake behind the puck and clears it on pauses, restarts and reduced effects', () => {
  const root = new THREE.Group()
  const wake = new CutWake(root)
  const line = root.children[0]
  wake.update(1, 2, 0, false)
  expect(line.visible).toBe(false)
  wake.update(2, 2, 16, false)
  expect(line.visible).toBe(true)
  expect(line.position.x).toBeLessThan(2)
  wake.update(1, 3, 16, false)
  expect(line.position.x).toBeGreaterThan(1)
  expect(line.position.z).toBe(3)
  wake.update(6, 3, 200, false)
  expect(line.visible).toBe(false)
  wake.update(5, 3, 16, true)
  expect(line.visible).toBe(false)
  wake.update(5, 3, 16, false)
  expect(line.visible).toBe(false)
  wake.update(0, 3, 0, false)
  expect(line.visible).toBe(false)
})
