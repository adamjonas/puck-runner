import * as THREE from 'three'
import { laneBoundaries } from '@shared/tracker-config.json'
import { createPuckBody } from './avatar-view'
import { CutWake } from './cut-wake'
import { ParticleEffects } from './particle-effects'
import { PUCK_HEIGHT } from './penalty-motion'
import { shootingStick, puckHalo } from './penalty-rink'
import { chevrons, circle, groundPlane, paintTexture, shadowTexture } from './rink-art'
import { type StickhandleRun, ZONE_HIGHLIGHT_MS } from './stickhandle-run'

const WIDTH = 16
const DEPTH = 8
const Z = -14
const CENTER_Z = -1.5

export function puckX(rawX: number): number {
  return (THREE.MathUtils.clamp(rawX, 0, 1) - .5) * WIDTH
}

export function zoneLight(run: StickhandleRun, side: -1 | 1, reduced: boolean): number {
  const t = (run.time - run.lastCrossAt) / ZONE_HIGHLIGHT_MS
  if (side !== run.lastCrossSide || t >= 1) return 0
  return reduced ? .65 : 1 - t * t
}

/** Aim just over the puck. Narrow displays need a wider lens and a longer sight line. */
export function stickhandleCamera(camera: THREE.PerspectiveCamera): void {
  const aspect = Math.max(.3, camera.aspect)
  const tangent = THREE.MathUtils.clamp(.73 / aspect, .38, .82)
  const radius = 10.45 / (aspect * tangent)
  const elevation = .52
  const pitch = elevation - Math.atan(.33 * tangent)
  camera.position.set(0, Math.sin(elevation) * radius, Math.cos(elevation) * radius)
  camera.rotation.x = -pitch
  const fov = Math.atan(tangent) * 360 / Math.PI
  if (camera.fov !== fov) {
    camera.fov = fov
    camera.updateProjectionMatrix()
  }
}

// The practice markings sit under the rubber and its contact shadow. Derive
// their inner edges from the same lane thresholds used on the phone.
function paintZone(side: -1 | 1) {
  const edge = puckX(side === -1 ? laneBoundaries.leftMax : laneBoundaries.rightMin)
  const width = WIDTH / 2 - Math.abs(edge)
  const x = (edge + side * WIDTH / 2) / 2
  const outline = new Path2D('M8 8 H440 L504 72 V696 L440 760 H8 Z')
  const ink = paintTexture(512, 768, ctx => {
    // Leave a straight edge on the exact crossing threshold on each side.
    if (side < 0) { ctx.translate(512, 0); ctx.scale(-1, 1) }
    const fade = ctx.createLinearGradient(0, 0, 0, 768)
    fade.addColorStop(0, '#002e61e8')
    fade.addColorStop(.38, '#00509abf')
    fade.addColorStop(.63, '#0279b956')
    fade.addColorStop(1, '#00a3ce4a')
    ctx.fillStyle = fade
    ctx.fill(outline)
    ctx.strokeStyle = '#014d83eb'
    ctx.lineWidth = 15
    ctx.stroke(outline)
    ctx.clip(outline)
    ctx.strokeStyle = '#70edff'
    ctx.lineWidth = 8
    ctx.stroke(outline)
    ctx.fillStyle = '#c9feffc9'
    for (let i = 0; i < 15; i++) ctx.fillRect(13, 38 + i * 49, i % 3 ? 13 : 27, 6)
    ctx.save()
    ctx.transform(1, 0, -.58, 1, 0, 0)
    ctx.fillStyle = '#0049776e'
    for (let x = 420; x < 950; x += 36) ctx.fillRect(x, 722, 19, 51)
    ctx.fillStyle = '#6ce5ff4d'
    for (let x = 38; x < 512; x += 52) ctx.fillRect(x, 12, 34, 20)
    ctx.restore()
    circle(ctx, 256, 227, 154)
    ctx.fillStyle = '#011936db'
    ctx.fill()
    ctx.strokeStyle = '#92ecffaa'
    ctx.lineWidth = 5
    ctx.stroke()
    circle(ctx, 256, 227, 135)
    ctx.strokeStyle = '#4fa7d46b'
    ctx.lineWidth = 3
    ctx.stroke()
    circle(ctx, 256, 227, 192)
    ctx.setLineDash([3, 22])
    ctx.strokeStyle = '#cdfaff9c'
    ctx.lineWidth = 10
    ctx.stroke()
  })
  const region = groundPlane(width, DEPTH, ink, .017)
  region.position.set(x, .017, CENTER_Z)
  region.renderOrder = 1
  const arrow = groundPlane(2.3, 2.3, paintTexture(256, 256, ctx => {
    ctx.translate(128, 128)
    ctx.rotate(side * Math.PI / 2)
    ctx.fillStyle = 'white'
    chevrons(ctx, 0, 0, 114)
  }), .024)
  arrow.position.set(x, .024, CENTER_Z - 1.62)
  arrow.renderOrder = 3
  const bezel = groundPlane(4.12, 4.12, paintTexture(384, 384, ctx => {
    ctx.strokeStyle = '#fff'
    ctx.lineCap = 'round'
    for (let i = 0; i < 3; i++) {
      ctx.beginPath()
      ctx.lineWidth = 11
      ctx.arc(192, 192, 171, .16, 1.72)
      ctx.stroke()
      ctx.beginPath()
      ctx.lineWidth = 7
      ctx.arc(192, 192, 171, 1.85, 1.93)
      ctx.stroke()
      ctx.translate(192, 192)
      ctx.rotate(2 * Math.PI / 3)
      ctx.translate(-192, -192)
    }
  }), .026)
  bezel.position.set(x, .026, CENTER_Z - 1.62)
  bezel.renderOrder = 3
  const glow = groundPlane(width, DEPTH, paintTexture(256, 384, ctx => {
    if (side < 0) { ctx.translate(256, 0); ctx.scale(-1, 1) }
    ctx.scale(.5, .5)
    ctx.fillStyle = '#26edbd85'
    ctx.fill(outline)
    ctx.strokeStyle = '#54ffcd'
    ctx.lineWidth = 16
    ctx.stroke(outline)
  }), .021)
  glow.position.set(x, .021, CENTER_Z)
  glow.renderOrder = 2
  return { side, region, arrow, glow, bezel }
}

