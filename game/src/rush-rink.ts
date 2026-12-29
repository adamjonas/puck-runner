import * as THREE from 'three'
import type { Lane } from '@shared/protocol'
import { createPuckBody } from './avatar-view'
import { CutWake } from './cut-wake'
import { type DefenderRush, ZONES } from './defender-rush'
import { FaceDeck } from './face-deck'
import { faceTextures } from './face-library'
import { ParticleEffects } from './particle-effects'
import { PUCK_HEIGHT } from './penalty-motion'
import { puckHalo, shootingStick } from './penalty-rink'
import { circle, groundPlane, paintTexture, shadowTexture } from './rink-art'
import { RushDefender } from './rush-defender'
import { CONTACT_Z, defenderPosition, EDGES, rushCamera, rushX, zoneCenter } from './rush-motion'

const DANGER = 0xff2b48, SAFE = 0x00f8a3, GOLD = 0xffc222

function mark(symbol: 'dodge' | 'blocked' | 'target' | 'arrow') {
  return groundPlane(1.88, 1.88, paintTexture(192, 192, ctx => {
    ctx.fillStyle = '#021931'
    circle(ctx, 96, 96, 94)
    ctx.fill()
    ctx.lineWidth = 7
    ctx.strokeStyle = 'white'
    circle(ctx, 96, 96, 82)
    ctx.stroke()
    ctx.lineJoin = ctx.lineCap = 'round'
    ctx.lineWidth = 15
    if (symbol === 'target') {
      circle(ctx, 96, 96, 46)
      ctx.stroke()
      ctx.fillStyle = 'white'
      circle(ctx, 96, 96, 19)
      ctx.fill()
    } else {
      const path = symbol === 'blocked' ? 'M62 62L130 130M62 130L130 62'
        : symbol === 'arrow' ? 'M46 96H145M102 53L145 96L102 139' : 'M49 98L80 127L143 64'
      ctx.stroke(new Path2D(path))
    }
  }), .027)
}

function zone(lane: Lane, root: THREE.Group) {
  const [left, right] = EDGES[lane]
  const x = zoneCenter(lane)
  const ice = groundPlane(right - left - .08, 6.4, paintTexture(384, 512, ctx => {
    const color = ctx.createLinearGradient(0, 0, 0, 512)
    color.addColorStop(0, '#ffffffbb')
    color.addColorStop(.65, '#ffffff43')
    color.addColorStop(1, '#ffffff85')
    ctx.fillStyle = color
    ctx.fillRect(0, 0, 384, 512)
    ctx.strokeStyle = '#081e46bf'
    ctx.lineWidth = 18
    ctx.strokeRect(0, 0, 384, 512)
    ctx.strokeStyle = 'white'
    ctx.lineWidth = 6
    ctx.strokeRect(7, 7, 370, 498)
    ctx.fillStyle = '#09203794'
    ctx.transform(1, 0, -.59, 1, 0, 0)
    for (let n = 0; n < 16; n++) ctx.fillRect(310 + 23 * n, 480, 12, 22)
  }), .018)
  ice.position.set(x, .018, -1.05)
  ice.renderOrder = 1
  const icons = { dodge: mark('dodge'), blocked: mark('blocked'), target: mark('target'), arrow: mark('arrow') }
  for (const icon of Object.values(icons)) {
    icon.position.set(x, .027, -2.79)
    icon.renderOrder = 2
    root.add(icon)
  }
  root.add(ice)
  return { lane, ice, icons }
}

function path(root: THREE.Group) {
  const line = groundPlane(1.38, 1, paintTexture(128, 1024, ctx => {
    const light = ctx.createLinearGradient(0, 0, 128, 0)
    light.addColorStop(0, '#ffffff00')
    light.addColorStop(.5, '#ffffff70')
    light.addColorStop(1, '#ffffff00')
    ctx.fillStyle = light
    ctx.fillRect(0, 0, 128, 1024)
    ctx.strokeStyle = '#fff'
    ctx.lineWidth = 14
    for (let i = 0; i < 9; i++) {
      ctx.beginPath()
      ctx.moveTo(24, 37 + i * 112)
      ctx.lineTo(64, 53 + i * 112)
      ctx.lineTo(104, 37 + i * 112)
      ctx.stroke()
    }
  }), .015)
  root.add(line)
  return line
}

export class RushRink {
  readonly root = new THREE.Group()
  private readonly defenders = [0, 1].map(() => ({ skater: new RushDefender(this.root), path: path(this.root) }))
  private readonly zones = ZONES.map(lane => zone(lane, this.root))
  private readonly faces = new FaceDeck(faceTextures)
  private faced?: DefenderRush['threats']
  private readonly accent = new THREE.MeshBasicMaterial({ color: 0x26efff })
  private readonly puck = createPuckBody(this.accent)
  private readonly stick = shootingStick(this.root)
  private readonly halo = puckHalo()
  private readonly shadow = groundPlane(2.86, 2.6, shadowTexture(), .032)
  private readonly bladeShadow = groundPlane(3.2, .8, shadowTexture(), .033)
  private readonly effects = new ParticleEffects(this.root)
  private readonly wake = new CutWake(this.root)
  private last?: DefenderRush
  private lastTime = 0
  private lastResults = 0

  constructor(scene: THREE.Scene) {
    scene.add(this.root)
    this.root.add(this.puck, this.halo, this.shadow, this.bladeShadow)
    this.puck.scale.setScalar(.48)
    this.halo.scale.setScalar(1.17)
    this.halo.renderOrder = 4
    this.bladeShadow.renderOrder = this.shadow.renderOrder = 5
  }

