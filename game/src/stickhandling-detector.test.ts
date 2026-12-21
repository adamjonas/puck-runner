import { describe, expect, it } from 'vitest'
import recordingFixture from './test-fixtures/stickhandling-session.json'
import {
  DEFAULT_STICKHANDLING_DETECTOR_CONFIG,
  StickhandlingDetector,
} from './stickhandling-detector'

function makeSineSamples(params: {
  frequencyHz: number
  amplitude: number
  durationMs: number
  sampleRateHz?: number
  center?: number
}) {
  const sampleRateHz = params.sampleRateHz ?? 30
  const center = params.center ?? 0.5
  const stepMs = 1000 / sampleRateHz
  const samples: Array<{ t: number; x: number }> = []

  for (let t = 0; t <= params.durationMs; t += stepMs) {
    samples.push({
      t: Math.round(t),
      x: center + params.amplitude * Math.sin((2 * Math.PI * params.frequencyHz * t) / 1000),
    })
  }

  return samples
}

function replaySamples(
  detector: StickhandlingDetector,
  samples: Array<{ t: number; x: number }>,
) {
  return samples.map((sample) => ({
    sample,
    state: detector.update(sample.x, sample.t),
  }))
}

describe('StickhandlingDetector', () => {
  it('activates for a natural stickhandling pace around 1.2 Hz', () => {
    const detector = new StickhandlingDetector()
    const replay = replaySamples(detector, makeSineSamples({
      frequencyHz: 1.2,
      amplitude: 0.055,
      durationMs: 3500,
    }))

    const activeState = replay.find((entry) => entry.state.active)
    expect(activeState).toBeDefined()
    expect(activeState?.state.frequencyHz).toBeGreaterThanOrEqual(1.0)
    expect(replay.at(-1)?.state.active).toBe(true)
  })

  it('stays inactive for slow lateral movement around 0.5 Hz', () => {
    const detector = new StickhandlingDetector()
    const replay = replaySamples(detector, makeSineSamples({
      frequencyHz: 0.5,
      amplitude: 0.055,
      durationMs: 5000,
    }))

    expect(replay.some((entry) => entry.state.active)).toBe(false)
  })

  it('stays inactive when oscillation amplitude is too small', () => {
    const detector = new StickhandlingDetector()
    const replay = replaySamples(detector, makeSineSamples({
      frequencyHz: 1.2,
      amplitude: 0.015,
      durationMs: 3500,
    }))

    expect(replay.some((entry) => entry.state.active)).toBe(false)
  })

  it('holds active through the cooldown when motion collapses into tiny jitter', () => {
    const detector = new StickhandlingDetector()
    const activeReplay = replaySamples(detector, makeSineSamples({
      frequencyHz: 1.2,
      amplitude: 0.055,
      durationMs: 2400,
    }))

    expect(activeReplay.some((entry) => entry.state.active)).toBe(true)

    const cooldownReplay = replaySamples(detector, [
      { t: 2500, x: 0.501 },
      { t: 2600, x: 0.499 },
      { t: 2700, x: 0.501 },
      { t: 2800, x: 0.5 },
      { t: 2900, x: 0.5005 },
      { t: 3000, x: 0.4995 },
      { t: 3100, x: 0.5 },
      { t: 3200, x: 0.5 },
      { t: 4000, x: 0.5 },
      { t: 5200, x: 0.5 },
    ])

    expect(cooldownReplay[0]?.state.active).toBe(true)
    expect(cooldownReplay[1]?.state.active).toBe(true)
    expect(cooldownReplay.at(-1)?.state.active).toBe(false)
  })

  it('stays active for at least 80% of the curated recording window', () => {
    const detector = new StickhandlingDetector()
    const replay = replaySamples(detector, recordingFixture.samples)

    for (const window of recordingFixture.activeWindows) {
      const inWindow = replay.filter(({ sample }) => (
        sample.t >= window.startMs && sample.t <= window.endMs
      ))
      const activeRatio = inWindow.filter(({ state }) => state.active).length / inWindow.length
      expect(activeRatio).toBeGreaterThanOrEqual(0.8)
    }
  })

  it('locks the tuned detector thresholds in the default config', () => {
    expect(DEFAULT_STICKHANDLING_DETECTOR_CONFIG).toMatchObject({
      minFrequencyHz: 1.0,
      maxHistoryAgeMs: 2500,
      minAmplitude: 0.025,
      cooldownMs: 400,
    })
  })
})
