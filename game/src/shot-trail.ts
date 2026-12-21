import * as THREE from 'three'
import { flightPoint, meshImpact } from './penalty-motion'
import type { PenaltySeries } from './penalty-series'
import { gradient, paintTexture } from './rink-art'

const SEGMENTS = 8
const LIFETIME = 108

/** Sample the same arc as the shot. The head stops at the first surface it hits
 * while the tail catches up, including the flight beyond the goal line. */
export class ShotTrail {
  readonly mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 1, SEGMENTS),
    new THREE.MeshBasicMaterial({
      map: paintTexture(96, 128, ctx => {
        ctx.fillStyle = gradient(ctx, 96, 0, '#0fcfff00', '#008acc99', '#33edff', '#faffff',
          '#33edff', '#008acc99', '#0fcfff00')
        ctx.fillRect(0, 0, 96, 128)
        ctx.globalCompositeOperation = 'destination-in'
        ctx.fillStyle = gradient(ctx, 0, 128, '#fff', '#ffffffca', '#ffffff64', '#fff0')
        ctx.fillRect(0, 0, 96, 128)
      }),
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
    }))

  constructor() {
    this.mesh.frustumCulled = false
    this.mesh.material.forceSinglePass = true
    const { position } = this.mesh.geometry.attributes
    if (position instanceof THREE.BufferAttribute) position.setUsage(THREE.DynamicDrawUsage)
  }

  update(series: PenaltySeries, reduced: boolean): void {
    const { shot, phase, phaseMs, flightMs } = series
    this.mesh.visible = false
    if (!shot || reduced || (phase !== 'flight' && phase !== 'result')) return
    const ms = phase === 'flight' ? phaseMs : (shot.goal ? flightMs : shot.contactMs) + phaseMs
    const contact = shot.goal ? flightMs * (1 + meshImpact(shot).travel) : shot.contactMs
    const head = Math.min(ms, contact)
    const tail = Math.max(0, ms - LIFETIME)
    if (tail >= head) return
    this.mesh.visible = true
    this.mesh.material.opacity = .91 * (1 - (ms - head) / LIFETIME)
    const p = this.mesh.geometry.attributes.position
    const angle = Math.atan2(shot.targetX - shot.originX, shot.originZ)
    const dx = Math.cos(angle), dz = Math.sin(angle)
    for (let i = 0; i <= SEGMENTS; i++) {
      const fraction = i / SEGMENTS
      const { x, y, z } = flightPoint(shot, (head - fraction * (head - tail)) / flightMs)
      const width = .44 * (1 - .92 * fraction)
      p.setXYZ(2 * i, x - dx * width, y, z - dz * width)
      p.setXYZ(2 * i + 1, x + dx * width, y, z + dz * width)
    }
    p.needsUpdate = true
  }
}
