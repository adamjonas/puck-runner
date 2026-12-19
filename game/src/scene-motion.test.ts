import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { GameState } from './game-state'
import { chaseCamera, SceneMotion } from './scene-motion'
import { TrailPath, TrailRibbon } from './puck-trail'
import { PLAYER_Y } from './collision-geometry'
import { updateObstacles, createObstaclePool } from './obstacles'
import { updateCoins, createCoinPool } from './coins'

describe('camera framing', () => {
  for (const [width, height] of [[1920, 1080], [2560, 1080], [1024, 768], [390, 844], [320, 568]]) {
    it(`keeps the playable lanes and player line on screen at ${width}×${height}`, () => {
      const aspect = width / height
      for (const boost of [0, 1]) {
        const lens = chaseCamera(aspect, 0, boost)
        const camera = new THREE.PerspectiveCamera(lens.fov, aspect, .15, 320)
        camera.position.set(0, lens.height, lens.behind)
        camera.rotation.x = -lens.pitch
        camera.updateMatrixWorld()
        for (const x of [-13.2, 0, 13.2]) {
          const point = new THREE.Vector3(x, 0, 0).project(camera)
          expect(Math.abs(point.x)).toBeLessThan(1)
          expect((1 - point.y) / 2).toBeCloseTo(PLAYER_Y, 5)
        }
        const far = new THREE.Vector3(0, 0, -60).project(camera)
        expect(far.y).toBeGreaterThan(0)
        expect(far.y).toBeLessThan(1)
      }
    })
  }
})

describe('presentation clock', () => {
  it('moves exactly as far as coins and obstacles over uneven frame times', () => {
    const s = new GameState(), motion = new SceneMotion()
    s.screen = 'playing'
    s.obstacles = createObstaclePool()
    s.coins = createCoinPool()
    s.obstacles[0].active = s.coins[0].active = true
    s.coins[0].y = s.obstacles[0].y = 0
    for (const dt of [8, 33, 12, 16, 46, 49, 16, 33]) {
      s.speed += .15
      const height = dt % 2 ? 900 : 720
      updateCoins(s, dt, height)
      updateObstacles(s, dt, height)
      motion.update(s, dt, height, 80, false)
      expect(motion.distance / 80).toBeCloseTo(s.coins[0].y, 8)
      expect(motion.distance / 80).toBeCloseTo(s.obstacles[0].y, 8)
    }
  })

  it('resumes the same turn after a pause and clears it on a fresh tutorial', () => {
    const s = new GameState(), motion = new SceneMotion()
    s.enterTutorial(0, 1)
    s.avatarX = .8
    motion.update(s, 40, 720, 80, false)
    const { time, distance, follow } = motion
    expect(follow).toBeGreaterThan(0)
    s.screen = 'paused'
    motion.update(s, 5000, 720, 80, false)
    expect(motion).toMatchObject({ time, distance, follow, travel: 0 })
    s.screen = 'tutorial'
    expect(motion.update(s, 10, 720, 80, false)).toBe(false)
    expect(motion.time).toBe(time + 10)
    s.screen = 'paused'
    motion.update(s, 1000, 720, 80, false)
    s.enterTutorial(6000, 1)
    expect(motion.update(s, 10, 720, 80, false)).toBe(true)
    expect(motion.time).toBe(10)
    expect(motion.follow).toBe(0)
  })

  it('keeps a stationary camera in reduced effects and preserves essential travel', () => {
    const s = new GameState(), motion = new SceneMotion()
    s.startCountdown(0)
    motion.update(s, 16, 800, 80, true)
    expect(motion.intro).toBe(0)
    s.beginPlaying(3000)
    s.lastHitTime = 3000
    s.avatarX = .2
    s.dekeInvincibleUntil = 4000
    for (let i = 0; i < 12; i++) motion.update(s, 16, 800, 80, true)
    expect(motion.distance).toBeGreaterThan(0)
    expect(motion).toMatchObject({ boost: 0, shake: 0, follow: 0 })
  })

  it('returns to the normal lens at the drop and never scrolls behind countdown or menus', () => {
    const s = new GameState(), motion = new SceneMotion()
    s.startCountdown(1200)
    motion.update(s, 20, 800, 80, false)
    expect(motion.intro).toBe(1)
    s.syncTime(2700)
    motion.update(s, 20, 800, 80, false)
    expect(motion.intro).toBe(.25)
    expect(motion.distance).toBe(0)
    s.beginPlaying(4200)
    motion.update(s, 20, 800, 80, false)
    expect(motion.intro).toBe(0)
    const { time, distance } = motion
    for (const screen of ['game_over', 'title', 'calibrating'] as const) {
      s.screen = screen
      motion.update(s, 500, 800, 80, false)
      expect(motion).toMatchObject({ time, distance, travel: 0 })
    }
  })
})