  update(run: DefenderRush, rawX: number, camera: THREE.PerspectiveCamera, reduced: boolean): void {
    rushCamera(camera)
    const dt = run === this.last ? run.time - this.lastTime : 0
    const result = run.phase === 'result'
    const clear = result ? run.results.at(-1) : run.ready
    const progress = result ? 1 : run.phaseMs / run.approachMs
    const strideRate = 1 + run.rampProgress
    const x = run.tracked ? rushX(rawX) : zoneCenter(run.lane)
    const dx = x - this.puck.position.x
    const angle = Math.atan2(3.6 - x, 8.3) - Math.atan2(1, 1.04)
    this.puck.position.set(x, PUCK_HEIGHT * 1.1, 0)
    this.puck.rotation.y = reduced ? 0 : -.189 * x
    this.shadow.position.x = this.halo.position.x = this.stick.position.x = x
    this.stick.rotation.y = this.bladeShadow.rotation.z = angle
    this.bladeShadow.position.set(x + .38 * Math.cos(angle) + .67 * Math.sin(angle), .033,
      .67 * Math.cos(angle) - .38 * Math.sin(angle))
    this.accent.color.setHex(result ? clear ? SAFE : DANGER : 0x2beeff)
    this.halo.material.color.setHex(result ? clear ? SAFE : DANGER : 0xffffff)
    this.wake.update(x, 0, dt, reduced)
    const animate = !reduced && dt > 0 && dt <= 150
    if (!animate) this.effects.reset()
    else {
      if (Math.abs(dx) > dt * .005) this.effects.spray(x, 0, dx, 0, .5)
      if (run.results.length > this.lastResults) this.effects.burst(clear ? 'coin' : 'hit', x, .38, 0)
    }
    this.last = run
    this.lastTime = run.time
    this.lastResults = run.results.length

    const deke = run.deke && !clear ? run.deke : null
    const visible = run.phase === 'attack' || result
    for (const { lane, ice, icons } of this.zones) {
      // The brighter gold zone is next. The unused zone stays neutral so
      // crossing center between left and right doesn't look like a foul.
      let color = 0x168fc8
      let opacity = .54
      let symbol: keyof typeof icons | null = null
      if (deke) {
        if (deke.pair.includes(lane)) {
          const target = !deke.next || deke.next === lane
          color = GOLD
          opacity = target ? 1 : .56
          symbol = target ? 'target' : 'arrow'
          icons.arrow.rotation.z = lane === deke.pair[0] ? 0 : Math.PI
        } else opacity = .27
      } else if (visible) {
        const danger = run.blocked(lane)
        color = danger ? DANGER : SAFE
        opacity = lane === run.lane ? 1 : .77
        symbol = danger ? 'blocked' : 'dodge'
      }
      ice.material.color.setHex(color)
      ice.material.opacity = opacity
      for (const key in icons) icons[key as keyof typeof icons].visible = key === symbol
      if (symbol) {
        const icon = icons[symbol]
        icon.material.color.setHex(color)
        const pulse = reduced || result ? 0 : Math.sin(run.time * .011)
        icon.scale.setScalar(symbol === 'target' ? 1.26 + .11 * pulse : 1 + .057 * pulse)
      }
    }

    // Each wave sends out new defenders, so each wave gets new faces.
    if (run.threats !== this.faced && run.threats.length) {
      this.faced = run.threats
      const faces = this.faces.deal(run.threats.length)
      run.threats.forEach((_, i) => this.defenders[i].skater.wear(faces.length ? faces[i % faces.length] : null))
    }
    this.defenders.forEach(({ skater, path }, index) => {
      const threat = run.threats[index]
      if (!threat) {
        skater.root.visible = path.visible = false
        return
      }
      const pose = defenderPosition(threat, progress, run.time)
      const turn = threat.turn
      const sinceCut = turn ? run.time - turn.at - turn.ms : Infinity
      // Leave a few frames clear before the next pair appears, even in the shortest breaks.
      const exitMs = Math.min(720, run.duration - 50)
      const exit = result && !reduced ? THREE.MathUtils.smoothstep(Math.min(run.phaseMs, sinceCut), 0, exitMs) : 0
      const target = zoneCenter(threat.lane)
      // Keep the stick in the same hand through a turn. Skate past in the
      // unused zone instead of peeling back across the puck.
      const side = Math.sign(run.deke ? zoneCenter(run.origin) : target) || Math.sign(threat.from)
      const glide = clear ? exit : 0
      const peel = turn ? 0 : side * glide
      if (animate && turn && sinceCut < 0 && run.time - dt >= turn.at) {
        this.effects.spray(pose.x, pose.z, pose.x - skater.root.position.x, 0)
      }
      skater.root.visible = exit < 1
      skater.root.position.set(pose.x + 6 * peel, 0, pose.z + 8 * glide)
      skater.root.rotation.y = pose.yaw + .91 * peel
      skater.root.scale.x = side
      skater.pose(run.time * strideRate + index * 342, progress, Math.max(exit, pose.pullback), reduced)
      const length = Math.hypot(target - pose.x, CONTACT_Z - pose.z)
      path.visible = (!result || sinceCut < 0) && length > 1.44
      if (path.visible) {
        path.position.set((pose.x + target) / 2, .015, (pose.z + CONTACT_Z) / 2)
        path.scale.y = length
        path.rotation.z = Math.atan2(target - pose.x, CONTACT_Z - pose.z)
        path.material.color.setHex(deke ? GOLD : DANGER)
      }
    })
    if (animate) this.effects.update(dt, 0)
  }
}
