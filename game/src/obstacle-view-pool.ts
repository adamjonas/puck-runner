import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { HIT_THRESHOLD, MOVING_HIT_HALF_WIDTH, PLAYER_Y } from './collision-geometry'
import { FaceDeck } from './face-deck'
import { faceTextures } from './face-library'
import type { Obstacle } from './game-state'
import { RushDefender } from './rush-defender'

import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { gradient, groundPlane, paintTexture } from './rink-art'
import { beaconMaterial, dressResurfacer } from './resurfacer-art'

type ObstacleType = Obstacle['type']

interface ObstacleViewPoolOptions {
  scene: THREE.Object3D
  rinkWidth: number
  farZ: number
  nearZ: number
  laneX: Record<string, number>
  maxObstacles: number
}


interface PoolItem {
  root: THREE.Group
  marker: THREE.Mesh
  models: Map<ObstacleType, THREE.Group>
  passedAt: number
  /** The skater, in a slot that has shown a defender. Unlike the other models it moves, so it is not a clone. */
  defender?: RushDefender
  /** How far down the rink this slot's defender was last drawn, or -1 with none on the ice. */
  skatedTo: number
}

/** A defender next to the puck, against its size in Defender Rush. */
const DEFENDER_SIZE = 1.3

/** Share geometry, materials and textures. A slot only attaches models it has used. */
export class ObstacleViewPool {
  private readonly beacon = beaconMaterial()
  private readonly slots: PoolItem[] = []
  private readonly templates = new Map<ObstacleType, THREE.Group>()
  private readonly faces = new FaceDeck(faceTextures)
  private readonly warning = new THREE.MeshBasicMaterial({
    map: warningTexture(), transparent: true, depthWrite: false,
  })

  constructor(private readonly options: ObstacleViewPoolOptions) {
    const { scene, rinkWidth, maxObstacles, nearZ, farZ } = options
    const width = rinkWidth * .28
    const footprint = new THREE.PlaneGeometry(width, (nearZ - farZ) * HIT_THRESHOLD * 2)
    this.templates.set('boards', barrier(width, false))
    this.templates.set('gate', barrier(width, true))
    this.templates.set('snow', snowBank(width))
    this.templates.set('zamboni', createZamboniObstacleGroup(width))
    this.templates.set('crack', fracturedIce(width))

    for (let i = 0; i < maxObstacles * 2; i++) {
      const root = new THREE.Group()
      const marker = new THREE.Mesh(footprint, this.warning)
      marker.rotation.x = -Math.PI / 2
      marker.position.y = .017
      root.add(marker)
      root.visible = false
      scene.add(root)
      this.slots.push({ root, marker, models: new Map(), passedAt: -1, skatedTo: -1 })
    }
  }

