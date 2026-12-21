import type { PerspectiveCamera } from 'three'
import type { Lane } from '@shared/protocol'
import { laneBoundaries } from '@shared/tracker-config.json'

const APPROACH_DEPTH = 24
export const CONTACT_Z = -2.9

export interface Threat {
  lane: Lane
  from: number
  turn?: { at: number; x: number; yaw: number; pullback: number; ms: number; depth: number }
}

export function rushX(x: number): number { return (Math.max(0, Math.min(x, 1)) - .5) * 18 }

export const EDGES = {
  left: [rushX(0), rushX(laneBoundaries.leftMax)],
  center: [rushX(laneBoundaries.leftMax), rushX(laneBoundaries.rightMin)],
  right: [rushX(laneBoundaries.rightMin), rushX(1)],
}

export function zoneCenter(lane: Lane): number {
  const [left, right] = EDGES[lane]
  return (left + right) / 2
}

export function rushCamera(camera: PerspectiveCamera): void {
  const aspect = Math.max(.3, camera.aspect)
  const tangent = Math.max(.468, Math.min(.71 / aspect, .81))
  const distance = Math.max(15.7, 11.48 / (aspect * tangent))
  const angle = .46
  camera.position.set(0, Math.sin(angle) * distance, Math.cos(angle) * distance)
  camera.rotation.x = -(angle - Math.atan(.396 * tangent))
  const fov = Math.atan(tangent) * 360 / Math.PI
  if (camera.fov !== fov) {
    camera.fov = fov
    camera.updateProjectionMatrix()
  }
}

// Sample the current skate position before changing targets. A second turn
// (leaving the gold zone) can start partway through the first one.
export function redirectDefender(threat: Threat, lane: Lane, elapsed: number, duration: number, now: number): void {
  const { x, yaw, pullback } = defenderPosition(threat, elapsed / duration, now)
  const distance = Math.abs(zoneCenter(lane) - x)
  // Keep a late cut visible into the result without extending the scoring window.
  const ms = Math.max(500, Math.min(duration - elapsed, 300 + 52 * distance))
  threat.turn = { at: now, x, yaw, pullback, ms, depth: APPROACH_DEPTH * ms / duration }
  threat.lane = lane
}

/** Straighten the approach into the indicated lane. Use the running game
 * clock for turns so they freeze with tracking and survive the phase change. */
export function defenderPosition(threat: Threat, progress: number, now: number) {
  const end = zoneCenter(threat.lane)
  const left = 1 - progress
  const z = CONTACT_Z - APPROACH_DEPTH * left
  const turn = threat.turn
  if (turn) {
    const t = Math.min(1, Math.max(0, (now - turn.at) / turn.ms))
    const dx = end - turn.x
    const heading = Math.atan2(dx * 6 * t * (1 - t), turn.depth)
    const steer = Math.min(1, t * 4)
    // Pull the stick in while changing edges, then reach into the new lane.
    const lift = 4 * t * (1 - t)
    return {
      x: turn.x + dx * t * t * (3 - 2 * t),
      z,
      yaw: turn.yaw + (heading - turn.yaw) * steer,
      pullback: t < .5 ? turn.pullback + (1 - turn.pullback) * lift : lift,
    }
  }
  const offset = threat.from * 6.3 - end
  return {
    x: end + offset * left * left * (1 + progress),
    z,
    yaw: Math.atan2(-offset * left * (1 + 3 * progress), APPROACH_DEPTH),
    pullback: 0,
  }
}
