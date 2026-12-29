import { carryDepth, clamp01, NET, smoothStep, type PenaltySeries, type Shot } from './penalty-series'

export const PUCK_HEIGHT = .172
const GRAVITY = 43
const FOLLOW_TRAVEL = 3.1
const GLIDE_MS = 260

/** Follow the carry with a fixed lens sized for the closest view of the posts.
 * Weight shifts fade out as the skater plants for the release. */
export function penaltyCamera(aspect: number, progress: number, glide = 0) {
  const behind = 10.5
  const tangent = Math.max(.44, 5.79 / (Math.max(.1, aspect) * (NET.puckEndZ + behind)))
  const stride = progress * 12 * Math.PI
  const skating = smoothStep(progress / .1) * smoothStep((1 - progress) / .17)
  const sway = .18 * skating * Math.sin(stride)
  const distance = carryDepth(progress) + behind + FOLLOW_TRAVEL * (1 - progress) - glide
  const height = 5.15 - .3 * progress + 4.5 * (tangent - .44) + .045 * skating * Math.cos(2 * stride)
  const pitch = Math.atan((height - NET.height * .5) / distance) + Math.atan(.24 * tangent)
  return { distance, height, pitch, sway, fov: Math.atan(tangent) * 360 / Math.PI }
}

/** Continue at skating speed on release and coast to a stop while the puck
 * travels. Stay at the net for the verdict, even as the goalie resets. */
export function penaltyView(s: PenaltySeries, aspect: number, reduced: boolean) {
  if (reduced) return penaltyCamera(aspect, 1)
  if (!s.shot) return penaltyCamera(aspect, s.progress)
  const flight = s.shot.goal ? s.flightMs : s.shot.contactMs
  const t = clamp01((s.phaseMs + (s.phase === 'flight' ? 0 : flight)) / GLIDE_MS)
  const speed = (NET.puckStartZ - NET.puckEndZ + FOLLOW_TRAVEL) / s.clockMs
  return penaltyCamera(aspect, s.progress, speed * GLIDE_MS * t * (1 - .5 * t))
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

/** Load the blade behind the puck during the last quarter second. It meets
 * the puck at zero, follows the shot, then falls to the skater's right. */
export function bladePosition(s: PenaltySeries) {
  const load = clamp01(s.remainingMs / 260)
  const t = s.phase === 'flight' ? clamp01(s.phaseMs / 145) : s.shot ? 1 : 0
  // Match the speed at the end of the windup, then ease out of the swing.
  const swing = t * (1 + t * (1 - t))
  const windup = 3.9 * load * (1 - load) ** 2 * (1 - swing)
  const recover = s.phase === 'result' ? smoothStep(s.phaseMs / 395) : 0
  const reach = (1 - recover) * (1 - s.resetProgress)
  const rest = recover * (1 - s.resetProgress)
  const shotDirection = (s.shot?.targetX ?? s.puckX) - s.puckX
  return {
    x: (s.puckX + shotDirection * .22 * swing) * reach + 4.35 * rest,
    y: .65 * swing * swing * reach + .18 * rest,
    z: s.puckZ + windup - 2.18 * swing * reach + 2.85 * rest,
    follow: swing * reach,
  }
}

/** Compression of the goalie's gear after contact, with a small rebound. */
export function saveKick(ms: number): number {
  return ms < 0 || ms >= 600 ? 0 : 1.75 * Math.sin(ms / 56) * Math.exp(-ms / 116)
}

export function puckPosition(s: PenaltySeries, reduced = false) {
  const shot = s.shot
  if (!shot) return { x: s.puckX, y: PUCK_HEIGHT, z: reduced ? NET.puckEndZ : s.puckZ }
  if (s.phase === 'flight') {
    const point = flightPoint(shot, clamp01(s.phaseMs / s.flightMs))
    // The fixed camera shows the carry in the slot. Compress only the part
    // of a long manual shot before the pads, leaving actual contact intact.
    if (reduced && s.phaseMs < shot.contactMs) {
      point.z = NET.puckEndZ + (NET.contactZ - NET.puckEndZ) * s.phaseMs / shot.contactMs
    }
    return point
  }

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
    z: NET.contactZ + 4.52 * rebound,
  }
}
