import * as THREE from 'three'
import type { GameState } from './game-state'
import type { SceneMotion } from './scene-motion'
import type { ParticleEffects } from './particle-effects'
import { PuckTrail } from './puck-trail'
import { chevrons, circle, gradient, groundPlane, paintTexture, shadowTexture } from './rink-art'

function rubberTexture(): THREE.CanvasTexture {
  const map = paintTexture(256, 64, ctx => {
    ctx.fillStyle = gradient(ctx, 0, 64, '#627d94', '#152238', '#0a1122', '#091225', '#1f3854')
    ctx.fillRect(0, 0, 256, 64)
    ctx.lineWidth = 2
    ctx.strokeStyle = '#7295ac5c'
    ctx.beginPath()
    for (let i = -64; i <= 320; i += 12) {
      ctx.moveTo(i, 0)
      ctx.lineTo(i + 64, 64)
      ctx.moveTo(i + 64, 0)
      ctx.lineTo(i, 64)
    }
    ctx.stroke()
  })
  map.wrapS = THREE.RepeatWrapping
  map.repeat.x = 4
  return map
}

function puckFace(): THREE.CanvasTexture {
  return paintTexture(256, 256, ctx => {
    ctx.fillStyle = gradient(ctx, 65, 256, '#33485d', '#08142a', '#06101f')
    ctx.fillRect(0, 0, 256, 256)
    for (const [r, color, width] of [[121,'#93acbf',3], [109,'#092342',10], [85,'#416380',2]] as const) {
      ctx.lineWidth = width
      ctx.strokeStyle = color
      circle(ctx, 128, 128, r)
      ctx.stroke()
    }
    ctx.strokeStyle = '#a4cbe3'
    ctx.lineWidth = 4
    for (let i = 0; i < 32; i++) {
      ctx.beginPath()
      ctx.arc(128, 128, 96, i * Math.PI/16, i * Math.PI/16 + .07)
      ctx.stroke()
    }
  })
}

function dialTexture(): THREE.CanvasTexture {
  return paintTexture(256, 256, ctx => {
    const glow = ctx.createRadialGradient(128, 128, 0, 128, 128, 128)
    glow.addColorStop(0, '#fff')
    glow.addColorStop(.46, '#f5ffffc0')
    glow.addColorStop(1, '#fff0')
    ctx.fillStyle = glow
    ctx.fillRect(0, 0, 256, 256)
    ctx.strokeStyle = '#fff'
    ctx.lineWidth = 4
    for (let i = 0; i < 4; i++) {
      ctx.beginPath()
      ctx.arc(128, 128, 89, i * Math.PI/2, i * Math.PI/2 + 1.21)
      ctx.stroke()
    }
    circle(ctx, 128, 128, 75)
    ctx.stroke()
  })
}

export function createPuckBody(accent: THREE.MeshBasicMaterial): THREE.Group {
  const body = new THREE.Group()
  const rubber = new THREE.Mesh(
    new THREE.CylinderGeometry(1.23, 1.23, .63, 56),
    new THREE.MeshStandardMaterial({ map: rubberTexture(), roughness: .76 }),
  )
  const bevel = new THREE.Mesh(
    new THREE.CylinderGeometry(1.11, 1.23, .12, 56),
    new THREE.MeshStandardMaterial({ color: 0x091729, metalness: .25, roughness: .42 }),
  )
  bevel.position.y = .37
  const face = new THREE.Mesh(new THREE.CircleGeometry(1.11, 56), new THREE.MeshBasicMaterial({ map: puckFace() }))
  face.position.y = .432
  face.rotation.x = -Math.PI / 2
  body.add(rubber, bevel, face)
  const emblem = groundPlane(1.12, 1.12, paintTexture(128, 128, ctx => {
    ctx.fillStyle = 'white'
    chevrons(ctx, 64, 64, 60)
  }), .445)
  emblem.material.color = accent.color
  body.add(emblem)
  for (const [radius, y] of [[1.225, -.15], [1.06, .435]]) {
    const rim = new THREE.Mesh(new THREE.TorusGeometry(radius, .043, 8, 56), accent)
    rim.rotation.x = -Math.PI / 2
    rim.position.y = y
    body.add(rim)
  }
  return body
}

