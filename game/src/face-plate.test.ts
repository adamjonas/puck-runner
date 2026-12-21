import * as THREE from 'three'
import { describe, expect, it, vi } from 'vitest'
import { faceOutline, FacePlate, type FaceShape } from './face-plate'
import { ObstacleViewPool } from './obstacle-view-pool'
import { createObstaclePool } from './obstacles'
import { PenaltyGoalie } from './penalty-goalie'
import { RushDefender } from './rush-defender'
import { activateObstacle } from './world-entities'

vi.mock('./rink-art', async importOriginal => ({
  ...await importOriginal<typeof import('./rink-art')>(),
  paintTexture: () => new THREE.Texture(),
  shadowTexture: () => new THREE.Texture(),
}))

const shape: FaceShape = { width: .9, height: 1.2, bulge: .3, y: -.2, z: .4 }

function plate() {
  const head = new THREE.Group()
  const face = new FacePlate(head, shape)
  head.updateMatrixWorld(true)
  const { position, uv } = face.mesh.geometry.attributes
  const points = Array.from({ length: position.count }, (_, i) => ({
    at: new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(face.mesh.matrixWorld),
    u: uv.getX(i), v: uv.getY(i),
  }))
  return { head, face, points }
}

describe('FacePlate', () => {
  it('fills the opening and stands out from it by the bulge', () => {
    const { points } = plate()
    const xs = points.map(p => p.at.x), ys = points.map(p => p.at.y), zs = points.map(p => p.at.z)
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(shape.width, 2)
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(shape.height, 2)
    expect((Math.max(...ys) + Math.min(...ys)) / 2).toBeCloseTo(shape.y, 2)
    expect(Math.min(...zs)).toBeCloseTo(shape.z, 3)
    expect(Math.max(...zs)).toBeCloseTo(shape.z + shape.bulge, 3)
  })

  it('lays the photo on flat, the right way up and the right way round', () => {
    const { points } = plate()
    for (const { at, u, v } of points) {
      // The whole height of a square photo, and the middle strip of its width.
      expect(v).toBeCloseTo(.5 + (at.y - shape.y) / shape.height, 4)
      expect(u).toBeCloseTo(.5 + at.x / shape.height, 4)
      expect(u).toBeGreaterThanOrEqual(0)
      expect(u).toBeLessThanOrEqual(1)
    }
    const nose = points.reduce((a, b) => b.at.z > a.at.z ? b : a)
    expect(nose.u).toBeCloseTo(.5)
    expect(nose.v).toBeCloseTo(.5)
  })

  it('uses the middle strip of the height for an opening wider than it is tall', () => {
    const face = new FacePlate(new THREE.Group(), { ...shape, width: 1.2, height: .9 })
    const { uv } = face.mesh.geometry.attributes
    const us = Array.from({ length: uv.count }, (_, i) => uv.getX(i))
    const vs = Array.from({ length: uv.count }, (_, i) => uv.getY(i))
    expect(Math.min(...us)).toBeCloseTo(0)
    expect(Math.max(...us)).toBeCloseTo(1)
    expect(Math.min(...vs)).toBeCloseTo(.125)
    expect(Math.max(...vs)).toBeCloseTo(.875)
  })

  it('is hidden until it has a face and is not shaded by the rink lights', () => {
    const { face } = plate()
    expect(face.mesh.visible).toBe(false)
    expect(face.face).toBeNull()
    const photo = new THREE.Texture()
    face.show(photo)
    expect(face.mesh.visible).toBe(true)
    expect(face.face).toBe(photo)
    expect((face.mesh.material as THREE.MeshBasicMaterial).map).toBe(photo)
    expect(face.mesh.material).toBeInstanceOf(THREE.MeshBasicMaterial)
    face.show(null)
    expect(face.mesh.visible).toBe(false)
  })

  it('stays the right way round on a mirrored body', () => {
    const { head, face } = plate()
    const body = new THREE.Group().add(head)
    for (const mirrored of [true, false, true, true]) {
      body.scale.x = mirrored ? -1 : 1
      face.faceForward(mirrored)
      body.updateMatrixWorld(true)
      expect(face.mesh.matrixWorld.determinant()).toBeGreaterThan(0)
      expect(Math.abs(face.mesh.scale.x)).toBeCloseTo(shape.width / 2 / Math.sin(1.15))
    }
  })

  it('outlines the opening with a closed loop', () => {
    const loop = faceOutline(shape)
    expect(loop[0][0]).toBeCloseTo(loop[loop.length - 1][0])
    expect(loop[0][1]).toBeCloseTo(loop[loop.length - 1][1])
    for (const [x, y, z] of loop) {
      expect((x / (shape.width / 2)) ** 2 + ((y - shape.y) / (shape.height / 2)) ** 2).toBeCloseTo(1)
      expect(z).toBe(shape.z)
    }
  })
})

describe('with no photos in game/faces', () => {
  /** Face plates are the only domes on a player. */
  const plates = (rink: THREE.Object3D) => {
    const found: THREE.Object3D[] = []
    rink.traverse(part => {
      if ((part as THREE.Mesh).geometry?.type === 'SphereGeometry') found.push(part)
    })
    return found
  }

  it('leaves the goalie in the caged mask', () => {
    const rink = new THREE.Group()
    const goalie = new PenaltyGoalie(rink)
    goalie.wear(new THREE.Texture())
    expect(goalie.wearing).toBeNull()
    expect(plates(rink)).toHaveLength(0)
  })

  it('sends the run’s defenders out behind their visors too', () => {
    const scene = new THREE.Scene()
    const pool = new ObstacleViewPool({
      scene, rinkWidth: 30, farZ: -60, nearZ: 60, laneX: { left: -9, center: 0, right: 9 }, maxObstacles: 20,
    })
    const obstacles = createObstaclePool()
    activateObstacle(obstacles[0], { lane: 'center', y: .4, type: 'defender' })
    pool.update(obstacles, 0, false)
    expect(plates(scene)).toHaveLength(0)
    // The skater is there all the same.
    let parts = 0
    scene.traverseVisible(part => { if ((part as THREE.Mesh).isMesh) parts++ })
    expect(parts).toBeGreaterThan(10)
  })

  it('leaves the defenders behind their visors', () => {
    const rink = new THREE.Group()
    const defender = new RushDefender(rink)
    defender.wear(new THREE.Texture())
    defender.pose(0, .5, 0, false)
    expect(defender.wearing).toBeNull()
    expect(plates(rink)).toHaveLength(0)
  })
})