  loadAsset(type: ObstacleType, path: string, width: number): void {
    new GLTFLoader().load(path, ({ scene }) => {
      if (type === 'zamboni') dressResurfacer(scene)
      const model = normalizeAssetTemplate(scene, width)
      const template = batchStaticMeshes(model)
      if (type === 'zamboni') {
        const glow = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 2.4), this.beacon)
        glow.rotation.x = -.55
        glow.position.set(0, new THREE.Box3().setFromObject(model).max.y, 0)
        template.add(glow)
      }
      this.templates.set(type, template)
      for (const { root, models } of this.slots) {
        const fallback = models.get(type)
        if (fallback) root.remove(fallback)
        models.delete(type)
      }
    }, undefined, error => console.warn(`[Renderer] Falling back to procedural ${type}:`, error))
  }

  reset(): void {
    for (const slot of this.slots) {
      slot.root.visible = false
      slot.passedAt = slot.skatedTo = -1
    }
  }

  update(obstacles: Obstacle[], time: number, reduced: boolean): void {
    const { maxObstacles, rinkWidth, laneX, farZ, nearZ } = this.options
    this.warning.opacity = reduced ? 1 : .94 + Math.sin(time * .006) * .06
    this.beacon.opacity = reduced ? .62 : .62 + .34 * Math.cos(time / 158)
    for (let i = 0; i < maxObstacles; i++) {
      const obstacle = obstacles[i]
      const main = this.slots[i * 2], other = this.slots[i * 2 + 1]
      if (!obstacle?.active) {
        main.root.visible = other.root.visible = false
        main.passedAt = other.passedAt = main.skatedTo = other.skatedTo = -1
        continue
      }
      const z = farZ + obstacle.y * (nearZ - farZ)
      const x = obstacle.moving ? (obstacle.movingX - .5) * rinkWidth : laneX[obstacle.lane]
      this.place(main, obstacle, x, z, time, reduced)
      if (obstacle.secondLane) this.place(other, obstacle, laneX[obstacle.secondLane], z, time, reduced)
      else { other.root.visible = false; other.passedAt = -1 }
    }
  }

  private place(slot: PoolItem, obstacle: Obstacle, x: number, z: number, time: number, reduced: boolean): void {
    const { root, models, marker } = slot
    if (!obstacle.passed) slot.passedAt = -1
    else if (slot.passedAt < 0) slot.passedAt = time
    // Once the collision has resolved, clear the warning and collapse the
    // obstacle before it can cover the puck or suggest a second hit.
    const t = slot.passedAt < 0 ? 0 : reduced ? 1 : Math.min(1, (time - slot.passedAt) / 180)
    root.visible = t < 1
    if (!root.visible) return
    root.position.set(x, 0, z)
    root.scale.set(1 - t * t, (1 - t) ** 2, 1 - t * t)
    marker.visible = !obstacle.passed
    marker.scale.x = obstacle.moving ? MOVING_HIT_HALF_WIDTH * 2 / .28 : 1

    if (obstacle.type === 'defender') this.skate(slot, obstacle, time, reduced)
    else {
      slot.skatedTo = -1
      if (!models.has(obstacle.type)) {
        const view = this.templates.get(obstacle.type)!.clone()
        root.add(view)
        models.set(obstacle.type, view)
      }
    }
    for (const [type, model] of models) {
      model.visible = type === obstacle.type
      model.rotation.y = obstacle.moving && !reduced ? .36 * Math.sign(obstacle.movingTargetX - obstacle.movingX) : 0
    }
  }

  /** A defender from Defender Rush, striding up the lane and reaching for the puck as they arrive. */
  private skate(slot: PoolItem, obstacle: Obstacle, time: number, reduced: boolean): void {
    if (!slot.defender) {
      slot.defender = new RushDefender(slot.root)
      slot.defender.root.scale.setScalar(DEFENDER_SIZE)
      slot.models.set('defender', slot.defender.root)
    }
    // Someone new has come out when the slot had no defender, or its obstacle has started again from the far end.
    if (slot.skatedTo < 0 || obstacle.y < slot.skatedTo) {
      const onIce = this.slots.flatMap(other => other !== slot && other.skatedTo >= 0 ? other.defender?.wearing ?? [] : [])
      slot.defender.wear(this.faces.deal(1, onIce)[0] ?? null)
    }
    slot.skatedTo = obstacle.y
    slot.defender.pose(time + this.slots.indexOf(slot) * 171, Math.min(1, obstacle.y / PLAYER_Y), 0, reduced)
  }
}

// Both original GLBs are rigid. Combine parts that share the same material
// before cloning them, keeping the authored shading, windows and beacon.
function batchStaticMeshes(model: THREE.Object3D): THREE.Group {
  model.updateMatrixWorld()
  const batches = new Map<THREE.Material, THREE.BufferGeometry[]>()
  model.traverse(node => {
    if (!(node instanceof THREE.Mesh) || Array.isArray(node.material)) return
    const geometry = node.geometry.clone().applyMatrix4(node.matrixWorld)
    const copies = batches.get(node.material) ?? []
    copies.push(geometry)
    batches.set(node.material, copies)
  })
  const group = new THREE.Group()
  for (const [material, geometries] of batches) {
    const merged = mergeGeometries(geometries)
    if (merged) group.add(new THREE.Mesh(merged, material))
    else for (const part of geometries) group.add(new THREE.Mesh(part, material))
  }
  return group
}

