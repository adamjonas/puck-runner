import { describe, expect, it } from 'vitest'
import {
  isControllableTrackingScreen,
  resolveControllableTracking,
  resolveGameOverActionLane,
} from './input-rules'

describe('input-rules', () => {
  it('identifies playing and tutorial as controllable tracking screens', () => {
    expect(isControllableTrackingScreen('playing')).toBe(true)
    expect(isControllableTrackingScreen('tutorial')).toBe(true)
    expect(isControllableTrackingScreen('title')).toBe(false)
  })

  it('suppresses control application below the tracking confidence minimum', () => {
    expect(resolveControllableTracking({
      screen: 'playing',
      confidence: 0.1,
      inputDeke: true,
      prevDeke: false,
      now: 1000,
      stickhandling: {
        screen: 'playing',
        confidence: 0.1,
        reportedActive: true,
        reportedCooldown: false,
        reportedFrequency: 4,
        currentActive: false,
        currentFrequency: 0,
        streakStart: 0,
        lastActiveTime: 0,
        silkyMittsAwarded: true,
        now: 1000,
      },
    }).shouldApplyControls).toBe(false)
  })

  it('triggers deke only on a playing-screen rising edge', () => {
    expect(resolveControllableTracking({
      screen: 'playing',
      confidence: 0.9,
      inputDeke: true,
      prevDeke: false,
      now: 1000,
      stickhandling: {
        screen: 'playing',
        confidence: 0.9,
        reportedActive: false,
        reportedCooldown: false,
        reportedFrequency: 0,
        currentActive: false,
        currentFrequency: 0,
        streakStart: 0,
        lastActiveTime: 0,
        silkyMittsAwarded: false,
        now: 1000,
      },
    }).shouldTriggerDeke).toBe(true)

    expect(resolveControllableTracking({
      screen: 'tutorial',
      confidence: 0.9,
      inputDeke: true,
      prevDeke: false,
      now: 1000,
      stickhandling: {
        screen: 'tutorial',
        confidence: 0.9,
        reportedActive: false,
        reportedCooldown: false,
        reportedFrequency: 0,
        currentActive: false,
        currentFrequency: 0,
        streakStart: 0,
        lastActiveTime: 0,
        silkyMittsAwarded: false,
        now: 1000,
      },
    }).shouldTriggerDeke).toBe(false)
  })

  it('updates stickhandling streak state from tracker activity', () => {
    expect(resolveControllableTracking({
      screen: 'playing',
      confidence: 0.9,
      inputDeke: false,
      prevDeke: false,
      now: 1000,
      stickhandling: {
        screen: 'playing',
        confidence: 0.9,
        reportedActive: true,
        reportedCooldown: false,
        reportedFrequency: 4.2,
        currentActive: false,
        currentFrequency: 0,
        streakStart: 0,
        lastActiveTime: 0,
        silkyMittsAwarded: false,
        now: 1000,
      },
    })).toMatchObject({
      shouldApplyControls: true,
      stickhandlingActive: true,
      stickhandlingLastActiveTime: 1000,
      stickhandlingStreakStart: 1000,
      silkyMittsAwarded: false,
    })

    expect(resolveControllableTracking({
      screen: 'playing',
      confidence: 0.9,
      inputDeke: false,
      prevDeke: false,
      now: 1700,
      stickhandling: {
        screen: 'playing',
        confidence: 0.9,
        reportedActive: false,
        reportedCooldown: false,
        reportedFrequency: 0,
        currentActive: true,
        currentFrequency: 4.2,
        streakStart: 1000,
        lastActiveTime: 1000,
        silkyMittsAwarded: true,
        now: 1700,
      },
    })).toMatchObject({
      shouldApplyControls: true,
      stickhandlingStreakStart: 0,
      stickhandlingLastActiveTime: 1000,
      silkyMittsAwarded: false,
    })
  })

  it('keeps stickhandling alive through the grace window without resetting frequency', () => {
    expect(resolveControllableTracking({
      screen: 'playing',
      confidence: 0.9,
      inputDeke: false,
      prevDeke: false,
      now: 1900,
      stickhandling: {
        screen: 'playing',
        confidence: 0.9,
        reportedActive: false,
        reportedCooldown: false,
        reportedFrequency: 0,
        currentActive: true,
        currentFrequency: 4.2,
        streakStart: 1000,
        lastActiveTime: 1500,
        silkyMittsAwarded: true,
        now: 1900,
      },
    })).toMatchObject({
      stickhandlingActive: true,
      stickhandlingFrequency: 4.2,
      stickhandlingStreakStart: 1000,
      stickhandlingLastActiveTime: 1500,
      silkyMittsAwarded: true,
    })
  })

  it('does not start a streak from low-confidence tracker packets', () => {
    expect(resolveControllableTracking({
      screen: 'playing',
      confidence: 0.12,
      inputDeke: false,
      prevDeke: false,
      now: 1000,
      stickhandling: {
        screen: 'playing',
        confidence: 0.12,
        reportedActive: true,
        reportedCooldown: false,
        reportedFrequency: 4.2,
        currentActive: false,
        currentFrequency: 0,
        streakStart: 0,
        lastActiveTime: 0,
        silkyMittsAwarded: false,
        now: 1000,
      },
    })).toMatchObject({
      shouldApplyControls: false,
      stickhandlingActive: false,
      stickhandlingStreakStart: 0,
      stickhandlingLastActiveTime: 0,
    })
  })

  it('does not extend browser grace from tracker cooldown packets', () => {
    expect(resolveControllableTracking({
      screen: 'playing',
      confidence: 0.9,
      inputDeke: false,
      prevDeke: false,
      now: 1400,
      stickhandling: {
        screen: 'playing',
        confidence: 0.9,
        reportedActive: true,
        reportedCooldown: true,
        reportedFrequency: 4.2,
        currentActive: true,
        currentFrequency: 4.2,
        streakStart: 1000,
        lastActiveTime: 1000,
        silkyMittsAwarded: false,
        now: 1400,
      },
    })).toMatchObject({
      stickhandlingActive: true,
      stickhandlingLastActiveTime: 1000,
    })

    expect(resolveControllableTracking({
      screen: 'playing',
      confidence: 0.9,
      inputDeke: false,
      prevDeke: false,
      now: 1501,
      stickhandling: {
        screen: 'playing',
        confidence: 0.9,
        reportedActive: false,
        reportedCooldown: false,
        reportedFrequency: 0,
        currentActive: true,
        currentFrequency: 4.2,
        streakStart: 1000,
        lastActiveTime: 1000,
        silkyMittsAwarded: false,
        now: 1501,
      },
    })).toMatchObject({
      stickhandlingActive: false,
      stickhandlingStreakStart: 0,
    })
  })

  it('drops game over gesture lanes below confidence minimum', () => {
    expect(resolveGameOverActionLane('left', 0.9)).toBe('left')
    expect(resolveGameOverActionLane('left', 0.1)).toBeNull()
  })
})
