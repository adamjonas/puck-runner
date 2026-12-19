import type { Lane } from '@shared/protocol'
import type { GameScreenState } from './game-state-types'
import {
  STICKHANDLING_GRACE_MS,
  TRACKING_CONFIDENCE_MIN,
} from './runtime-config'

export interface ControllableTrackingResolution {
  shouldApplyControls: boolean
  shouldTriggerDeke: boolean
  stickhandlingActive: boolean
  stickhandlingFrequency: number
  stickhandlingStreakStart: number
  stickhandlingLastActiveTime: number
  silkyMittsAwarded: boolean
}

interface StickhandlingResolution {
  stickhandlingActive: boolean
  stickhandlingFrequency: number
  stickhandlingStreakStart: number
  stickhandlingLastActiveTime: number
  silkyMittsAwarded: boolean
}

interface StickhandlingStateParams {
  screen: GameScreenState
  confidence: number
  reportedActive: boolean
  reportedCooldown: boolean
  reportedFrequency: number
  currentActive: boolean
  currentFrequency: number
  streakStart: number
  lastActiveTime: number
  silkyMittsAwarded: boolean
  now: number
}

interface ControllableTrackingParams {
  screen: GameScreenState
  confidence: number
  inputDeke: boolean
  prevDeke: boolean
  now: number
  stickhandling: StickhandlingStateParams
}

export function isControllableTrackingScreen(screen: GameScreenState): boolean {
  return screen === 'playing' || screen === 'tutorial'
}

function resolveStickhandlingState(
  params: StickhandlingStateParams,
): StickhandlingResolution {
  if (!isControllableTrackingScreen(params.screen)) {
    return {
      stickhandlingActive: false,
      stickhandlingFrequency: 0,
      stickhandlingStreakStart: 0,
      stickhandlingLastActiveTime: 0,
      silkyMittsAwarded: false,
    }
  }

  const canUseBrowserGrace = params.currentActive
    && params.lastActiveTime > 0
    && params.now - params.lastActiveTime <= STICKHANDLING_GRACE_MS

  if (params.confidence < TRACKING_CONFIDENCE_MIN) {
    return {
      stickhandlingActive: canUseBrowserGrace,
      stickhandlingFrequency: canUseBrowserGrace ? params.currentFrequency : 0,
      stickhandlingStreakStart: canUseBrowserGrace ? params.streakStart : 0,
      stickhandlingLastActiveTime: params.lastActiveTime,
      silkyMittsAwarded: canUseBrowserGrace ? params.silkyMittsAwarded : false,
    }
  }

  const stickhandlingLastActiveTime = params.reportedActive && !params.reportedCooldown
    ? params.now
    : params.lastActiveTime
  const withinBrowserGrace = !params.reportedActive && canUseBrowserGrace
  const stickhandlingActive = params.reportedActive || withinBrowserGrace
  const stickhandlingFrequency = params.reportedActive
    ? params.reportedFrequency
    : (withinBrowserGrace ? params.currentFrequency : 0)
  const stickhandlingStreakStart = stickhandlingActive
    ? (
        params.streakStart > 0
          ? params.streakStart
          : (params.reportedActive && !params.reportedCooldown ? params.now : 0)
      )
    : 0

  return {
    stickhandlingActive,
    stickhandlingFrequency,
    stickhandlingStreakStart,
    stickhandlingLastActiveTime,
    silkyMittsAwarded: stickhandlingStreakStart > 0 ? params.silkyMittsAwarded : false,
  }
}

export function resolveControllableTracking(
  params: ControllableTrackingParams,
): ControllableTrackingResolution {
  const stickhandling = resolveStickhandlingState(params.stickhandling)

  if (!isControllableTrackingScreen(params.screen)) {
    return {
      shouldApplyControls: false,
      shouldTriggerDeke: false,
      ...stickhandling,
    }
  }

  if (params.confidence < TRACKING_CONFIDENCE_MIN) {
    return {
      shouldApplyControls: false,
      shouldTriggerDeke: false,
      ...stickhandling,
    }
  }

  return {
    shouldApplyControls: true,
    shouldTriggerDeke: params.screen === 'playing' && params.inputDeke && !params.prevDeke,
    ...stickhandling,
  }
}

export function resolveGameOverActionLane(
  lane: Lane,
  confidence: number,
): Lane | null {
  return confidence >= TRACKING_CONFIDENCE_MIN ? lane : null
}