function normalizeAssetTemplate(template: THREE.Object3D, targetWidth: number): THREE.Object3D {
  const normalized = template.clone(true)
  const bounds = new THREE.Box3().setFromObject(normalized)
  const size = new THREE.Vector3()
  const center = new THREE.Vector3()
  bounds.getSize(size)
  bounds.getCenter(center)

  const scale = size.x > 0 ? targetWidth / size.x : 1
  normalized.scale.setScalar(scale)
  normalized.position.set(-center.x * scale, -bounds.min.y * scale, -center.z * scale)

  return normalized
}

function createZamboniObstacleGroup(laneW: number): THREE.Group {
  const zamboniGroup = new THREE.Group()
  const zWhite = new THREE.MeshStandardMaterial({ color: 0xf6f8fb, roughness: 0.35, metalness: 0.22 })
  const zBlue = new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.45, metalness: 0.18 })
  const zDark = new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.7, metalness: 0.1 })
  const zMetal = new THREE.MeshStandardMaterial({ color: 0xa7b4c3, roughness: 0.3, metalness: 0.7 })
  const zRubber = new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.95, metalness: 0.02 })
  const zGlass = new THREE.MeshStandardMaterial({
    color: 0x8fd3ff,
    roughness: 0.05,
    metalness: 0.08,
    transparent: true,
    opacity: 0.38,
  })
  const zLight = new THREE.MeshStandardMaterial({ color: 0xfff4c2, emissive: 0xffd76a, emissiveIntensity: 0.9 })
  const zBeacon = new THREE.MeshStandardMaterial({ color: 0xf59e0b, emissive: 0xf59e0b, emissiveIntensity: 0.9 })

  const chassis = new THREE.Mesh(new THREE.BoxGeometry(laneW * 0.82, 0.38, 3.05), zBlue)
  chassis.position.y = 0.34
  chassis.castShadow = true
  zamboniGroup.add(chassis)

  const body = new THREE.Mesh(new THREE.BoxGeometry(laneW * 0.72, 1.15, 2.2), zWhite)
  body.position.set(0, 0.98, 0.18)
  body.castShadow = true
  zamboniGroup.add(body)

  const frontCowling = new THREE.Mesh(new THREE.BoxGeometry(laneW * 0.64, 0.72, 0.92), zWhite)
  frontCowling.position.set(0, 0.86, -1.12)
  frontCowling.rotation.x = 0.08
  frontCowling.castShadow = true
  zamboniGroup.add(frontCowling)

  const roof = new THREE.Mesh(new THREE.BoxGeometry(laneW * 0.58, 0.14, 1.4), zDark)
  roof.position.set(0, 2.18, -0.28)
  roof.castShadow = true
  zamboniGroup.add(roof)

  const cabBack = new THREE.Mesh(new THREE.BoxGeometry(laneW * 0.5, 0.8, 1.02), zWhite)
  cabBack.position.set(0, 1.78, -0.25)
  cabBack.castShadow = true
  zamboniGroup.add(cabBack)

  const windshield = new THREE.Mesh(new THREE.PlaneGeometry(laneW * 0.46, 0.62), zGlass)
  windshield.position.set(0, 1.86, -0.82)
  windshield.rotation.x = -0.22
  zamboniGroup.add(windshield)

  for (const side of [-1, 1]) {
    const sideWindow = new THREE.Mesh(new THREE.PlaneGeometry(0.72, 0.48), zGlass)
    sideWindow.position.set(side * laneW * 0.26, 1.82, -0.22)
    sideWindow.rotation.y = side * Math.PI / 2
    zamboniGroup.add(sideWindow)

    const sideStripe = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.22, 2.08), zBlue)
    sideStripe.position.set(side * laneW * 0.37, 0.86, 0.12)
    sideStripe.castShadow = true
    zamboniGroup.add(sideStripe)

    const fenderFront = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.26, 0.72), zBlue)
    fenderFront.position.set(side * laneW * 0.28, 0.62, -0.86)
    fenderFront.castShadow = true
    zamboniGroup.add(fenderFront)

    const fenderRear = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.26, 0.72), zBlue)
    fenderRear.position.set(side * laneW * 0.28, 0.62, 0.92)
    fenderRear.castShadow = true
    zamboniGroup.add(fenderRear)
  }

  const wheelGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.22, 18)
  const hubGeo = new THREE.CylinderGeometry(0.14, 0.14, 0.24, 12)
  for (const [wx, wz] of [[-laneW * 0.28, -0.86], [laneW * 0.28, -0.86], [-laneW * 0.28, 0.92], [laneW * 0.28, 0.92]] as const) {
    const wheel = new THREE.Mesh(wheelGeo, zRubber)
    wheel.rotation.z = Math.PI / 2
    wheel.position.set(wx, 0.3, wz)
    wheel.castShadow = true
    zamboniGroup.add(wheel)

    const hub = new THREE.Mesh(hubGeo, zMetal)
    hub.rotation.z = Math.PI / 2
    hub.position.set(wx, 0.3, wz)
    zamboniGroup.add(hub)
  }

  const bumper = new THREE.Mesh(new THREE.BoxGeometry(laneW * 0.7, 0.12, 0.22), zMetal)
  bumper.position.set(0, 0.22, -1.5)
  bumper.castShadow = true
  zamboniGroup.add(bumper)

  const blade = new THREE.Mesh(new THREE.BoxGeometry(laneW * 0.76, 0.08, 0.34), zDark)
  blade.position.set(0, 0.08, -1.68)
  blade.castShadow = true
  zamboniGroup.add(blade)

  const conditioner = new THREE.Mesh(new THREE.BoxGeometry(laneW * 0.56, 0.34, 0.56), zMetal)
  conditioner.position.set(0, 0.28, 1.52)
  conditioner.castShadow = true
  zamboniGroup.add(conditioner)

  const squeegee = new THREE.Mesh(new THREE.BoxGeometry(laneW * 0.64, 0.06, 0.18), zDark)
  squeegee.position.set(0, 0.06, 1.86)
  zamboniGroup.add(squeegee)

  for (const side of [-1, 1]) {
    const headlight = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), zLight)
    headlight.position.set(side * laneW * 0.2, 0.84, -1.55)
    zamboniGroup.add(headlight)
  }

  const beaconBase = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.08, 10), zDark)
  beaconBase.position.set(0, 2.28, 0.12)
  zamboniGroup.add(beaconBase)

  const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.14, 10), zBeacon)
  beacon.position.set(0, 2.38, 0.12)
  zamboniGroup.add(beacon)

  return zamboniGroup
}
function warningTexture(): THREE.CanvasTexture {
  return paintTexture(256, 256, ctx => {
    ctx.fillStyle = gradient(ctx, 0, 256, '#ff541f00', '#ee5b1719', '#ff391641')
    ctx.fillRect(0, 0, 256, 256)
    ctx.save()
    ctx.translate(128, 134)
    ctx.scale(1, .56)
    const shadow = ctx.createRadialGradient(0, 0, 0, 0, 0, 142)
    shadow.addColorStop(0, '#0c1d44cd')
    shadow.addColorStop(.55, '#1d3659a3')
    shadow.addColorStop(1, '#15335500')
    ctx.fillStyle = shadow
    ctx.fillRect(-142, -142, 284, 284)
    ctx.restore()
    ctx.fillStyle = '#fc4316'
    ctx.fillRect(0, 0, 4, 256)
    ctx.fillRect(252, 0, 4, 256)
    ctx.fillRect(0, 0, 256, 4)
    ctx.fillRect(0, 241, 256, 15)
    ctx.fillStyle = '#fff4da'
    ctx.fillRect(0, 239, 256, 2)
    ctx.transform(1, 0, -.65, 1, 0, 0)
    for (let x = 146; x < 430; x += 25) ctx.fillRect(x, 241, 11, 15)
  })
}

