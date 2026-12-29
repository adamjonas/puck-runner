import * as THREE from 'three'
import { reducedEffects } from './graphics-settings'
import type { GameState } from './game-state'
import { LANE_X, RINK_LENGTH } from './game-state-config'
import { PLAYER_Y } from './collision-geometry'
import { ObstacleViewPool } from './obstacle-view-pool'
import { CoinViewPool } from './coin-view-pool'
import { AvatarView } from './avatar-view'
import { ParticleEffects } from './particle-effects'
import { RinkView } from './rink-view'
import { chaseCamera, SceneMotion } from './scene-motion'
import { loadDuelHelmets } from './penalty-goalie'
import { PenaltyRink } from './penalty-rink'
import { RushRink } from './rush-rink'
import { StickhandleRink } from './stickhandle-rink'

const RINK_W = 30
const FAR_Z = -RINK_LENGTH / 2
const NEAR_Z = RINK_LENGTH / 2
const AVATAR_Z = FAR_Z + PLAYER_Y * RINK_LENGTH
const laneX = Object.fromEntries(Object.entries(LANE_X).map(([lane, x]) => [lane, (x - .5) * RINK_W]))

export class Renderer {
  private readonly renderer: THREE.WebGLRenderer
  private readonly scene = new THREE.Scene()
  private readonly runner = new THREE.Group()
  private penaltyRink?: PenaltyRink
  private rushRink?: RushRink
  private stickhandleRink?: StickhandleRink
  private readonly camera = new THREE.PerspectiveCamera(52, 1, .15, 320)
  private readonly motion = new SceneMotion()
  private readonly rinkView: RinkView
  private readonly avatarView: AvatarView
  private readonly obstacleViews: ObstacleViewPool
  private readonly coinViews: CoinViewPool
  private readonly particles: ParticleEffects
  private lowEffects = reducedEffects()
  private needsRedraw = true

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false })
    this.onResize()
    window.addEventListener('resize', this.onResize)
    canvas.addEventListener('webglcontextrestored', this.onResize)
    this.scene.background = new THREE.Color(0x041328)
    this.scene.fog = new THREE.Fog(0x3971a3, 65, 148)
    const key = new THREE.DirectionalLight(0xfff5e0, 2.25)
    key.position.set(-18, 34, 12)
    const rim = new THREE.DirectionalLight(0x92e9ff, 1.95)
    rim.position.set(10, 14, -24)
    this.scene.add(new THREE.HemisphereLight(0xd4edff, 0x6298cf, 1.6), key, rim)

    const world = { scene: this.scene, rinkWidth: RINK_W, rinkLength: RINK_LENGTH, farZ: FAR_Z, nearZ: NEAR_Z, laneX }
    this.rinkView = new RinkView(world)
    this.scene.add(this.runner)
    this.avatarView = new AvatarView(this.runner, RINK_W, AVATAR_Z)
    this.obstacleViews = new ObstacleViewPool({ ...world, scene: this.runner, maxObstacles: 20 })
    this.coinViews = new CoinViewPool({ ...world, scene: this.runner, maxCoins: 30 })
    this.particles = new ParticleEffects(this.runner)
    this.obstacleViews.loadAsset('zamboni', '/models/zamboni-original.glb', RINK_W * .19)
    this.obstacleViews.loadAsset('crack', '/models/broken-ice-original.glb', RINK_W * .24)
    loadDuelHelmets()
  }

  render(state: GameState, dt: number): void {
    const reduced = reducedEffects()
    if (this.lowEffects !== reduced) {
      this.lowEffects = reduced
      this.onResize()
      this.particles.reset()
    }
    const motion = this.motion
    const restart = motion.update(state, dt, reduced)
    if (state.screen === 'title' || state.screen === 'calibrating') return
    const frozen = state.screen === 'paused' || state.screen === 'game_over' ||
      state.rush?.phase === 'complete' || state.penalty?.phase === 'complete' || state.stickhandle?.phase === 'complete'
    if (frozen && !this.needsRedraw) return

    this.runner.visible = !state.penalty && !state.stickhandle && !state.rush
    if (this.rushRink) this.rushRink.root.visible = !!state.rush
    if (this.penaltyRink) this.penaltyRink.root.visible = !!state.penalty
    if (this.stickhandleRink) this.stickhandleRink.root.visible = !!state.stickhandle
    if (state.rush) {
      this.rushRink ??= new RushRink(this.scene)
      this.rinkView.updateScroll(-2, state.rush.time, reduced, true)
      this.rushRink.update(state.rush, state.rawX, this.camera, reduced)
      this.renderer.render(this.scene, this.camera)
      this.needsRedraw = false
      return
    }
    if (state.stickhandle) {
      this.stickhandleRink ??= new StickhandleRink(this.scene)
      this.rinkView.updateScroll(-15, state.stickhandle.time, reduced, true)
      this.stickhandleRink.update(state.stickhandle, state.rawX, this.camera, reduced)
      this.renderer.render(this.scene, this.camera)
      this.needsRedraw = false
      return
    }
    if (state.penalty) {
      this.penaltyRink ??= new PenaltyRink(this.scene)
      const goalMs = state.penalty.phase === 'result' && state.penalty.shot?.goal ? state.penalty.phaseMs : -1
      this.rinkView.updateScroll(this.rinkView.centerIceScroll, state.penalty.time, reduced, true, goalMs)
      this.penaltyRink.update(state.penalty, this.camera, reduced)
      this.renderer.render(this.scene, this.camera)
      this.needsRedraw = false
      return
    }
    if (restart) {
      this.particles.reset()
      this.avatarView.reset(state, motion.distance)
      this.coinViews.reset()
      this.obstacleViews.reset()
    }
    const lens = chaseCamera(this.camera.aspect, motion.intro)
    this.camera.position.set(motion.follow + motion.shake, lens.height, AVATAR_Z + lens.behind)
    this.camera.rotation.x = -lens.pitch
    if (this.camera.fov !== lens.fov) {
      this.camera.fov = lens.fov
      this.camera.updateProjectionMatrix()
    }
    if (!frozen) {
      this.rinkView.updateScroll(motion.distance, motion.time, reduced)
      this.obstacleViews.update(state.obstacles, motion.time, reduced)
      this.coinViews.update(state.coins, motion.time, this.particles, reduced)
      this.avatarView.update(state, dt, motion, this.particles, reduced)
      if (!reduced) this.particles.update(dt, motion.travel)
    }
    this.renderer.render(this.scene, this.camera)
    this.needsRedraw = false
  }

  private readonly onResize = (): void => {
    const w = Math.max(1, window.innerWidth), h = Math.max(1, window.innerHeight)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
    // Bound the GPU cost of dense displays. Gameplay runs in world units.
    const budget = this.lowEffects ? 2_100_000 : 4_200_000
    const dpr = Math.min(window.devicePixelRatio || 1, this.lowEffects ? 1 : 2, Math.sqrt(budget / (w * h)))
    this.renderer.setPixelRatio(dpr)
    this.renderer.setSize(w, h)
    this.needsRedraw = true
  }

  dispose(): void {
    window.removeEventListener('resize', this.onResize)
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.onResize)
    const geometries = new Set<THREE.BufferGeometry>()
    const materials = new Set<THREE.Material>()
    const textures = new Set<THREE.Texture>()
    this.scene.traverse((object) => {
      if (!(object instanceof THREE.Mesh) && !(object instanceof THREE.Sprite)) return
      if (object instanceof THREE.InstancedMesh) object.dispose()
      geometries.add(object.geometry)
      for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
        materials.add(material)
        for (const value of Object.values(material)) {
          if (value instanceof THREE.Texture) textures.add(value)
        }
      }
    })
    textures.forEach((texture) => texture.dispose())
    materials.forEach((material) => material.dispose())
    geometries.forEach((geometry) => geometry.dispose())
    this.renderer.dispose()
  }
}
