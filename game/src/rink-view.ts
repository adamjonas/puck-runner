import * as THREE from 'three'
import {
  chevrons, dasherTexture, floodlightsTexture, glassTexture, gradient,
  groundPlane, iceTexture, paintTexture, reflectionTexture,
} from './rink-art'

interface RinkViewOptions {
  scene: THREE.Scene
  rinkWidth: number
  rinkLength: number
  farZ: number
  nearZ: number
}

export class RinkView {
  private readonly ice = iceTexture()
  private readonly boards = dasherTexture()
  private readonly glass = glassTexture()
  private readonly ribbon: THREE.CanvasTexture
  private readonly stands: THREE.Texture
  private readonly length: number
  private readonly lights = new THREE.MeshBasicMaterial({
    map: floodlightsTexture(), blending: THREE.AdditiveBlending,
    transparent: true, depthWrite: false, fog: false,
  })
  private readonly reflected = reflectionTexture()
  private readonly lanes = new THREE.Group()
  private readonly dashes = paintTexture(12, 64, ctx => {
    ctx.fillStyle = '#387fb92a'
    ctx.fillRect(1, 0, 9, 64)
    ctx.fillStyle = '#377eaf72'
    ctx.fillRect(2, 0, 6, 31)
    ctx.fillStyle = '#fff9'
    ctx.fillRect(8, 0, 4, 31)
  })
  private readonly highlights: THREE.Mesh
  private readonly fascia: THREE.Mesh

