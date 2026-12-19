import * as THREE from 'three'

const CAPACITY = 140
const colors = {
  ice: [0xffffff, 0xddfdff, 0x1ab9ee, 0x95edff],
  coin: [0xffb108, 0xfff667, 0xffffd2],
  deke: [0xffbd37, 0xfff8cb, 0xff8422],
  hit: [0xff451b, 0xff9410, 0xfffdcb],
}

type Kind = keyof typeof colors

/** A single draw call for all airborne fragments, with no meshes allocated on impact. */
export class ParticleEffects {
  private readonly shards = new THREE.InstancedMesh(
    new THREE.OctahedronGeometry(1),
    new THREE.MeshBasicMaterial(), CAPACITY,
  )
  private readonly fragments = Array.from({ length: CAPACITY }, () => ({
    x: 0, y: 0, z: 0, dx: 0, dy: 0, dz: 0, rotation: 0, size: 0, life: 0, duration: 0, color: new THREE.Color(),
  }))
  private readonly transform = new THREE.Object3D()
  private cursor = 0
  private sprayRemainder = 0

  constructor(scene: THREE.Object3D) {
    this.shards.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    this.shards.count = 0
    this.shards.frustumCulled = false
    scene.add(this.shards)
  }

  reset(): void {
    this.shards.count = 0
    this.cursor = this.sprayRemainder = 0
    for (const particle of this.fragments) particle.life = 0
  }

  spray(x: number, z: number, deltaX: number, travel: number): void {
    const amount = Math.abs(deltaX) * 3.2 + travel * .6 + this.sprayRemainder
    const count = Math.min(20, Math.floor(amount))
    this.sprayRemainder = amount % 1
    for (let n = 0; n < count; n++) {
      const direction = Math.abs(deltaX) < .01 ? Math.sign(Math.random() - .5) : -Math.sign(deltaX)
      const offset = n / count
      this.emit('ice', x - deltaX * offset + direction, .18, z + travel * offset + .35, direction)
    }
  }

  burst(kind: Exclude<Kind, 'ice'>, x: number, y: number, z: number): void {
    const count = kind === 'hit' ? 30 : 18
    for (let i = 0; i < count; i++) this.emit(kind, x, y, z, 0)
  }

  private emit(kind: Kind, x: number, y: number, z: number, direction: number): void {
    const p = this.fragments[this.cursor]
    this.cursor = (this.cursor + 1) % CAPACITY
    const ice = kind === 'ice'
    const angle = Math.random() * Math.PI * 2
    const velocity = 3.5 + Math.random() * (kind === 'hit' ? 12 : 6)
    p.x = x
    p.y = y
    p.z = z
    p.dx = ice ? velocity * direction : velocity * Math.cos(angle)
    p.dy = 2 + Math.random() * (ice ? 4.5 : 10)
    p.dz = ice ? 4 + 7 * Math.random() : velocity * Math.sin(angle)
    p.rotation = angle
    p.size = (ice ? .055 : .092) * (Math.random() + .62)
    p.color.setHex(colors[kind][Math.floor(Math.random() * colors[kind].length)])
    p.life = p.duration = (ice ? .22 : .4) + Math.random() * .18
  }

  update(dt: number, travel: number): void {
    const t = dt / 1000
    let index = 0
    const transform = this.transform
    for (const p of this.fragments) {
      if (p.life <= 0) continue
      p.life -= t
      p.x += p.dx * t
      p.y += p.dy * t - 15 * t * t
      p.dy -= 30 * t
      p.z += p.dz * t + .55 * travel
      if (p.life <= 0 || p.y <= 0) { p.life = 0; continue }
      p.rotation += 9 * t
      const size = p.size * Math.min(1, p.life * 2 / p.duration)
      transform.position.set(p.x, p.y, p.z)
      transform.rotation.set(p.rotation, 0, p.rotation * .7)
      transform.scale.set(size, size * 2.5, size)
      transform.updateMatrix()
      this.shards.setMatrixAt(index, transform.matrix)
      this.shards.setColorAt(index++, p.color)
    }
    this.shards.count = index
    if (index) {
      this.shards.instanceMatrix.needsUpdate = true
      this.shards.instanceColor!.needsUpdate = true
    }
  }
}
