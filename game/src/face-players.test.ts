import * as THREE from 'three'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DefenderRush, RUSH_WAVES } from './defender-rush'
import { faceTextures } from './face-library'
import { PenaltyRink } from './penalty-rink'
import { PENALTY_SHOTS, PenaltySeries } from './penalty-series'
import { RushRink } from './rush-rink'

// Six photos in the folder.
vi.mock('./face-library', async () => {
  const { Texture } = await import('three')
  return { faceTextures: Array.from({ length: 6 }, () => new Texture()), goalieHead: null }
})
vi.mock('./rink-art', async importOriginal => ({
  ...await importOriginal<typeof import('./rink-art')>(),
  paintTexture: () => new THREE.Texture(),
  shadowTexture: () => new THREE.Texture(),
}))

const camera = new THREE.PerspectiveCamera(52, 16 / 9, .15, 320)

/** The face plates in a scene that are showing a photo, and are on a player who is on the ice. */
function faces(scene: THREE.Scene): THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>[] {
  scene.updateMatrixWorld(true)
  const found: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>[] = []
  scene.traverseVisible(part => {
    const mesh = part as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>
    if (mesh.material?.map && faceTextures.includes(mesh.material.map)) found.push(mesh)
  })
  return found
}
const photos = (scene: THREE.Scene) => faces(scene).map(face => face.material.map!)

afterEach(() => vi.restoreAllMocks())

describe('the goalie in Penalty Shot', () => {
  function shoot(series: PenaltySeries) {
    const shots = series.results.length
    series.cut(1)
    series.shoot()
    for (let i = 0; i < 400 && (series.results.length === shots || series.phase === 'result'); i++) series.update(16)
  }

  it('wears one photo for the whole series of five shots', () => {
    const scene = new THREE.Scene()
    const rink = new PenaltyRink(scene)
    const series = new PenaltySeries()
    rink.update(series, camera, false)
    const [goalie] = photos(scene)
    expect(photos(scene)).toHaveLength(1)
    for (let shot = 0; shot < PENALTY_SHOTS && series.phase !== 'complete'; shot++) {
      shoot(series)
      rink.update(series, camera, false)
      expect(photos(scene)).toEqual([goalie])
    }
    expect(series.results.length).toBeGreaterThan(2)
  })

  it('has a new goalie for each series and gives everyone a turn', () => {
    const scene = new THREE.Scene()
    const rink = new PenaltyRink(scene)
    const seen: THREE.Texture[] = []
    for (let i = 0; i < faceTextures.length * 3; i++) {
      rink.update(new PenaltySeries(), camera, false)
      const [goalie] = photos(scene)
      expect(goalie).not.toBe(seen[seen.length - 1])
      seen.push(goalie)
    }
    for (let round = 0; round < 3; round++) {
      expect(new Set(seen.slice(round * 6, round * 6 + 6)).size).toBe(6)
    }
  })

  it('picks the goalie at random', () => {
    const first = (random: number) => {
      vi.spyOn(Math, 'random').mockReturnValue(random)
      const scene = new THREE.Scene()
      new PenaltyRink(scene).update(new PenaltySeries(), camera, false)
      return photos(scene)[0]
    }
    expect(new Set([0, .2, .4, .6, .8, .99].map(first)).size).toBeGreaterThan(2)
  })
})

describe('the defenders in Defender Rush', () => {
  /** Plays every wave, standing still, and reports who came out in each. */
  function play() {
    const scene = new THREE.Scene()
    const rink = new RushRink(scene)
    const run = new DefenderRush(false)
    const waves: { defenders: number; photos: THREE.Texture[]; mirrored: boolean[] }[] = []
    run.update(3000)
    while (run.phase !== 'complete') {
      expect(run.phase).toBe('attack')
      rink.update(run, .5, camera, false)
      run.update(run.duration / 2)
      rink.update(run, .5, camera, false)
      const shown = faces(scene)
      waves.push({
        defenders: run.threats.length,
        photos: shown.map(face => face.material.map!),
        mirrored: shown.map(face => face.matrixWorld.determinant() < 0),
      })
      run.update(run.duration - run.phaseMs)
      // The same defenders are still there while the result shows.
      expect(run.phase).toBe('result')
      rink.update(run, .5, camera, false)
      expect(faces(scene).map(face => face.material.map)).toEqual(waves[waves.length - 1].photos)
      // Even the shortest breaks must leave time for the skaters to exit.
      run.update(run.duration - 50)
      rink.update(run, .5, camera, false)
      expect(faces(scene), 'end of wave ' + run.wave).toHaveLength(0)
      run.update(50)
    }
    return waves
  }

  it('gives every defender a photo, and two in one wave different ones', () => {
    const waves = play()
    expect(waves).toHaveLength(RUSH_WAVES)
    expect(waves.some(wave => wave.defenders === 2)).toBe(true)
    for (const wave of waves) {
      expect(wave.photos).toHaveLength(wave.defenders)
      expect(new Set(wave.photos).size).toBe(wave.defenders)
    }
  })

  it('sends out new faces each wave', () => {
    const waves = play()
    for (let i = 1; i < waves.length; i++) {
      for (const photo of waves[i].photos) expect(waves[i - 1].photos).not.toContain(photo)
    }
    expect(new Set(waves.flatMap(wave => wave.photos)).size).toBe(faceTextures.length)
  })

  it('never shows a face back to front, whichever hand the defender shoots with', () => {
    for (const wave of play()) expect(wave.mirrored).toEqual(wave.defenders === 2 ? [false, false] : [false])
  })

  it('keeps a wave’s faces from one frame to the next', () => {
    const scene = new THREE.Scene()
    const rink = new RushRink(scene)
    const run = new DefenderRush(false)
    run.update(3000)
    rink.update(run, .5, camera, false)
    const first = photos(scene)
    for (let i = 0; i < 20; i++) {
      run.update(16)
      rink.update(run, .5, camera, false)
      expect(photos(scene)).toEqual(first)
    }
  })
})
