import * as THREE from 'three'
import { createPuckBody } from './avatar-view'
import { HockeyGoal } from './hockey-goal'
import { HockeyModel } from './hockey-model'
import { ParticleEffects } from './particle-effects'
import { PenaltyGoalie } from './penalty-goalie'
import { flightHeight, flightPoint, penaltyCamera, puckPosition } from './penalty-motion'
import { clamp01, NET, smoothStep, type PenaltySeries } from './penalty-series'
import { circle, groundPlane, paintTexture, shadowTexture } from './rink-art'

const GOAL_Z = -35

export function shootingStick(parent: THREE.Group): THREE.Mesh {
  const shaft = new HockeyModel()
    .block(0x0a172b, 2.05, .245, .139, .379, .149, .668, .069, -.022)
    .block(0x27405e, 1.88, .032, .146, .348, .246, .668, .012, -.022)
  // Keep the grip beyond the edge even on the wide lens used by portrait drills.
  const point = (t: number): [number, number, number] => [1.25 + t, .145 + .285 * t, .667 + 1.04 * t]
  shaft.beam(0x071323, .245, .192, point(0), point(20))
  for (const [color, start, end] of [
    [0x05beda, .39, .56], [0xf4f9ff, .63, .72], [0x09badb, .83, 1.92],
    [0x0b3f60, 2.02, 2.38], [0x0b3f60, 2.45, 2.66], [0x0b3f60, 2.73, 2.82],
  ]) shaft.beam(color, .254, .2, point(start), point(end))
  for (let i = 0; i < 12; i++) {
    const x = -.54 + i * .12
    shaft.block(i % 2 ? 0xb7c9da : 0xdce6eb, .121, .26, .161, x, .158 - x * .022, .668, .012, -.022)
  }
  return shaft.build(parent, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .6 }))
}

function targetMap() {
  return paintTexture(192, 192, ctx => {
    ctx.translate(96, 96)
    ctx.fillStyle = '#021634da'
    circle(ctx, 0, 0, 68)
    ctx.fill()
    ctx.lineCap = 'round'
    for (const [width, color] of [[16, '#021634'], [9, '#ffffff']] as const) {
      ctx.strokeStyle = color
      ctx.lineWidth = width
      circle(ctx, 0, 0, 59)
      ctx.stroke()
      for (let i = 0; i < 4; i++) {
        ctx.rotate(Math.PI * .5)
        ctx.beginPath()
        ctx.moveTo(0, 41)
        ctx.lineTo(0, 85)
        ctx.stroke()
      }
    }
    circle(ctx, 0, 0, 12)
    ctx.fillStyle = '#fff'
    ctx.fill()
  })
}

function makeTarget(map: THREE.Texture) {
  const marker = new THREE.Sprite(new THREE.SpriteMaterial({ map, depthWrite: false, transparent: true }))
  marker.renderOrder = 5
  return marker
}

export function puckHalo(): THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial> {
  return groundPlane(2.85, 2.85, paintTexture(256, 256, ctx => {
    const glow = ctx.createRadialGradient(128, 128, 0, 128, 128, 128)
    glow.addColorStop(0, '#0087a3c4')
    glow.addColorStop(.38, '#1adce6bb')
    glow.addColorStop(.7, '#27cfe735')
    glow.addColorStop(1, '#29e5ff00')
    ctx.fillStyle = glow
    ctx.fillRect(0, 0, 256, 256)
    ctx.lineWidth = 6
    ctx.strokeStyle = '#c3ffff'
    circle(ctx, 128, 128, 68)
    ctx.stroke()
  }), .039)
}

