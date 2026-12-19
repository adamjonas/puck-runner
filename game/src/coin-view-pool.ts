import * as THREE from 'three'
import type { Coin } from './game-state'
import type { ParticleEffects } from './particle-effects'
import { circle, gradient, paintTexture, shadowTexture } from './rink-art'

interface CoinViewPoolOptions {
  scene: THREE.Object3D
  laneX: Record<string, number>
  farZ: number
  nearZ: number
  maxCoins: number
}

export const PICKUP_MS = 230

function coinFace(): THREE.CanvasTexture {
  return paintTexture(256, 256, ctx => {
    ctx.fillStyle = '#ad4b00'
    ctx.fillRect(0, 0, 256, 256)
    ctx.fillStyle = gradient(ctx, 80, 238, '#fffcea', '#ffef72', '#ffb709', '#fff282', '#ec6e03')
    circle(ctx, 128, 126, 122)
    ctx.fill()
    ctx.fillStyle = gradient(ctx, 64, 228, '#ba4901', '#f88800', '#ffc115', '#fff674')
    circle(ctx, 128, 128, 101)
    ctx.fill()
    ctx.lineWidth = 5
    ctx.strokeStyle = '#dc6706'
    ctx.stroke()
    ctx.beginPath()
    for (let i = 0; i < 10; i++) {
      const r = i % 2 ? 43 : 87
      const angle = i * Math.PI / 5
      ctx.lineTo(128 + r * Math.sin(angle), 128 - r * Math.cos(angle))
    }
    ctx.closePath()
    ctx.lineJoin = 'round'
    ctx.lineWidth = 7
    ctx.strokeStyle = '#de6705'
    ctx.shadowOffsetY = 6
    ctx.shadowColor = '#be4f04'
    ctx.stroke()
    ctx.fillStyle = gradient(ctx, 48, 212, '#fff', '#fffbc5', '#ffe534')
    ctx.fill()
  })
}

function coinGeometry(): THREE.CylinderGeometry {
  const geometry = new THREE.CylinderGeometry(.94, .94, .3, 40)
  const { position, normal, uv } = geometry.attributes
  for (let i = 0; i < position.count; i++) {
    if (!normal.getY(i)) continue
    // Orient the star upright on both faces after tipping the cylinder toward the camera.
    uv.setXY(i, .5 + normal.getY(i) * position.getX(i) / 1.88, .5 - position.getZ(i) / 1.88)
  }
  geometry.rotateX(Math.PI / 2)
  return geometry
}

function shine(): THREE.CanvasTexture {
  return paintTexture(64, 64, ctx => {
    const glow = ctx.createRadialGradient(32, 32, 0, 32, 32, 32)
    glow.addColorStop(0, '#fff')
    glow.addColorStop(.26, '#fffb97ab')
    glow.addColorStop(1, '#ffbd1400')
    ctx.fillStyle = glow
    ctx.fillRect(0, 0, 64, 64)
    ctx.fillStyle = '#fff'
    ctx.beginPath()
    for (let i = 0; i < 8; i++) {
      const r = i % 2 ? 5 : 31
      const angle = i * Math.PI / 4
      ctx.lineTo(32 + r * Math.sin(angle), 32 - r * Math.cos(angle))
    }
    ctx.fill()
  })
}

/** Three instanced batches cover the entire pool, including shadows and glints. */
export class CoinViewPool {
  private readonly coins: THREE.InstancedMesh
  private readonly glints: THREE.InstancedMesh
  private readonly shadows: THREE.InstancedMesh
  private readonly pickedAt: Float64Array
  private readonly pickupZ: Float32Array
  private readonly pose = new THREE.Object3D()

  constructor(private readonly options: CoinViewPoolOptions) {
    const { scene, maxCoins } = options
    this.pickedAt = new Float64Array(maxCoins).fill(-1)
    this.pickupZ = new Float32Array(maxCoins)
    const edge = new THREE.MeshBasicMaterial({
      map: paintTexture(256, 32, ctx => {
        ctx.fillStyle = gradient(ctx, 0, 32, '#b33301', '#ffcf0c', '#ba4e01')
        ctx.fillRect(0, 0, 256, 32)
        ctx.fillStyle = '#fffa8577'
        for (let i = 0; i < 256; i += 4) ctx.fillRect(i, 2, 2, 28)
      }),
    })
    const face = new THREE.MeshBasicMaterial({ map: coinFace() })
    this.coins = new THREE.InstancedMesh(coinGeometry(), [edge, face, face], maxCoins)
    const sparkle = new THREE.MeshBasicMaterial({ map: shine(), depthWrite: false, transparent: true })
    this.glints = new THREE.InstancedMesh(new THREE.PlaneGeometry(1.45, 1.45), sparkle, maxCoins)
    const shadow = new THREE.MeshBasicMaterial({ map: shadowTexture(), transparent: true, depthWrite: false, opacity: .49 })
    this.shadows = new THREE.InstancedMesh(new THREE.PlaneGeometry(3, 2.3), shadow, maxCoins)
    for (const batch of [this.coins, this.glints, this.shadows]) {
      batch.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
      batch.count = 0
      batch.frustumCulled = false
      scene.add(batch)
    }
  }

  reset(): void {
    this.pickedAt.fill(-1)
    this.coins.count = this.shadows.count = this.glints.count = 0
  }

  update(coins: Coin[], time: number, effects: ParticleEffects, reduced: boolean): void {
    const { maxCoins, laneX, farZ, nearZ } = this.options
    const pose = this.pose
    this.coins.count = this.shadows.count = this.glints.count = 0
    for (let i = 0; i < maxCoins; i++) {
      const coin = coins[i]
      if (!coin?.active || !coin.collected) this.pickedAt[i] = -1
      if (!coin?.active) continue
      const x = laneX[coin.lane]
      let z = farZ + coin.y * (nearZ - farZ)
      if (coin.collected && this.pickedAt[i] < 0) {
        this.pickedAt[i] = time
        this.pickupZ[i] = z
        if (!reduced) effects.burst('coin', x, 1.2, z)
      }
      const t = coin.collected ? (time - this.pickedAt[i]) / PICKUP_MS : 0
      if (t >= 1 || (coin.collected && reduced)) continue
      if (coin.collected) z = this.pickupZ[i]
      const phase = reduced ? 0 : time * .003 + i * .48
      const roll = phase + t * Math.PI
      const y = 1.36 + Math.sin(phase * 1.6) * .16 + t * 2.2
      pose.position.set(x, y, z)
      pose.rotation.set(-.44, roll, 0)
      pose.scale.setScalar(1 + .18 * Math.sin(Math.PI * t) - t ** 2)
      pose.updateMatrix()
      this.coins.setMatrixAt(this.coins.count++, pose.matrix)
      if (coin.collected) continue
      pose.position.set(x, .025, z)
      pose.rotation.set(-Math.PI / 2, 0, 0)
      pose.updateMatrix()
      this.shadows.setMatrixAt(this.shadows.count++, pose.matrix)
      const flash = Math.abs(Math.cos(phase)) ** 16
      if (!reduced && flash > .05) {
        pose.position.set(x + .57, y + .63, z + .12)
        pose.rotation.set(-.45, 0, phase)
        pose.scale.setScalar(flash * .74)
        pose.updateMatrix()
        this.glints.setMatrixAt(this.glints.count++, pose.matrix)
      }
    }
    this.coins.instanceMatrix.needsUpdate = true
    this.glints.instanceMatrix.needsUpdate = true
    this.shadows.instanceMatrix.needsUpdate = true
  }
}