function centerMarks() {
  const width = puckX(laneBoundaries.rightMin) - puckX(laneBoundaries.leftMax)
  const map = paintTexture(512, 768, ctx => {
    ctx.strokeStyle = '#2a719b86'
    ctx.lineWidth = 6
    ctx.setLineDash([20, 15])
    ctx.beginPath()
    ctx.moveTo(256, 15)
    ctx.lineTo(256, 753)
    ctx.stroke()
    ctx.setLineDash([])
    ctx.lineWidth = 4
    ctx.strokeRect(0, 5, 512, 758)
    ctx.fillStyle = '#046cae7a'
    for (let i = 0; i < 16; i++) {
      const size = i % 4 ? 11 : 25
      ctx.fillRect(i * 32, 6, 4, size)
      ctx.fillRect(i * 32, 762 - size, 4, size)
    }
  })
  const center = groundPlane(width, DEPTH, map, .017)
  center.position.z = CENTER_Z
  center.renderOrder = 1
  return center
}

export class StickhandleRink {
  readonly root = new THREE.Group()
  private readonly zones = [paintZone(-1), paintZone(1)]
  private readonly puck = createPuckBody(new THREE.MeshBasicMaterial({ color: 0x36f2ff }))
  private readonly halo = puckHalo()
  private readonly stick = shootingStick(this.root)
  private readonly shadow = groundPlane(2.48, 1.9, shadowTexture(), .031)
  private readonly bladeShadow = groundPlane(3.1, .78, shadowTexture(), .032)

  private readonly cut = new CutWake(this.root)
  private readonly effects = new ParticleEffects(this.root)
  private last?: StickhandleRun
  private lastTime = 0
  private lastX = 0

  constructor(scene: THREE.Scene) {
    scene.add(this.root)
    this.root.position.z = Z
    for (const zone of this.zones) this.root.add(zone.region, zone.arrow, zone.glow, zone.bezel)
    this.root.add(centerMarks(), this.halo, this.puck, this.shadow, this.bladeShadow)
    this.puck.scale.setScalar(.433)
    this.halo.renderOrder = 4
    this.shadow.renderOrder = this.bladeShadow.renderOrder = 5
    this.bladeShadow.material.opacity = .75
  }

  update(run: StickhandleRun, rawX: number, camera: THREE.PerspectiveCamera, reduced: boolean): void {
    this.root.visible = true
    stickhandleCamera(camera)
    camera.position.z += Z
    const x = puckX(rawX)
    const dt = this.last === run ? run.time - this.lastTime : 0
    this.cut.update(x, 0, dt, reduced)
    if (reduced || dt <= 0 || dt > 100) this.effects.reset()
    else {
      const dx = x - this.lastX
      if (Math.abs(dx) > dt * .005) this.effects.spray(x, 0, dx, 0, .46)
      this.effects.update(dt, 0)
    }
    this.last = run
    this.lastTime = run.time
    this.lastX = x
    this.puck.position.set(x, PUCK_HEIGHT, 0)
    this.puck.rotation.y = reduced ? 0 : -.21 * x
    this.shadow.position.x = this.halo.position.x = x
    // Pivot the shaft toward the player's hands while the blade cups the puck.
    const angle = Math.atan2(2.9 - x, 7.5) - Math.atan2(1, 1.04)
    this.stick.position.x = x
    this.stick.rotation.y = this.bladeShadow.rotation.z = angle
    this.bladeShadow.position.set(x + .38 * Math.cos(angle) + .67 * Math.sin(angle), .032,
      .67 * Math.cos(angle) - .38 * Math.sin(angle))
    for (const { side, arrow, glow, bezel } of this.zones) {
      const next = run.side !== side
      const flash = zoneLight(run, side, reduced)
      arrow.material.color.setHex(flash ? 0x72ffda : next ? 0xffd54b : 0xcdf6ff)
      arrow.material.opacity = next ? 1 : .44 + .56 * flash
      arrow.position.x = glow.position.x + (reduced || !next ? 0 : side * .085 * Math.sin(run.time * .008))
      bezel.material.color.copy(arrow.material.color)
      bezel.material.opacity = next ? 1 : flash
      bezel.visible = next || flash > 0
      bezel.scale.setScalar(reduced || next ? 1 : 1 + .24 * (1 - flash))
      bezel.rotation.z = reduced ? 0 : side * run.time * .00125
      glow.material.opacity = flash
      glow.visible = flash > 0
    }
  }
}
