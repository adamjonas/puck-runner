import { clamp01, NET, type PenaltySeries, type Shot } from './penalty-series'

export const PUCK_HEIGHT = .172
const GRAVITY = 43

/** Keep the net below the scoreboard, widening the lens on narrow screens. */
export function penaltyCamera(aspect: number, progress: number) {
  const distance = 21.5 - 4.75 * progress
  const height = 6.35 - 1.45 * progress
  const tangent = Math.max(.4 + progress * .035, 5.79 / (Math.max(.1, aspect) * distance))
  const pitch = Math.atan((height - NET.height * .5) / distance) + Math.atan(.24 * tangent)
  return { distance, height, pitch, fov: Math.atan(tangent) * 360 / Math.PI }
}

export function flightHeight(t: number): number {
  return PUCK_HEIGHT + (NET.targetY - PUCK_HEIGHT) * t + 1.45 * t * (1 - t)
}

export function flightPoint(shot: Shot, t: number) {
  return {
    x: shot.originX + (shot.targetX - shot.originX) * t,
    y: flightHeight(t),
    z: shot.originZ * (1 - t),
  }
}

/** A fast cross-crease shot can reach the side netting before the back. */
export function meshImpact(shot: Shot) {
  const side = (NET.halfWidth - .35 - NET.targetX) / Math.abs(shot.targetX - shot.originX)
  const back = (NET.depth - .61) / shot.originZ
  const travel = Math.min(side, back)
  return { ...flightPoint(shot, 1 + travel), travel, side: side < back }
}

export function puckPosition(s: PenaltySeries) {
  const shot = s.shot
  if (!shot) return { x: s.puckX, y: PUCK_HEIGHT, z: s.puckZ }
  if (s.phase === 'flight') return flightPoint(shot, clamp01(s.phaseMs / s.flightMs))

  const seconds = s.phaseMs / 1000
  if (shot.goal) {
    // Carry into the mesh, then drop behind the line.
    const hit = meshImpact(shot)
    const hitTime = hit.travel * s.flightMs / 1000
    if (seconds < hitTime) return flightPoint(shot, 1 + seconds * 1000 / s.flightMs)
    const t = seconds - hitTime
    return {
      x: hit.x - Math.sign(hit.x) * Math.min(.92, 1.64 * t),
      y: Math.max(PUCK_HEIGHT, hit.y - 1.4 * t - GRAVITY * t * t / 2),
      z: hit.z + (hit.side ? -1.95 - hit.z : 1.42) * (1 - Math.exp(-4.41 * t)),
    }
  }
  // A save sends the puck back toward the skater, away from the pads.
  const t = seconds
  const hit = flightPoint(shot, shot.contactMs / s.flightMs)
  const rebound = 1 - Math.exp(-2.7 * t)
  return {
    x: hit.x + Math.sign(hit.x) * 2.38 * rebound,
    y: Math.max(PUCK_HEIGHT, hit.y + 2.66 * t - GRAVITY * t * t / 2),
    z: hit.z + 4.52 * rebound,
  }
}
