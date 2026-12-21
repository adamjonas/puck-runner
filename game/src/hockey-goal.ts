import * as THREE from 'three'
import { HockeyModel } from './hockey-model'
import { meshImpact } from './penalty-motion'
import { NET, type PenaltySeries } from './penalty-series'
import { groundPlane, paintTexture, shadowTexture } from './rink-art'

const POST = 0xee1615, WHITE = 0xf3fbff
const { halfWidth: w, height: h, depth: d } = NET

function crease(): THREE.Mesh {
  const mark = paintTexture(2048, 768, ctx => {
    ctx.scale(2048 / 30, 768 / 11.25)
    ctx.translate(15, 3.75)
    // A broad blue crease with the goal line running between both pipes.
    ctx.beginPath()
    ctx.moveTo(-5.4, 0)
    ctx.lineTo(-5.4, 2.7)
    ctx.bezierCurveTo(-3.84, 6.05, 3.84, 6.05, 5.4, 2.7)
    ctx.lineTo(5.4, 0)
    ctx.closePath()
    ctx.fillStyle = '#22a8e588'
    ctx.fill()
    ctx.lineWidth = .137
    ctx.strokeStyle = '#b31a31d0'
    ctx.stroke()
    ctx.fillStyle = '#ce2338e9'
    ctx.fillRect(-15, -.085, 30, .17)
    for (const sign of [-1, 1]) {
      ctx.fillRect(sign * 5.4, 2.46, -.65 * sign, .12)
      const mirror = ctx.createLinearGradient(0, 0, 0, 4.1)
      mirror.addColorStop(0, '#ff191ac3')
      mirror.addColorStop(1, '#ff2b2200')
      ctx.fillStyle = mirror
      ctx.fillRect(sign * w - .149, 0, .298, 4.1)
    }
  })
  const mesh = groundPlane(30, 11.25, mark, .021)
  mesh.position.z = 1.875
  return mesh
}

function netting(): THREE.MeshBasicMaterial {
  const map = paintTexture(1024, 512, ctx => {
    ctx.fillStyle = '#072844b0'
    ctx.fillRect(0, 0, 1024, 512)
    ctx.strokeStyle = '#cce8ffac'
    ctx.lineWidth = 1.85
    ctx.beginPath()
    for (let x = -512; x <= 1536; x += 32) {
      ctx.moveTo(x, 0)
      ctx.lineTo(x + 512, 512)
      ctx.moveTo(x, 0)
      ctx.lineTo(x - 512, 512)
    }
    ctx.stroke()
  })
  map.anisotropy = 4
  return new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, side: THREE.DoubleSide })
}

function pipes(parent: THREE.Group): void {
  const model = new HockeyModel()
  for (const sign of [-1, 1]) {
    const x = sign * w
    model.rod(POST, .139, [x, .069, 0], [x, h, 0], 16)
      .oval(POST, .291, .291, .291, x, h, 0)
      .rod(WHITE, .078, [x, h, 0], [x, h, -1.71])
      .rod(WHITE, .125, [x, .131, 0], [x, .131, -d])
      .rod(WHITE, .068, [x, .131, -d], [x, h, -1.71])
      .block(WHITE, .38, .25, .39, x, .134, 0, .09)
  }
  model.rod(POST, .141, [-w, h, 0], [w, h, 0], 16)
    .rod(WHITE, .076, [-w, h, -1.71], [w, h, -1.71])
    .rod(WHITE, .13, [-w, .131, -d], [w, .131, -d])
    .rod(WHITE, .071, [0, .131, -d], [0, h, -1.71])
    .block(0x0a1e35, .801, .139, .566, 0, h + .086, -1.738, .065)
    .build(parent, new THREE.MeshStandardMaterial({ vertexColors: true, metalness: .19, roughness: .32 }))
}

export class HockeyGoal {
  private readonly back = new THREE.PlaneGeometry(w * 2, h, 36, 22)
  private readonly lamp = new THREE.MeshBasicMaterial({ color: 0x87162a })
  private readonly halo: THREE.Sprite
  private readonly sides = [new THREE.PlaneGeometry(d, h, 12, 22), new THREE.PlaneGeometry(d, h, 12, 22)]
  private flexing?: THREE.PlaneGeometry

