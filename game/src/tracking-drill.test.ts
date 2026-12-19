import { describe, expect, it } from 'vitest'
import { TrackingDrill } from './tracking-drill'
const sample = (x: number, sampleTime: number, confidence = 0.9) => ({ x, y: 0.5, sampleTime, confidence })
describe('TrackingDrill', () => {
  it('starts measuring at first detection and interrupts a hold during camera setup', () => {
    const drill = new TrackingDrill()
    for (let now = 1000; now < 5000; now += 50) drill.update(now, sample(.2, now, 0))
    expect(drill.hasSignal).toBe(false)
    for (let now = 5000; now < 5300; now += 50) drill.update(now, sample(.2, now))
    for (let now = 5300; now < 6500; now += 50) drill.update(now, { ...sample(.2, now), paused: true })
    for (let now = 6500; now < 6700; now += 50) drill.update(now, sample(.2, now))
    expect(drill.availability).toBe(1)
    expect(drill.step).toBe(0)
  })
  it('requires fresh held targets followed by alternating reversals', () => {
    const drill = new TrackingDrill()
    let now = 1000
    for (const x of [0.2, 0.5, 0.8, 0.2, 0.8, 0.2, 0.8]) {
      const before = drill.step
      for (let i = 0; i < 8 && drill.step === before; i++) {
        drill.update(now, sample(x, now)); now += 100
      }
      expect(drill.step).toBe(before + 1)
    }
    expect(drill.complete).toBe(true)
  })
  it('does not count stale input or a held ball on the wrong side', () => {
    const drill = new TrackingDrill()
    for (let now = 1000; now < 3000; now += 100) drill.update(now, sample(0.2, 1000))
    expect(drill.step).toBe(0)
    for (let now = 3000; now < 4000; now += 100) drill.update(now, sample(0.8, now))
    expect(drill.step).toBe(0)
  })
  it('restarts a hold on loss and reports availability separately from accuracy', () => {
    const drill = new TrackingDrill()
    drill.update(1000, sample(0.2, 1000))
    drill.update(1100, sample(0.2, 1100))
    drill.update(1200, sample(0.2, 1200, 0))
    drill.update(1300, sample(0.2, 1300))
    drill.update(1400, sample(0.2, 1400))
    expect(drill.step).toBe(0)
    expect(drill.availability).toBe(0.75)
  })
})