function barrier(width: number, gate: boolean): THREE.Group {
  const group = new THREE.Group()
  const board = paintTexture(768, 160, ctx => {
    ctx.fillStyle = gradient(ctx, 0, 160, '#ff9d3a', '#ff520f', '#d42410')
    ctx.fillRect(0, 0, 768, 160)
    ctx.save()
    ctx.transform(1, 0, -.64, 1, 0, 0)
    ctx.fillStyle = gate ? '#132b47' : '#fffaf0'
    for (let x = -120; x < 980; x += 132) ctx.fillRect(x, 0, 53, 160)
    ctx.restore()
    ctx.lineWidth = 12
    ctx.strokeStyle = '#932911'
    ctx.strokeRect(0, 0, 768, 160)
    ctx.lineWidth = 6
    ctx.strokeStyle = '#fff9'
    ctx.strokeRect(6, 6, 756, 148)
    ctx.fillStyle = '#13243b'
    ctx.fillRect(304, 0, 160, 160)
    ctx.save()
    ctx.translate(384, 80)
    ctx.rotate(Math.PI / 4)
    ctx.fillStyle = '#fff'
    ctx.fillRect(-62, -16, 124, 32)
    ctx.fillRect(-16, -62, 32, 124)
    ctx.restore()
  })
  const frame = new THREE.MeshStandardMaterial({ color: 0x17253a, roughness: .45 })
  const orange = new THREE.MeshStandardMaterial({ color: 0xf04b11 })
  for (const x of [-.4, .4]) {
    const base = new THREE.Mesh(new THREE.BoxGeometry(.8, .23, 2.2), frame)
    base.position.set(x * width, .12, 0)
    const post = new THREE.Mesh(new THREE.BoxGeometry(.33, gate ? 2.65 : 2.25, .44), orange)
    post.position.set(x * width, gate ? 1.32 : 1.13, 0)
    group.add(base, post)
  }
  const rail = new THREE.Mesh(new THREE.BoxGeometry(width * .96, gate ? 1.2 : 1.55, .34), frame)
  rail.position.y = gate ? 2 : 1.31
  const stripes = new THREE.Mesh(new THREE.PlaneGeometry(width * .94, gate ? 1.1 : 1.46), new THREE.MeshBasicMaterial({ map: board }))
  stripes.position.set(0, rail.position.y, .18)
  group.add(rail, stripes)
  if (gate) {
    const bar = rail.clone()
    bar.scale.y = .34
    bar.position.y = .76
    const panel = stripes.clone()
    panel.scale.y = .31
    panel.position.y = .76
    group.add(bar, panel)
  }
  return group
}