  constructor(parent: THREE.Group) {
    const shadows = groundPlane(12.9, 6.8, shadowTexture(), .022)
    shadows.material.opacity = .69
    shadows.position.z = -1.4
    parent.add(crease(), shadows)
    pipes(parent)
    const threads = netting()
    const pos = this.back.attributes.position
    for (let i = 0; i < pos.count; i++) {
      pos.setZ(i, this.depthAt(pos.getY(i)))
    }
    const net = new THREE.Mesh(this.back, threads)
    net.position.y = h / 2
    parent.add(net)
    const roof = new THREE.Mesh(new THREE.PlaneGeometry(w * 2, 1.71), threads)
    const roofUV = roof.geometry.attributes.uv
    for (let i = 0; i < roofUV.count; i++) roofUV.setY(i, roofUV.getY(i) * 1.71 / h)
    roof.position.set(0, h, -.855)
    roof.rotation.x = -Math.PI / 2
    parent.add(roof)
    for (const sign of [-1, 1]) {
      const side = this.sides[sign < 0 ? 0 : 1]
      const { position: p, uv } = side.attributes
      for (let i = 0; i < p.count; i++) {
        const z = (1 - uv.getX(i)) * this.depthAt(p.getY(i))
        p.setXYZ(i, sign * w, p.getY(i), z)
        uv.setX(i, -z / (2 * w))
      }
      const mesh = new THREE.Mesh(side, threads)
      mesh.position.y = h / 2
      parent.add(mesh)
    }

    const light = new THREE.Mesh(new THREE.CylinderGeometry(.23, .293, .375, 20), this.lamp)
    light.position.set(0, h + .308, -1.74)
    const glow = paintTexture(128, 128, ctx => {
      const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64)
      g.addColorStop(0, '#fff')
      g.addColorStop(.164, '#ff9128fa')
      g.addColorStop(.48, '#ff17187a')
      g.addColorStop(1, '#ff231200')
      ctx.fillStyle = g
      ctx.fillRect(0, 0, 128, 128)
    })
    this.halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, depthWrite: false, blending: THREE.AdditiveBlending }))
    this.halo.position.copy(light.position)
    this.halo.position.z += .315
    parent.add(light, this.halo)
  }

  private depthAt(y: number): number { return -d + (d - 1.71) * (y / h + .5) }

  update(series: PenaltySeries, reduced: boolean): void {
    const goal = series.phase === 'result' && series.shot?.goal
    this.lamp.color.setHex(goal ? 0xff4821 : 0x87162a)
    this.halo.visible = !!goal
    const t = series.phaseMs
    if (goal) this.halo.scale.setScalar(reduced ? 2.2 : 3.44 + .74 * Math.sin(t / 95))

    const hit = goal && !reduced && t < 900 ? meshImpact(series.shot!) : null
    const age = hit ? t - hit.travel * series.flightMs : 0
    const side = hit?.side ? Math.sign(hit.x) : 0
    const panel = side ? this.sides[side < 0 ? 0 : 1] : this.back
    const active = hit && age >= 0 && age < 720
    if (this.flexing && (!active || panel !== this.flexing)) {
      const p = this.flexing.attributes.position
      for (let i = 0; i < p.count; i++) {
        if (this.flexing === this.back) p.setZ(i, this.depthAt(p.getY(i)))
        else p.setX(i, Math.sign(p.getX(i)) * w)
      }
      p.needsUpdate = true
      this.flexing = undefined
    }
    if (!active) return

    // A wave travels out from the puck. Keep the cord fixed at the pipes.
    const p = panel.attributes.position
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i)
      const z = this.depthAt(y)
      const along = side ? p.getZ(i) - hit.z : p.getX(i) - hit.x
      const radius = Math.hypot(along, y + h / 2 - hit.y)
      const edge = side ? Math.min(-p.getZ(i), p.getZ(i) - z) : w - Math.abs(p.getX(i))
      const tension = THREE.MathUtils.smoothstep(Math.min(edge, h / 2 - Math.abs(y)), 0, .64)
      const local = Math.max(0, age - radius * 42)
      const flex = tension * Math.sin(local / 51) * Math.exp(-local / 154 - radius * .72)
      if (side) p.setX(i, side * (w + flex))
      else p.setZ(i, z - flex)
    }
    p.needsUpdate = true
    this.flexing = panel
  }
}
