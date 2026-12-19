import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { stickhandleCamera, zoneLight, puckX } from './stickhandle-rink'
import { StickhandleRun, ZONE_HIGHLIGHT_MS } from './stickhandle-run'

describe('Stickhandle rink', () => {
  it.each([9/19, 3/4, 1, 4/3, 16/9, 21/9])('keeps both edges of the puck visible at aspect %f', aspect => {
    const camera = new THREE.PerspectiveCamera(52, aspect, .15, 320)
    stickhandleCamera(camera)
    camera.updateMatrixWorld()
    for (const x of [puckX(0) - .65, puckX(1) + .65]) {
      const projected = new THREE.Vector3(x, .17, 0).project(camera)
      expect(Math.abs(projected.x)).toBeLessThan(.93)
      expect(Math.abs(projected.x)).toBeGreaterThan(.5)
      expect(projected.y).toBeLessThan(-.15)
      expect(projected.y).toBeGreaterThan(-.53)
      expect(projected.z).toBeLessThan(1)
    }
  })

  it('preserves continuous player coordinates and clamps overshoot at the boards', () => {
    expect(puckX(.5)).toBe(0)
    expect(puckX(.6)).toBeCloseTo(-puckX(.4))
    expect(puckX(.27)).toBeGreaterThan(puckX(.26))
    expect(puckX(-.2)).toBe(puckX(0))
    expect(puckX(1.4)).toBe(puckX(1))
  })

  it('lights only the scored side for 200 ms with a static reduced-effects option', () => {
    const run = new StickhandleRun()
    run.update(3000)
    run.track('left', 3000)
    expect(zoneLight(run, -1, false)).toBe(0)
    run.track('right', 3100)
    expect(zoneLight(run, -1, false)).toBe(0)
    const full = zoneLight(run, 1, false)
    const reduced = zoneLight(run, 1, true)
    expect(full).toBeGreaterThan(0)
    expect(reduced).toBeGreaterThan(0)
    run.update(ZONE_HIGHLIGHT_MS - 1)
    expect(zoneLight(run, 1, false)).toBeGreaterThan(0)
    expect(zoneLight(run, 1, false)).toBeLessThan(full)
    expect(zoneLight(run, 1, true)).toBe(reduced)
    run.update(1)
    expect(zoneLight(run, 1, true)).toBe(0)
    expect(zoneLight(run, 1, false)).toBe(0)
  })
})
