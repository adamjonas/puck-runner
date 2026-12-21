import * as THREE from 'three'
import { describe, expect, it, vi } from 'vitest'
import { faceTextures } from './face-library'
import { GameState } from './game-state'
import type { Obstacle } from './game-state'
import { ObstacleViewPool } from './obstacle-view-pool'
import { checkCollisions, createObstaclePool, spawnObstacle, updateObstacles } from './obstacles'
import { activateObstacle, resetObstacle } from './world-entities'

// Six photos in the faces folder.
vi.mock('./face-library', async () => {
  const { Texture } = await import('three')
  return { faceTextures: Array.from({ length: 6 }, () => new Texture()), goalieHead: null }
})
vi.mock('./rink-art', async importOriginal => ({
  ...await importOriginal<typeof import('./rink-art')>(),
  paintTexture: () => new THREE.Texture(),
  shadowTexture: () => new THREE.Texture(),
}))

function playing(): GameState {
  const state = new GameState()
  state.obstacles = createObstaclePool()
  state.screen = 'playing'
  state.elapsed = 0
  state.speed = 1
  return state
}

describe('defenders in a run', () => {
  it('come out among the other obstacles from the first shift, about one time in three', () => {
    const state = playing()
    const spawned: Obstacle[] = []
    for (let i = 0; i < 900; i++) {
      for (const obstacle of state.obstacles) resetObstacle(obstacle)
      spawnObstacle(state, 100_000 + i * 10_000)
      spawned.push({ ...state.obstacles.find(obstacle => obstacle.active)! })
    }
    const defenders = spawned.filter(obstacle => obstacle.type === 'defender')
    expect(defenders.length / spawned.length).toBeGreaterThan(.25)
    expect(defenders.length / spawned.length).toBeLessThan(.42)
    for (const type of ['boards', 'zamboni', 'crack', 'snow']) {
      expect(spawned.some(obstacle => obstacle.type === type)).toBe(true)
    }
    // One defender holds one lane and stays in it, so there is always a way round.
    for (const defender of defenders) {
      expect(defender.width).toBe(1)
      expect(defender.secondLane).toBeUndefined()
      expect(defender.moving).toBe(false)
    }
    expect(new Set(defenders.map(defender => defender.lane))).toEqual(new Set(['left', 'center', 'right']))
  })

  it('cost a life to skate into, and nothing to go round', () => {
    const into = playing()
    into.lane = 'center'
    activateObstacle(into.obstacles[0], { lane: 'center', y: .75, type: 'defender' })
    expect(checkCollisions(into)).toBe('hit')
    expect(into.lives).toBe(2)

    const round = playing()
    round.lane = 'left'
    activateObstacle(round.obstacles[0], { lane: 'center', y: .7, type: 'defender' })
    let result = checkCollisions(round)
    for (let i = 0; i < 400 && result !== 'passed'; i++) {
      updateObstacles(round, 16)
      result = checkCollisions(round)
    }
    expect(result).toBe('passed')
    expect(round.lives).toBe(3)
  })
})

