import * as THREE from 'three'
import { gradient, paintTexture } from './rink-art'

const STEPS = 32
const SPACING = .32

/** Sample by distance, so a wide sweep has the same smooth shape at 30 and 120 fps. */
export class TrailPath {
  readonly x = new Float32Array(STEPS)
  readonly distance = new Float32Array(STEPS)
  count = 0
  private previousX = 0
  private previousDistance = 0
  private residual = 0

  reset(x: number, distance: number): void {
    this.count = 0
    this.previousX = x
    this.previousDistance = distance
    this.residual = 0
  }

  advance(x: number, distance: number): void {
    const dx = x - this.previousX, dz = distance - this.previousDistance
    const length = Math.hypot(dx, dz)
    const span = this.residual + length
    const steps = Math.floor(span / SPACING)
    this.residual = span - steps * SPACING
    if (steps > 0) {
      this.x.copyWithin(steps, 0)
      this.distance.copyWithin(steps, 0)
      this.count = Math.min(this.count + steps, STEPS)
      for (let i = 0; i < Math.min(STEPS, steps); i++) {
        const t = (i * SPACING + this.residual) / length
        this.x[i] = x - dx * t
        this.distance[i] = distance - dz * t
      }
    }
    this.previousX = x
    this.previousDistance = distance
  }
}

/** Average only the historical wake, keeping the live puck pinned to its input.
 * Limit width to the local turn radius so the inside rail cannot fold over. */
export class TrailRibbon {
  readonly geometry = new THREE.PlaneGeometry(1, 1, 1, STEPS)
  private readonly centers = Array.from({ length: STEPS + 1 }, () => new THREE.Vector2())
  private readonly normals = Array.from({ length: STEPS + 1 }, () => new THREE.Vector2())
  private readonly incoming = new THREE.Vector2()
  private readonly widths = new Float32Array(STEPS + 1)

  write(path: TrailPath, x: number, distance: number): void {
    const { count } = path
    const { position, uv } = this.geometry.attributes
    this.geometry.setDrawRange(0, count * 6)
    if (!count) return
    const p = this.centers, n = this.normals
    p[0].set(x, 0)
    for (let i = 1; i <= count; i++) {
      let sx = 0, sz = 0
      for (let j = -4; j <= 4; j++) {
        const weight = 5 - Math.abs(j)
        const k = Math.min(count, i + j) - 1
        sx += (k < 0 ? x : path.x[k]) * weight
        sz += (k < 0 ? 0 : distance - path.distance[k]) * weight
      }
      p[i].set(sx / 25, sz / 25)
    }
    for (let i = 0; i <= count; i++) {
      const before = p[Math.max(i - 1, 0)], after = p[Math.min(i + 1, count)]
      this.incoming.set(p[i].y - before.y, before.x - p[i].x).normalize()
      n[i].set(after.y - p[i].y, p[i].x - after.x).normalize().add(this.incoming).normalize()
      this.widths[i] = 1.44 * (1 - .52 * i / STEPS)
      if (i === 0) continue
      // Intersect adjacent normals, leaving a little space before their crossing.
      const turn = Math.abs(n[i - 1].cross(n[i]))
      if (turn < .001) continue
      const leg = this.incoming.subVectors(p[i], p[i - 1])
      this.widths[i] = Math.min(this.widths[i], .9 * n[i - 1].cross(leg) / turn)
      this.widths[i - 1] = Math.min(this.widths[i - 1], .9 * n[i].cross(leg) / turn)
    }
    for (let i = 0; i <= count; i++) {
      const width = Math.min(this.widths[i], (this.widths[i - 1] ?? 2) + .26,
        (i < count ? this.widths[i + 1] : 2) + .26)
      const dx = n[i].x * width, dz = n[i].y * width
      position.setXYZ(i * 2, p[i].x - dx, 0, p[i].y - dz)
      position.setXYZ(i * 2 + 1, p[i].x + dx, 0, p[i].y + dz)
      uv.setY(i * 2, 1 - i / count)
      uv.setY(i * 2 + 1, 1 - i / count)
    }
    position.needsUpdate = true
    uv.needsUpdate = true
  }
}

function trailTexture(): THREE.CanvasTexture {
  return paintTexture(128, 256, ctx => {
    const across = ctx.createLinearGradient(0, 0, 128, 0)
    for (const [x, color] of [
      [0, '#24375d00'], [.09, '#25365faa'], [.12, '#e4f6fffc'], [.15, '#07193275'],
      [.21, '#ffffff'], [.26, '#d4eaffdf'], [.5, '#2f478984'],
      [.74, '#d4eaffdf'], [.79, '#ffffff'], [.85, '#07193275'], [.88, '#e4f6fffc'],
      [.91, '#25365faa'], [1, '#24375d00'],
    ] as const) across.addColorStop(x, color)
    ctx.fillStyle = across
    ctx.fillRect(0, 0, 128, 256)
    ctx.globalCompositeOperation = 'destination-in'
    ctx.fillStyle = gradient(ctx, 0, 256, '#fff', '#ffffff9e', '#ffffff3d', '#fff0')
    ctx.fillRect(0, 0, 128, 256)
  })
}


export class PuckTrail {
  private readonly path = new TrailPath()
  private readonly ribbon = new TrailRibbon()
  private readonly mesh = new THREE.Mesh(this.ribbon.geometry, new THREE.MeshBasicMaterial({
    map: trailTexture(), transparent: true, depthWrite: false, color: 0x64edff, opacity: .84,
  }))

  constructor(scene: THREE.Object3D, z: number) {
    this.mesh.position.set(0, .035, z)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 1
    this.mesh.visible = false
    scene.add(this.mesh)
  }

  reset(x: number, distance: number): void {
    this.path.reset(x, distance)
    this.mesh.visible = false
  }

  update(x: number, distance: number): void {
    const path = this.path
    path.advance(x, distance)
    if (path.count < 2) return
    this.mesh.visible = true
    this.ribbon.write(path, x, distance)
  }
}
