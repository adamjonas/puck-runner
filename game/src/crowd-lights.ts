import * as THREE from 'three'
import { paintTexture } from './rink-art'

const SEATS = 48

function glintTexture() {
  return paintTexture(128, 128, ctx => {
    ctx.translate(64, 64)
    const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, 64)
    glow.addColorStop(0, '#fff')
    glow.addColorStop(.09, '#faffff')
    glow.addColorStop(.26, '#6ad8ff80')
    glow.addColorStop(1, '#1474ff00')
    ctx.fillStyle = glow
    ctx.fillRect(-64, -64, 128, 128)
    ctx.fillStyle = '#edffffdc'
    for (let i = 0; i < 4; i++) {
      ctx.beginPath()
      ctx.moveTo(-4, 0)
      ctx.lineTo(0, i % 2 ? 63 : 48)
      ctx.lineTo(4, 0)
      ctx.fill()
      ctx.rotate(Math.PI / 2)
    }
  })
}

/** Individual points of light in the seats, with a ripple behind the net on goals. */
export class CrowdLights {
  readonly mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({
      map: glintTexture(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
    }), SEATS)
  private readonly pose = new THREE.Object3D()

  constructor(private readonly back: number, private readonly length: number) {
    this.mesh.frustumCulled = false
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
  }

  update(distance: number, time: number, reduced: boolean, goalMs = -1): void {
    const { mesh, pose } = this
    mesh.visible = !reduced
    if (reduced) return
    let count = 0
    for (let i = 0; i < SEATS; i++) {
      const end = i < 18
      const age = (time + i * 2377) % (3690 + (i * 739) % 3190)
      const cheer = end && goalMs >= 0 ? goalMs - i * 46 : -1
      const pulse = Math.max(0, 1 - Math.abs(age - 155) / 155, 1 - Math.abs(cheer - 210) / 210)
      if (pulse <= 0) continue
      const y = 5 + (i * 4.37) % 7
      if (end) pose.position.set((i - 8.5) * 2.35, y, this.back + .32)
      else {
        // Match the side seats' slope and their slower-moving texture.
        const x = 14.6 + .75 * y
        const z = this.back + THREE.MathUtils.euclideanModulo(28.3 * i + distance / 3, this.length)
        pose.position.set(i % 2 ? x : -x, y, z)
      }
      pose.scale.setScalar((end ? 3.2 : 1.85) * pulse * pulse * (3 - 2 * pulse))
      pose.updateMatrix()
      mesh.setMatrixAt(count++, pose.matrix)
    }
    mesh.count = count
    if (count) mesh.instanceMatrix.needsUpdate = true
  }
}
