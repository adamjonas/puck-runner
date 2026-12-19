import * as THREE from 'three'
import { laneBoundaries } from '@shared/tracker-config.json'
import { createPuckBody } from './avatar-view'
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
  const ink = paintTexture(512, 768, ctx => {
    const fade = ctx.createLinearGradient(0, 0, 0, 768)
    fade.addColorStop(0, '#014a91be')
    fade.addColorStop(.53, '#0289cc64')
    fade.addColorStop(1, '#0672b72a')
    ctx.fillStyle = fade
    ctx.fillRect(0, 0, 512, 768)
    ctx.strokeStyle = '#026799d9'
    ctx.lineWidth = 11
    ctx.strokeRect(6, 6, 500, 756)
    ctx.strokeStyle = '#d4fcffcc'
    ctx.lineWidth = 3
    ctx.strokeRect(16, 16, 480, 736)
    ctx.fillStyle = '#003869a6'
    for (let i = 0; i < 15; i++) ctx.fillRect(side === -1 ? 466 : 20, 35 + i * 49, 26, 6)
    ctx.strokeStyle = '#96e5ffb0'
    ctx.lineWidth = 5
    circle(ctx, 256, 227, 156)
    ctx.stroke()
    ctx.lineWidth = 12
    for (const a of [0, Math.PI]) {
      ctx.beginPath()
      ctx.arc(256, 227, 172, a - .48, a + .48)
      ctx.stroke()
    }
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
  const glow = groundPlane(width, DEPTH, paintTexture(128, 256, ctx => {
    ctx.fillStyle = '#26edbd85'
    ctx.fillRect(0, 0, 128, 256)
    ctx.strokeStyle = '#54ffcd'
    ctx.lineWidth = 10
    ctx.strokeRect(4, 4, 120, 248)
    ctx.strokeStyle = '#f8fffb'
    ctx.lineWidth = 2
    ctx.strokeRect(9, 9, 110, 238)
  }), .021)
  glow.position.set(x, .021, CENTER_Z)
  glow.renderOrder = 2
  return { side, region, arrow, glow }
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

  constructor(scene: THREE.Scene) {
    scene.add(this.root)
    this.root.position.z = Z
    for (const zone of this.zones) this.root.add(zone.region, zone.arrow, zone.glow)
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
    this.puck.position.set(x, PUCK_HEIGHT, 0)
    this.puck.rotation.y = reduced ? 0 : -.21 * x
    this.shadow.position.x = this.halo.position.x = x
    // Pivot the shaft toward the player's hands while the blade cups the puck.
    const angle = Math.atan2(2.9 - x, 7.5) - Math.atan2(1, 1.04)
    this.stick.position.x = x
    this.stick.rotation.y = this.bladeShadow.rotation.z = angle
    this.bladeShadow.position.set(x + .38 * Math.cos(angle) + .67 * Math.sin(angle), .032,
      .67 * Math.cos(angle) - .38 * Math.sin(angle))
    for (const { side, arrow, glow } of this.zones) {
      const next = run.side !== side
      arrow.material.color.setHex(next ? 0xffd54b : 0xcdf6ff)
      arrow.material.opacity = next ? 1 : .44
      arrow.position.x = glow.position.x + (reduced || !next ? 0 : side * .14 * Math.sin(run.time * .008))
      glow.material.opacity = zoneLight(run, side, reduced)
      glow.visible = glow.material.opacity > 0
    }
  }
}
