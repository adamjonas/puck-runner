import { describe, expect, it, vi } from 'vitest'
import * as THREE from 'three'
import { CoinViewPool, PICKUP_MS } from './coin-view-pool'
import { ParticleEffects } from './particle-effects'
import { activateCoin, createInactiveCoin, resetCoin } from './world-entities'

// Exercise real Three.js instance buffers without a browser canvas.
vi.mock('./rink-art', () => ({ paintTexture: () => null, shadowTexture: () => null }))

function pickupScene() {
  const scene = new THREE.Scene()
  const pool = new CoinViewPool({
    scene, maxCoins: 1, nearZ: 40, farZ: -40, laneX: { left: -9, center: 0, right: 9 },
  })
  const effects = new ParticleEffects(scene)
  const burst = vi.spyOn(effects, 'burst')
  const coin = createInactiveCoin()
  activateCoin(coin, 'left', .75)
  const [body, glint, shadow] = scene.children as THREE.InstancedMesh[]
  const update = (time: number, reduced = false) => {
    pool.update([coin], time, effects, reduced)
    const pose = new THREE.Matrix4()
    body.getMatrixAt(0, pose)
    return pose
  }
  return { pool, burst, coin, body, glint, shadow, update }
}

describe('coin animation', () => {
  it('spins, then lifts once from the point of collection while the world advances', () => {
    const { coin, burst, body, glint, shadow, update } = pickupScene()
    const start = update(0)
    expect([body.count, glint.count, shadow.count]).toEqual([1, 1, 1])
    expect(update(100).elements[0]).not.toEqual(start.elements[0])
    coin.collected = true
    const pickup = update(150)
    expect([body.count, glint.count, shadow.count]).toEqual([1, 0, 0])
    coin.y += .08
    const lifted = update(150 + PICKUP_MS / 2)
    const position = new THREE.Vector3().setFromMatrixPosition(lifted)
    expect(position.x).toBe(-9)
    expect(position.z).toBe(20)
    expect(position.y).toBeGreaterThan(pickup.elements[13])
    update(150 + PICKUP_MS)
    expect(body.count).toBe(0)
    expect(burst).toHaveBeenCalledExactlyOnceWith('coin', -9, 1.2, 20)
  })

  it('clears the previous pickup when the same slot is reused or the run restarts', () => {
    const { coin, burst, body, pool, update } = pickupScene()
    coin.collected = true
    update(1000)
    resetCoin(coin)
    update(1100)
    activateCoin(coin, 'right', .75)
    coin.collected = true
    update(1600)
    expect(body.count).toBe(1)
    expect(burst).toHaveBeenLastCalledWith('coin', 9, 1.2, 20)
    pool.reset()
    expect(body.count).toBe(0)
    update(0)
    expect(burst).toHaveBeenCalledTimes(3)
  })

  it('keeps coins steady and removes them immediately with reduced effects', () => {
    const { coin, burst, body, glint, shadow, update } = pickupScene()
    expect(update(0, true)).toEqual(update(1400, true))
    expect([body.count, glint.count, shadow.count]).toEqual([1, 0, 1])
    coin.collected = true
    update(1500, true)
    expect([body.count, glint.count, shadow.count]).toEqual([0, 0, 0])
    expect(burst).not.toHaveBeenCalled()
  })
})

describe('ice spray and bursts', () => {
  it('emits the same number of shards for the same movement at different frame rates', () => {
    function trace(steps: number) {
      const scene = new THREE.Scene()
      const effects = new ParticleEffects(scene)
      for (let i = 1; i <= steps; i++) {
        effects.spray(9 * i / steps, 0, 9 / steps, 3 / steps)
        effects.update(100 / steps, 3 / steps)
      }
      return (scene.children[0] as THREE.InstancedMesh).count
    }
    expect(trace(3)).toBeGreaterThan(0)
    expect(trace(3)).toBe(trace(12))
  })

  it('bounds overlapping impacts, expires old fragments and clears the batch on replay', () => {
    const scene = new THREE.Scene()
    const effects = new ParticleEffects(scene)
    const batch = scene.children[0] as THREE.InstancedMesh
    for (let i = 0; i < 100; i++) effects.burst('hit', 0, 1, 0)
    effects.update(16, 0)
    expect(scene.children).toHaveLength(1)
    expect(batch.count).toBe(batch.instanceMatrix.count)
    effects.update(600, 0)
    expect(batch.count).toBe(0)
    effects.burst('deke', 0, 1, 0)
    effects.update(16, 0)
    expect(batch.count).toBeGreaterThan(0)
    effects.reset()
    effects.update(16, 0)
    expect(batch.count).toBe(0)
  })
})
