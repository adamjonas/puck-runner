import * as THREE from 'three'
import { groundPlane, paintTexture } from './rink-art'

/** A pair of skate-like scratches trailing a fast lateral cut on the ice.
 * Only the graphic eases out. The live puck always keeps its exact position. */
export class CutWake {
  private previousX = 0
  private length = 0
  private readonly line = groundPlane(1, 1.3, paintTexture(256, 64, ctx => {
    const streak = ctx.createLinearGradient(0, 0, 256, 0)
    streak.addColorStop(0, '#0876ab00')
    streak.addColorStop(.58, '#0791b9bd')
    streak.addColorStop(1, '#04f5ff')
    ctx.fillStyle = streak
    ctx.beginPath()
    ctx.moveTo(0, 32)
    ctx.lineTo(256, 6)
    ctx.lineTo(256, 58)
    ctx.fill()
    ctx.lineCap = 'round'
    for (const [y, length] of [[10, 220], [17, 155], [47, 120], [54, 246]]) {
      ctx.beginPath()
      ctx.moveTo(256 - length, 32 + (y - 32) * .22)
      ctx.lineTo(256, y)
      ctx.lineWidth = 2.5
      ctx.strokeStyle = '#f4ffffe0'
      ctx.stroke()
    }
  }), .029)

  constructor(parent: THREE.Group) {
    this.line.renderOrder = 3
    this.line.material.side = THREE.DoubleSide
    parent.add(this.line)
  }

  update(x: number, z: number, dt: number, disabled: boolean): void {
    const dx = x - this.previousX
    this.previousX = x
    if (disabled || dt <= 0 || dt > 100) this.length = 0
    else {
      const speed = Math.abs(dx) / dt
      const drive = Math.min(4, Math.max(0, speed - .005) * 74)
      const coast = this.length * Math.exp(-dt / 94)
      this.length = drive && (dx * coast < 0 || drive > Math.abs(coast)) ? Math.sign(dx) * drive : coast
    }
    const line = this.line
    line.visible = Math.abs(this.length) > .12
    if (!line.visible) return
    line.position.set(x - this.length / 2, .029, z)
    line.scale.x = this.length
    line.material.opacity = Math.min(.85, Math.abs(this.length) * .42)
  }
}