export class PenaltyRink {
  readonly root = new THREE.Group()
  private readonly goal = new HockeyGoal(this.root)
  private readonly goalie = new PenaltyGoalie(this.root)
  private readonly accent = new THREE.MeshBasicMaterial({ color: 0x21f3ff })
  private readonly puck = createPuckBody(this.accent)
  private readonly shadow = groundPlane(2.52, 1.95, shadowTexture(), .031)
  private readonly halo = puckHalo()
  private readonly stick = shootingStick(this.root)
  private readonly stickShadow = groundPlane(3.56, .87, shadowTexture(), .037)
  private readonly reticle = targetMap()
  private readonly targets = [makeTarget(this.reticle), makeTarget(this.reticle)]
  private readonly dots = new THREE.InstancedMesh(
    new THREE.SphereGeometry(.047, 8, 6),
    new THREE.MeshBasicMaterial({ transparent: true, opacity: .9, depthWrite: false }), 14,
  )
  private readonly pose = new THREE.Object3D()
  private readonly effects = new ParticleEffects(this.root)
  private readonly wake = new THREE.Mesh(
    new THREE.ConeGeometry(.144, 1, 12).rotateX(Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0x0aeeff, transparent: true, opacity: .69, depthWrite: false }),
  )
  private last?: PenaltySeries
  private lastTime = 0
  private previousX = 0
  private previousGoalieX = 0
  private lastCount = 0
  private attempt = 0

  constructor(parent: THREE.Scene) {
    this.root.position.z = GOAL_Z
    this.dots.frustumCulled = false
    this.dots.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    this.dots.renderOrder = 3
    this.shadow.renderOrder = this.stickShadow.renderOrder = 2
    this.halo.renderOrder = 3
    this.root.add(this.puck, this.shadow, this.halo, this.stickShadow, this.dots, ...this.targets, this.wake)
    parent.add(this.root)
  }

  update(s: PenaltySeries, camera: THREE.PerspectiveCamera, reduced: boolean): void {
    this.root.visible = true
    if (s !== this.last || this.attempt !== s.attempt) {
      this.last = s
      this.attempt = s.attempt
      this.lastTime = s.time
      this.previousX = s.puckX
      this.previousGoalieX = s.goalieX
      this.lastCount = s.results.length
      this.effects.reset()
    }
    const dt = s.time - this.lastTime
    const dx = s.puckX - this.previousX
    const puck = puckPosition(s)
    this.positionCamera(s, camera, reduced)
    this.goal.update(s, reduced)
    this.goalie.update(s, reduced, puck.x)
    this.guide(s, reduced)
    const held = !s.shot
    this.puck.position.set(puck.x, puck.y, puck.z)
    this.puck.scale.setScalar(held ? .433 : .433 - .16 * clamp01(s.phase === 'flight' ? s.phaseMs / 125 : 1))
    this.puck.rotation.y = reduced ? 0 : held ? -.13 * s.puckX : s.time * .019
    this.puck.rotation.z = held || reduced ? 0 : Math.sin(s.time * .032) * .113
    this.accent.color.setHex(s.open ? 0x28ff92 : 0x21f3ff)
    this.shadow.position.set(puck.x, .034, puck.z)
    this.shadow.material.opacity = Math.max(.35, 1 - puck.y * .33)
    this.halo.visible = held
    this.halo.position.x = s.puckX
    this.halo.position.z = s.puckZ
    this.halo.material.color.setHex(s.open ? 0x22ff98 : 0xffffff)
    this.moveStick(s, reduced)
    this.wake.visible = s.phase === 'flight' && !reduced
    if (this.wake.visible) {
      const tail = flightPoint(s.shot!, Math.max(0, (s.phaseMs - 92) / s.flightMs))
      this.wake.position.set(tail.x, tail.y, tail.z).lerp(this.puck.position, .5)
      this.wake.scale.z = Math.max(.01, this.wake.position.distanceTo(this.puck.position) * 2)
      this.wake.lookAt(tail.x, tail.y, tail.z + GOAL_Z)
    }

    if (reduced) this.effects.reset()
    else if (dt > 0) {
      if (held && dx) this.effects.spray(s.puckX, s.puckZ, dx, 0)
      const push = s.goalieX - this.previousGoalieX
      if (push) this.effects.spray(s.goalieX, NET.goalieZ, push, 0)
      if (s.results.length > this.lastCount) {
        this.effects.burst(s.shot?.goal ? 'coin' : 'hit', puck.x, puck.y, puck.z)
      }
      this.effects.update(dt, 0)
    }
    this.lastCount = s.results.length
    this.previousGoalieX = s.goalieX
    this.previousX = s.puckX
    this.lastTime = s.time
  }

  private positionCamera(s: PenaltySeries, camera: THREE.PerspectiveCamera, reduced: boolean): void {
    const closing = reduced ? 0 : smoothStep(s.progress) * (1 - s.resetProgress)
    const lens = penaltyCamera(camera.aspect, closing)
    camera.position.set(0, lens.height, GOAL_Z + lens.distance)
    camera.rotation.x = -lens.pitch
    if (camera.fov !== lens.fov) {
      camera.fov = lens.fov
      camera.updateProjectionMatrix()
    }
  }

  private moveStick(s: PenaltySeries, reduced: boolean): void {
    const follow = s.phase === 'flight' ? smoothStep(s.phaseMs / 143) : s.shot ? 1 : 0
    this.stick.visible = this.stickShadow.visible = !s.shot || (!reduced && s.phase === 'flight')
    const x = s.puckX - .45 * follow
    const z = s.puckZ - 2.32 * follow
    this.stick.position.set(x, follow * follow * 1.38, z)
    this.stick.rotation.set(-.185 * follow, -.142 + .045 * s.puckX + follow * .375, -.244 * follow)
    this.stickShadow.position.set(x + .42, .037, z + .75)
    this.stickShadow.rotation.z = this.stick.rotation.y
    this.stickShadow.material.opacity = .68 * (1 - follow)
  }

  private guide(series: PenaltySeries, reduced: boolean): void {
    const active = !series.shot
    const open = series.open
    for (let i = 0; i < 2; i++) {
      const target = this.targets[i]
      const sign = i ? 1 : -1
      const selected = series.aim === sign
      const farSide = series.committed === -sign && !selected
      target.visible = active && (selected || !series.aim || farSide)
      if (!target.visible) continue
      target.position.set(sign * NET.targetX, NET.targetY, .17)
      target.material.opacity = series.aim ? 1 : .88
      target.material.color.setHex(selected ? open ? 0x24ffa0 : 0xffc23a : 0x73faff)
      const pulse = reduced ? 0 : .081 * Math.sin(series.time * .012)
      target.scale.setScalar(selected || farSide ? 1.55 + pulse : 1.24)
    }
    this.dots.visible = active && !!series.aim
    if (!this.dots.visible) return
    this.dots.material.color.setHex(open ? 0x00bc77 : 0x03659b)
    for (let i = 0; i < this.dots.count; i++) {
      const t = (i + 1.6 + (reduced ? 0 : (series.time / 175) % 1)) / (this.dots.count + 2.5)
      this.pose.position.set(series.puckX + (series.aim * NET.targetX - series.puckX) * t,
        flightHeight(t), series.puckZ * (1 - t))
      this.pose.updateMatrix()
      this.dots.setMatrixAt(i, this.pose.matrix)
    }
    this.dots.instanceMatrix.needsUpdate = true
  }
}
