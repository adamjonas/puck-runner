import { describe, expect, it } from 'vitest'
import { TrackingRecovery } from './tracking-recovery'

describe('TrackingRecovery', () => {
  it('requires stabilization and an uninterrupted countdown', () => {
    const gate = new TrackingRecovery()
    for (let time = 1000; time < 3600; time += 100) expect(gate.update(time, time, 0.9).ready).toBe(false)
    expect(gate.update(3600, 3600, 0.9).ready).toBe(true)
  })
  it('cancels countdown on a bad detection', () => {
    const gate = new TrackingRecovery()
    for (let time = 1000; time < 3300; time += 100) gate.update(time, time, 0.9)
    expect(gate.update(3300, 3300, 0).text).toContain('lost')
    expect(gate.update(3400, 3400, 0.9).text).toContain('found')
    expect(gate.update(3500, 3500, 0.9).ready).toBe(false)
  })
  it('cannot resume from one stale sample or a background-tab time jump', () => {
    const gate = new TrackingRecovery()
    gate.update(1000, 1000, 0.9)
    expect(gate.update(5000, 1000, 0.9).ready).toBe(false)
    gate.update(5100, 5100, 0.9)
    expect(gate.update(10000, 10000, 0.9).text).toContain('found')
  })
})