describe('lane changes', () => {
  it('arrives as transition protection ends at both 30 and 120 Hz', () => {
    const changeLanes = (steps: number) => {
      const state = new GameState()
      const dt = GameState.LANE_TRANSITION_MS / steps
      state.setLane('left', 1000)
      const trace = []
      for (let i = 1; i <= steps; i++) {
        state.syncTime(1000 + i * dt)
        state.updatePosition(dt)
        if (i % (steps / 6) === 0) trace.push(state.avatarX)
      }
      expect(state.isLaneTransitioning).toBe(false)
      expect(state.avatarX).toBe(GameState.LANE_X.left)
      return trace
    }
    const slow = changeLanes(6), fast = changeLanes(24)
    slow.forEach((x, i) => expect(x).toBeCloseTo(fast[i], 6))
  })

  it('reverses from the visible position without a jump or overshoot', () => {
    const state = new GameState()
    state.setLane('right', 0)
    state.syncTime(80)
    state.updatePosition(80)
    let previous = state.avatarX
    state.setLane('left', 80)
    expect(state.avatarX).toBe(previous)
    for (let now = 100; now <= 300; now += 20) {
      state.syncTime(now)
      state.updatePosition(20)
      expect(state.avatarX).toBeLessThanOrEqual(previous)
      expect(state.avatarX).toBeGreaterThanOrEqual(GameState.LANE_X.left)
      previous = state.avatarX
    }
    expect(state.avatarX).toBe(GameState.LANE_X.left)
  })
})

describe('puck wake', () => {
  it('does not flip the inside of the ribbon during a sharp reversal', () => {
    const path = new TrailPath(), ribbon = new TrailRibbon()
    path.reset(-9, 0)
    const points = ribbon.geometry.attributes.position, indices = ribbon.geometry.index!
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3()
    for (let i = 1; i < 70; i++) {
      const x = i <= 15 ? -9 + i * 1.2 : Math.max(-9, 9 - (i - 15) * 1.2)
      path.advance(x, i * .2)
      ribbon.write(path, x, i * .2, .9)
      for (let j = 0; j < ribbon.geometry.drawRange.count; j += 3) {
        a.fromBufferAttribute(points, indices.getX(j))
        b.fromBufferAttribute(points, indices.getX(j + 1))
        c.fromBufferAttribute(points, indices.getX(j + 2))
        expect(b.sub(a).cross(c.sub(a)).y).toBeGreaterThanOrEqual(-1e-5)
      }
    }
  })

  it('samples the same path at 30 and 120 Hz and drops old samples on restart', () => {
    const trace = (steps: number) => {
      const path = new TrailPath()
      path.reset(-9, 0)
      for (let i = 1; i <= steps; i++) path.advance(-9 + i * 18 / steps, i * 13 / steps)
      return path
    }
    const slow = trace(30), fast = trace(120)
    expect(slow.count).toBeGreaterThan(20)
    expect(slow.count).toBe(fast.count)
    for (let i = 0; i < slow.count; i++) {
      expect(slow.x[i]).toBeCloseTo(fast.x[i], 4)
      expect(slow.distance[i]).toBeCloseTo(fast.distance[i], 4)
    }
    slow.reset(0, 0)
    slow.advance(0, 0)
    expect(slow.count).toBe(0)
  })
})
