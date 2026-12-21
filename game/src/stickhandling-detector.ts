export interface StickhandlingDetectorConfig {
  minFrequencyHz: number
  maxFrequencyHz: number
  peakHistorySize: number
  minAmplitude: number
  peakDeadBand: number
  maxHistoryAgeMs: number
  cooldownMs: number
}

export interface StickhandlingState {
  active: boolean
  frequencyHz: number
  amplitude: number
}

interface Extremum {
  value: number
  timeMs: number
  isPeak: boolean
}

export const DEFAULT_STICKHANDLING_DETECTOR_CONFIG: StickhandlingDetectorConfig = {
  minFrequencyHz: 1.0,
  maxFrequencyHz: 8.0,
  peakHistorySize: 12,
  minAmplitude: 0.025,
  peakDeadBand: 0.002,
  maxHistoryAgeMs: 2500,
  cooldownMs: 400,
}

export class StickhandlingDetector {
  private readonly config: StickhandlingDetectorConfig

  private extrema: Extremum[] = []
  private lastDirection = 0
  private lastX = 0.5
  private runningExtremum = 0.5
  private hasFirstSample = false
  private activeUntilMs = 0
  private state: StickhandlingState = {
    active: false,
    frequencyHz: 0,
    amplitude: 0,
  }

  constructor(config: Partial<StickhandlingDetectorConfig> = {}) {
    this.config = { ...DEFAULT_STICKHANDLING_DETECTOR_CONFIG, ...config }
  }

  update(x: number, timeMs: number): StickhandlingState {
    if (!this.hasFirstSample) {
      this.lastX = x
      this.runningExtremum = x
      this.hasFirstSample = true
      return { ...this.state }
    }

    const diff = x - this.lastX
    let direction = this.lastDirection
    if (diff > this.config.peakDeadBand) {
      direction = 1
    } else if (diff < -this.config.peakDeadBand) {
      direction = -1
    }

    if (direction === 1) {
      this.runningExtremum = Math.max(this.runningExtremum, x)
    } else if (direction === -1) {
      this.runningExtremum = Math.min(this.runningExtremum, x)
    }

    if (direction !== 0 && this.lastDirection !== 0 && direction !== this.lastDirection) {
      this.extrema.push({
        value: this.runningExtremum,
        timeMs,
        isPeak: this.lastDirection === 1,
      })

      while (this.extrema.length > this.config.peakHistorySize) {
        this.extrema.shift()
      }

      this.runningExtremum = x
    }

    if (direction !== 0) {
      this.lastDirection = direction
    }
    this.lastX = x

    this.extrema = this.extrema.filter((extremum) => (
      timeMs - extremum.timeMs <= this.config.maxHistoryAgeMs
    ))

    return this.evaluate(timeMs)
  }

  reset(): void {
    this.extrema = []
    this.lastDirection = 0
    this.lastX = 0.5
    this.runningExtremum = 0.5
    this.hasFirstSample = false
    this.activeUntilMs = 0
    this.state = {
      active: false,
      frequencyHz: 0,
      amplitude: 0,
    }
  }

  private evaluate(timeMs: number): StickhandlingState {
    if (this.extrema.length < 3) {
      this.state = this.resolveState(timeMs, null)
      return { ...this.state }
    }

    let periodSumMs = 0
    let periodCount = 0
    let amplitudeSum = 0
    let amplitudeCount = 0

    for (let i = 1; i < this.extrema.length; i += 1) {
      if (i >= 2 && this.extrema[i].isPeak === this.extrema[i - 2].isPeak) {
        const periodMs = this.extrema[i].timeMs - this.extrema[i - 2].timeMs
        if (periodMs > 50) {
          periodSumMs += periodMs
          periodCount += 1
        }
      }

      if (this.extrema[i].isPeak !== this.extrema[i - 1].isPeak) {
        amplitudeSum += Math.abs(this.extrema[i].value - this.extrema[i - 1].value)
        amplitudeCount += 1
      }
    }

    if (periodCount === 0 || amplitudeCount === 0) {
      this.state = this.resolveState(timeMs, null)
      return { ...this.state }
    }

    const avgPeriodMs = periodSumMs / periodCount
    const frequencyHz = 1000 / avgPeriodMs
    const amplitude = amplitudeSum / amplitudeCount
    const isDetected = frequencyHz >= this.config.minFrequencyHz
      && frequencyHz <= this.config.maxFrequencyHz
      && amplitude >= this.config.minAmplitude

    this.state = this.resolveState(timeMs, {
      active: isDetected,
      frequencyHz,
      amplitude,
    })
    return { ...this.state }
  }

  private resolveState(
    timeMs: number,
    detection: StickhandlingState | null,
  ): StickhandlingState {
    if (detection?.active) {
      this.activeUntilMs = timeMs + this.config.cooldownMs
      return detection
    }

    if (timeMs <= this.activeUntilMs) {
      return {
        active: true,
        frequencyHz: this.state.frequencyHz,
        amplitude: this.state.amplitude,
      }
    }

    if (detection) {
      return detection
    }

    return {
      active: false,
      frequencyHz: 0,
      amplitude: 0,
    }
  }
}