function snowBank(width: number): THREE.Group {
  const group = new THREE.Group()
  const ice = new THREE.MeshStandardMaterial({ color: 0xe5f9ff, roughness: .94, flatShading: true })
  const chunk = new THREE.DodecahedronGeometry(1, 1)
  for (const [x, z, radius] of [[-.29, .2, 1.22], [.22, -.58, 1.45], [0, 0, 2.04], [.24, .85, .86], [-.18, 1.2, .76]]) {
    const mound = new THREE.Mesh(chunk, ice)
    mound.position.set(x * width, 0, z)
    mound.scale.set(1.24 * radius, radius, radius)
    mound.rotation.y = x * 4
    group.add(mound)
  }
  const orange = new THREE.MeshStandardMaterial({ color: 0xff4a0a, roughness: .58 })
  const tape = new THREE.MeshBasicMaterial({ color: 0xffffea })
  for (const sign of [-1, 1]) {
    const cone = new THREE.Group()
    const foot = new THREE.Mesh(new THREE.BoxGeometry(1, .14, 1), orange)
    foot.position.y = .1
    const tip = new THREE.Mesh(new THREE.CylinderGeometry(.09, .45, 1.58, 16), orange)
    tip.position.y = .9
    const stripe = new THREE.Mesh(new THREE.CylinderGeometry(.21, .29, .34, 16), tape)
    stripe.position.y = 1.04
    cone.add(foot, tip, stripe)
    cone.position.set(sign * width * .37, 0, 1.3)
    group.add(cone)
  }
  return batchStaticMeshes(group)
}

function fracturedIce(width: number): THREE.Group {
  const group = new THREE.Group()
  const fissure = paintTexture(512, 256, ctx => {
    ctx.fillStyle = '#0e335a'
    ctx.strokeStyle = '#54abdf'
    ctx.lineWidth = 11
    ctx.beginPath()
    for (let i = 0; i < 32; i++) {
      const angle = Math.PI / 16 * i
      const r = i % 2 ? .69 : .94
      ctx.lineTo(256 + 256 * Math.cos(angle) * r, 128 + 128 * Math.sin(angle) * r)
    }
    ctx.closePath()
    ctx.stroke()
    ctx.fill()
  })
  group.add(groundPlane(width, width / 2, fissure, .03))
  return group
}