export class AvatarView {
  private readonly root = new THREE.Group()
  private readonly accent = new THREE.MeshBasicMaterial({ color: 0x2df6ff })
  private readonly body = createPuckBody(this.accent)
  private readonly dial = groundPlane(5.7, 5.7, dialTexture(), .067)
  private readonly trail: PuckTrail
  private readonly shield = new THREE.Mesh(
    new THREE.SphereGeometry(2, 36, 18, 0, Math.PI * 2, 0, Math.PI / 2),
    new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      vertexShader: `
        varying float rim;
        void main() {
          vec4 pos = modelViewMatrix * vec4(position, 1.);
          rim = 1. - max(0., dot(normalize(normalMatrix * normal), normalize(-pos.xyz)));
          gl_Position = projectionMatrix * pos;
        }`,
      fragmentShader: `
        varying float rim;
        void main() {
          gl_FragColor = vec4(1., .59, .04, .07 + pow(rim, 3.) * .9);
          #include <colorspace_fragment>
        }`,
    }),
  )
  private prevX = 0
  private bank = 0
  private lastHit = -Infinity
  private deking = false

  constructor(scene: THREE.Object3D, private readonly rinkWidth: number, private readonly z: number) {
    this.trail = new PuckTrail(scene, z)
    this.root.position.z = z
    this.root.add(this.body, this.dial, this.shield)
    const shadow = groundPlane(5.5, 4.8, shadowTexture(), .06)
    shadow.position.z = .28
    shadow.renderOrder = 2
    this.dial.renderOrder = 3
    this.dial.material.color = this.accent.color
    this.root.add(shadow)
    scene.add(this.root)
  }

  reset(state: GameState, distance: number): void {
    this.bank = 0
    this.prevX = (state.avatarX - .5) * this.rinkWidth
    this.deking = false
    this.lastHit = -Infinity
    this.trail.reset(this.prevX, distance)
  }

  update(state: GameState, dt: number, motion: SceneMotion, effects: ParticleEffects, reduced: boolean): void {
    const x = (state.avatarX - .5) * this.rinkWidth
    const dx = x - this.prevX
    const deke = state.isDekeInvincible
    const time = reduced ? 0 : motion.time
    const hit = state.now - state.lastHitTime < 230
    this.root.position.x = x
    const lean = THREE.MathUtils.clamp(-dx * 3.2 / Math.max(dt, 1), -.19, .19)
    this.bank = reduced ? 0 : this.bank + (lean - this.bank) * (1 - Math.exp(-dt / 66))
    this.body.rotation.z = this.bank
    this.body.position.y = .37 + 1.21 * Math.abs(Math.sin(this.bank))
    this.dial.rotation.z = time * .0016
    this.dial.material.opacity = deke ? 1 : .79 + .13 * Math.sin(time / 331)
    this.dial.scale.setScalar(deke ? 1.36 : 1)
    this.accent.color.setHex(deke ? 0xffbd11 : hit ? 0xff451e : state.stickhandlingActive ? 0x52ff90 : 0x21f3ff)
    this.shield.visible = deke
    this.shield.scale.setScalar(1 + Math.sin(time / 78) * .045)

    if (!reduced) {
      this.trail.update(x, motion.distance, motion.boost)
      effects.spray(x, this.z, dx, motion.travel)
      if (state.lastHitTime > this.lastHit) effects.burst('hit', x, 1, this.z)
      if (deke && !this.deking) effects.burst('deke', x, .8, this.z)
    } else {
      this.trail.reset(x, motion.distance)
    }
    this.prevX = x
    this.deking = deke
    this.lastHit = state.lastHitTime
  }
}