describe('how a defender looks in a run', () => {
  const laneX = { left: -9, center: 0, right: 9 }
  type Plate = THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>

  function rink() {
    const scene = new THREE.Scene()
    const pool = new ObstacleViewPool({ scene, rinkWidth: 30, farZ: -60, nearZ: 60, laneX, maxObstacles: 20 })
    const obstacles = createObstaclePool()
    /** Face plates of the skaters on the ice, with where each skater stands. */
    const skaters = () => {
      scene.updateMatrixWorld(true)
      const found: { face: THREE.Texture; mirrored: boolean; at: THREE.Vector3 }[] = []
      scene.traverseVisible(part => {
        const plate = part as Plate
        if (plate.geometry?.type !== 'SphereGeometry' || !plate.material?.map) return
        let slot: THREE.Object3D = plate
        while (slot.parent !== scene) slot = slot.parent!
        found.push({ face: plate.material.map, mirrored: plate.matrixWorld.determinant() < 0, at: slot.position.clone() })
      })
      return found
    }
    return { scene, pool, obstacles, skaters }
  }

  it('is a Defender Rush skater in its lane, wearing one of the photos', () => {
    const { pool, obstacles, skaters } = rink()
    activateObstacle(obstacles[0], { lane: 'left', y: .25, type: 'defender' })
    pool.update(obstacles, 0, false)
    const [skater] = skaters()
    expect(skaters()).toHaveLength(1)
    expect(faceTextures).toContain(skater.face)
    expect(skater.mirrored).toBe(false)
    expect(skater.at.x).toBe(-9)
    expect(skater.at.z).toBeCloseTo(-60 + .25 * 120)
  })

  it('keeps its face all the way down the rink, and skates as it comes', () => {
    const { scene, pool, obstacles, skaters } = rink()
    activateObstacle(obstacles[0], { lane: 'center', y: 0, type: 'defender' })
    pool.update(obstacles, 0, false)
    const face = skaters()[0].face
    const poses = new Set<string>()
    for (let step = 1; step <= 60; step++) {
      obstacles[0].y = step * .0125
      pool.update(obstacles, step * 16, false)
      expect(skaters().map(skater => skater.face)).toEqual([face])
      scene.updateMatrixWorld(true)
      let pose = ''
      scene.traverseVisible(part => { if ((part as THREE.Mesh).isMesh) pose += part.position.toArray().map(n => n.toFixed(2)).join() })
      poses.add(pose)
    }
    expect(poses.size).toBeGreaterThan(20)
  })

  it('sends out a new face each time a defender comes out', () => {
    const { pool, obstacles, skaters } = rink()
    const seen: THREE.Texture[] = []
    for (let shift = 0; shift < 12; shift++) {
      activateObstacle(obstacles[0], { lane: 'center', y: 0, type: 'defender' })
      pool.update(obstacles, shift * 1000, false)
      obstacles[0].y = .5
      pool.update(obstacles, shift * 1000 + 500, false)
      const [skater] = skaters()
      expect(skater.face).not.toBe(seen[seen.length - 1])
      seen.push(skater.face)
      // Either the obstacle leaves the rink for a frame, or its place is taken at once.
      if (shift % 2) {
        resetObstacle(obstacles[0])
        pool.update(obstacles, shift * 1000 + 900, false)
        expect(skaters()).toHaveLength(0)
      }
    }
    expect(new Set(seen.slice(0, 6)).size).toBe(6)
  })

  it('gives two defenders on the ice different faces', () => {
    const { pool, obstacles, skaters } = rink()
    activateObstacle(obstacles[0], { lane: 'left', y: .5, type: 'defender' })
    activateObstacle(obstacles[1], { lane: 'right', y: .2, type: 'defender' })
    pool.update(obstacles, 0, false)
    const two = skaters()
    expect(two).toHaveLength(2)
    expect(two[0].face).not.toBe(two[1].face)
    expect(two.every(skater => !skater.mirrored)).toBe(true)
  })

  it('makes way when the same slot is next used for boards', () => {
    const { pool, obstacles, skaters } = rink()
    activateObstacle(obstacles[0], { lane: 'left', y: .5, type: 'defender' })
    pool.update(obstacles, 0, false)
    expect(skaters()).toHaveLength(1)
    activateObstacle(obstacles[0], { lane: 'left', y: 0, type: 'boards' })
    pool.update(obstacles, 16, false)
    expect(skaters()).toHaveLength(0)
  })

  it('is gone from the ice after a new run starts', () => {
    const { pool, obstacles, skaters } = rink()
    activateObstacle(obstacles[0], { lane: 'left', y: .5, type: 'defender' })
    pool.update(obstacles, 0, false)
    pool.reset()
    expect(skaters()).toHaveLength(0)
  })
})
