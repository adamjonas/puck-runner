import * as THREE from 'three'
import { describe, expect, it, vi } from 'vitest'
import { DefenderRush } from './defender-rush'
import { faceTextures, goalieHead } from './face-library'
import { loadDuelHelmets } from './penalty-goalie'
import { PenaltyRink } from './penalty-rink'
import { PenaltySeries } from './penalty-series'
import { RushRink } from './rush-rink'

// Six faces in the folder, and a picture of a head in a goalie mask called goalie.
vi.mock('./face-library', async () => {
  const { Texture } = await import('three')
  return { faceTextures: Array.from({ length: 6 }, () => new Texture()), goalieHead: new Texture() }
})
vi.mock('./rink-art', async importOriginal => ({
  ...await importOriginal<typeof import('./rink-art')>(),
  paintTexture: () => new THREE.Texture(),
  shadowTexture: () => new THREE.Texture(),
}))

const camera = new THREE.PerspectiveCamera(52, 16 / 9, .15, 320)
type Plate = THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>

function plates(scene: THREE.Scene): Plate[] {
  scene.updateMatrixWorld(true)
  const found: Plate[] = []
  scene.traverseVisible(part => {
    const mesh = part as Plate
    if (mesh.geometry?.type === 'SphereGeometry' && mesh.material?.map) found.push(mesh)
  })
  return found
}

describe('a goalie with a head of their own', () => {
  it('swaps in the actual opponent for each duel shot and restores the usual goalie in solo play', () => {
    const load = vi.spyOn(THREE.TextureLoader.prototype, 'load').mockImplementation(url => {
      const texture = new THREE.Texture<HTMLImageElement>()
      texture.name = url
      return texture
    })
    try {
      // The renderer starts both requests on the menu, before either goalie enters.
      const helmets = loadDuelHelmets()
      expect(load).toHaveBeenCalledTimes(2)
      const scene = new THREE.Scene()
      const rink = new PenaltyRink(scene)
      const s = new PenaltySeries(0, undefined, 'duel')
      const show = () => {
        rink.update(s, camera, false)
        return plates(scene).map(plate => plate.material.map?.name)
      }
      for (let i = 0; i < 10; i++) {
        const keeper = i % 2 ? helmets.Colby : helmets.Cora
        const opponent = i % 2 ? '/players/colby.webp' : '/players/cora.png'
        expect(show()).toEqual([opponent])
        expect(plates(scene)[0].material.map).toBe(keeper)
        s.cut(-1)
        s.shoot()
        s.update(400)
        expect(show()).toEqual([opponent])
        s.update(1900)
      }
      expect(load).toHaveBeenCalledTimes(2)
      rink.update(new PenaltySeries(), camera, false)
      expect(plates(scene).map(plate => plate.material.map)).toEqual([goalieHead])
    } finally {
      load.mockRestore()
    }
  })

  it('wears that head in every series, never a face from the pile', () => {
    const scene = new THREE.Scene()
    const rink = new PenaltyRink(scene)
    for (let series = 0; series < 12; series++) {
      rink.update(new PenaltySeries(), camera, false)
      expect(plates(scene).map(plate => plate.material.map)).toEqual([goalieHead])
    }
  })

  it('shows the whole head, mask and all: taller than it is wide, and cut out along its outline', () => {
    const scene = new THREE.Scene()
    new PenaltyRink(scene).update(new PenaltySeries(), camera, false)
    const [head] = plates(scene)
    // Measured on the head itself, which tilts and turns with the goalie.
    const size = { x: Math.abs(head.scale.x), y: head.scale.y }
    expect(size.y / size.x).toBeGreaterThan(1.3)
    // Clear parts of the picture are not drawn, and nothing behind is blended through the rest.
    expect(head.material.alphaTest).toBeGreaterThan(0)
    expect(head.material.transparent).toBe(false)
    // The picture is a square with the head in the middle strip.
    const { uv } = head.geometry.attributes
    const us = Array.from({ length: uv.count }, (_, i) => uv.getX(i))
    const vs = Array.from({ length: uv.count }, (_, i) => uv.getY(i))
    expect(Math.min(...vs)).toBeCloseTo(0)
    expect(Math.max(...vs)).toBeCloseTo(1)
    expect(Math.max(...us) - Math.min(...us)).toBeCloseTo(size.x / size.y, 2)
  })

  it('glances after a goal without turning the picture edge on', () => {
    const scene = new THREE.Scene()
    const rink = new PenaltyRink(scene)
    let widest = 0, goals = 0
    for (const side of [-1, 1] as const) {
      const series = new PenaltySeries()
      const play = (ms: number) => {
        for (let t = 0; t < ms; t += 16) {
          series.update(16)
          rink.update(series, camera, false)
          const facing = plates(scene)[0].getWorldDirection(new THREE.Vector3())
          widest = Math.max(widest, Math.abs(Math.atan2(facing.x, facing.z)))
        }
      }
      rink.update(series, camera, false)
      // Draw the goalie one way, cut back and shoot into the open side.
      series.cut(side)
      play(800)
      series.cut(-side as 1 | -1)
      play(120)
      series.shoot()
      play(1500)
      goals += series.goals
    }
    expect(goals).toBe(2)
    expect(widest).toBeGreaterThan(.2)
    expect(widest).toBeLessThan(.6)
  })

  it('leaves the defenders with the faces from the pile', () => {
    const scene = new THREE.Scene()
    const rink = new RushRink(scene)
    const run = new DefenderRush(false)
    run.update(3000)
    while (run.phase !== 'complete') {
      rink.update(run, .5, camera, false)
      for (const plate of plates(scene)) {
        expect(faceTextures).toContain(plate.material.map)
        expect(plate.material.map).not.toBe(goalieHead)
      }
      run.update(run.duration - run.phaseMs)
    }
  })
})