  constructor({ scene, rinkWidth, rinkLength, farZ, nearZ }: RinkViewOptions) {
    this.length = rinkLength
    const back = farZ - 30
    const front = nearZ + 10
    const length = front - back
    const center = (front + back) / 2

    // Floor extends beyond the first and last playable positions. Lighting falls
    // off toward the boards and the far end, without a moving shadow map.
    this.ice.repeat.y = length / rinkLength
    const surface = new THREE.PlaneGeometry(rinkWidth, length, 12, 40)
    const points = surface.getAttribute('position')
    const colors = []
    for (let i = 0; i < points.count; i++) {
      const x = points.getX(i) * 2 / rinkWidth
      const z = center - points.getY(i)
      const edge = Math.pow(x, 4) * .52
      const end = THREE.MathUtils.smoothstep(-z, 7, 75) * .72
      const shadow = THREE.MathUtils.smoothstep(z, 20, 39) * .42
      const light = (1 - edge) * (1 - end) * (1 - shadow)
      colors.push(light * light, light, .26 + light * .74)
    }
    surface.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
    const floor = new THREE.Mesh(surface, new THREE.MeshBasicMaterial({ map: this.ice, vertexColors: true }))
    floor.rotation.x = -Math.PI / 2
    floor.position.z = center
    scene.add(floor)
    // Only the runner uses dashed lanes. A stationary drill supplies its own markings.
    this.dashes.wrapT = THREE.RepeatWrapping
    this.dashes.repeat.y = 32 * length / rinkLength
    for (const side of [-1, 1]) {
      const line = groundPlane(.2, length, this.dashes, .012)
      line.position.set(side * rinkWidth * .15, .012, center)
      this.lanes.add(line)
    }
    scene.add(this.lanes)
    this.reflected.repeat.y = length / 30
    this.highlights = groundPlane(rinkWidth, length, this.reflected, .008)
    this.highlights.position.z = center
    this.highlights.renderOrder = -1
    scene.add(this.highlights)

    const wall = (width: number, height: number, x: number, y: number, z: number, angle: number, material: THREE.Material) => {
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), material)
      mesh.position.set(x, y, z)
      mesh.rotation.y = angle
      scene.add(mesh)
      return mesh
    }
    const stillStands = new THREE.TextureLoader().load('/art/stands.webp', () => {
      this.stands.needsUpdate = true
    })
    stillStands.colorSpace = THREE.SRGBColorSpace
    this.stands = stillStands.clone()
    // Three updates the source on image load. Both textures need a fresh upload.
    this.stands.wrapS = THREE.MirroredRepeatWrapping
    this.stands.repeat.x = 2
    this.stands.anisotropy = 4
    const crowd = new THREE.MeshBasicMaterial({ map: this.stands, color: 0xabc4e1, fog: false })
    const farCrowd = new THREE.MeshBasicMaterial({ map: stillStands, fog: false })
    wall(60, 20, 0, 10, back, 0, farCrowd)
    wall(60, 16, 0, 12.25, back + .12, 0, this.lights)
    const ceiling = paintTexture(768, 256, ctx => {
      ctx.fillStyle = '#03102a'
      ctx.fillRect(0, 0, 768, 256)
      ctx.fillStyle = '#09234a'
      for (let x = 0; x < 768; x += 64) ctx.fillRect(x, 0, 5, 256)
      ctx.fillStyle = '#0d2e55'
      ctx.fillRect(0, 18, 768, 12)
      ctx.fillRect(0, 56, 768, 7)
      ctx.strokeStyle = '#124471'
      ctx.lineWidth = 3
      ctx.beginPath()
      for (let x = 0; x <= 768; x += 32) ctx.lineTo(x, x % 64 ? 56 : 30)
      ctx.stroke()
    })
    ceiling.wrapT = THREE.RepeatWrapping
    ceiling.repeat.y = 6
    const roof = wall(60, length, 0, 20, center, 0, new THREE.MeshBasicMaterial({ map: ceiling, fog: false }))
    roof.rotation.x = Math.PI / 2

    this.ribbon = paintTexture(512, 32, ctx => {
      ctx.fillStyle = gradient(ctx, 512, 0, '#004999', '#009be8', '#62fbff', '#006dc9', '#004999')
      ctx.fillRect(0, 0, 512, 32)
      ctx.fillStyle = '#e0ffff'
      ctx.fillRect(0, 0, 512, 4)
      ctx.transform(1, 0, -.48, 1, 0, 0)
      ctx.fillStyle = '#0567c3'
      for (let n = 0; n < 4; n++) ctx.fillRect(45 + 22 * n, 4, 12, 30)
    })
    this.boards.repeat.x = length / 24
    this.glass.repeat.x = length / 4
    this.ribbon.wrapS = THREE.RepeatWrapping
    this.ribbon.repeat.x = length / 12
    const side = new THREE.MeshBasicMaterial({ map: this.boards })
    const panes = new THREE.MeshBasicMaterial({ map: this.glass, transparent: true, depthWrite: false })
    const led = new THREE.MeshBasicMaterial({ map: this.ribbon, fog: false })
    const rail = new THREE.MeshBasicMaterial({ color: 0xff5325 })
    for (const sign of [-1, 1]) {
      const angle = -sign * Math.PI / 2
      const x = sign * rinkWidth / 2
      // Mirroring one wall's UVs keeps the rink moving forward on both sides.
      const panel = (width: number, height: number, offset: number, y: number, mat: THREE.Material) => {
        const plane = wall(width, height, x + offset * sign, y, center, angle, mat)
        if (sign < 0) {
          const uv = plane.geometry.getAttribute('uv')
          for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i))
        }
        return plane
      }
      // Rake the seating down to the boards. The two walls meet the back
      // stand at every height, including in the steeper portrait view.
      const seating = panel(length, 20, 15, 10, crowd)
      const vertices = seating.geometry.getAttribute('position')
      for (let i = 0; i < vertices.count; i++) vertices.setZ(i, (10 - vertices.getY(i)) * .75)
      panel(length, 1.72, 0, .86, side)
      panel(length, 3.1, 0, 3.27, panes)
      panel(length, .2, -.02, 1.68, led)
      panel(length, .07, -.02, 1.83, rail)
      panel(length, .35, 6.2, 8.5, led)
    }

    const fascia = paintTexture(768, 256, ctx => {
      ctx.fillStyle = gradient(ctx, 768, 0, '#0463a4', '#061f3d', '#031129', '#061f3d', '#0463a4')
      ctx.fillRect(0, 0, 768, 256)
      ctx.fillStyle = '#4cf5ff'
      ctx.fillRect(0, 0, 768, 8)
      ctx.fillRect(0, 248, 768, 8)
      ctx.save()
      ctx.translate(384, 128)
      for (const s of [-1, 1]) {
        ctx.save()
        ctx.rotate(s * Math.PI / 2)
        ctx.fillStyle = '#079ada'
        for (let i = 0; i < 3; i++) chevrons(ctx, 0, 184 + i * 70, 79)
        ctx.restore()
      }
      ctx.rotate(.15)
      ctx.fillStyle = '#4af3ff'
      chevrons(ctx, 0, 0, 92)
      ctx.restore()
    })
    this.fascia = wall(16, 5.33, 0, 6, back + .25, 0, new THREE.MeshBasicMaterial({ map: fascia, fog: false }))
    wall(rinkWidth, 1.74, 0, .87, back + .1, 0, side)
  }

  updateScroll(distance: number, time: number, reduced: boolean, stationary = false): void {
    this.fascia.visible = this.lanes.visible = !stationary
    this.ice.offset.y = (distance / this.length) % 1
    this.dashes.offset.y = (32 * this.ice.offset.y) % 1
    this.boards.offset.x = (-distance / 24) % 1
    this.glass.offset.x = (-distance / 4) % 1
    this.stands.offset.x = reduced ? 0 : (-distance / 180) % 2
    this.ribbon.offset.x = reduced ? 0 : (-distance / 12 + time / 4000) % 1
    this.lights.opacity = reduced ? .48 : .54 + .14 * Math.sin(time / 950)
    this.highlights.visible = !reduced
    this.reflected.offset.y = (distance / 90) % 1
  }
}
