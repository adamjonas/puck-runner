import type { TrackingInput } from '@shared/protocol'
import { toPlayerInput } from './camera-perspective'
import type { GameState } from './game-state'
import {
  resolveControllableTracking,
  resolveGameOverActionLane,
} from './input-rules'
import { PAUSE_RESUME_INPUT_WINDOW_MS, TRACKING_CONFIDENCE_MIN } from './runtime-config'
import { isTrackingInput } from './tracking-validation'
import { KalmanAxis } from './kalman'
import { LatencyProfiler } from './latency-profiler'
import { JitterBuffer } from './jitter-buffer'
import { KeyboardInput } from './keyboard-input'
import { TrackerConnection } from './tracker-connection'
import { resolveTouchDelta } from './scoring-rules'

/**
 * Input manager: handles WebSocket input from iPhone tracker + keyboard fallback.
 *
 * Input flow:
 *   iPhone ──WS──▶ Vite relay ──WS──▶ InputManager ──▶ GameState
 *   Keyboard ──────────────────────────▶ InputManager ──▶ GameState
 *
 * Pipeline: WS → JitterBuffer → Kalman update → state
 * Each frame: Kalman predict → state.rawX/rawY
 */

interface InputManagerOptions {
  onLatencyExportRequested?: () => void
  onStartRequested?: (now: number) => void
  onReplayRequested?: (now: number) => void
  onPenaltyRequested?: () => void
  onStickhandleRequested?: () => void
  onMenuRequested?: () => void
  /** Jitter buffer delay in ms. 0 = disabled (default). */
  jitterBufferMs?: number
}

export class InputManager {
  private inputCount = 0
  private inputRateTimer: number | null = null
  private _inputRate = 0
  private clockSyncTimer: number | null = null
  private clockRequestTime: number | null = null

  // Deke tracking
  private prevDeke = false

  // Kalman filters for position prediction (one per axis)
  private kalmanX: KalmanAxis | null = null
  private kalmanY: KalmanAxis | null = null
  private lastKalmanTime = 0

  // Jitter buffer (disabled by default)
  private readonly jitterBuffer: JitterBuffer<TrackingInput>
  private readonly latencyProfiler = new LatencyProfiler()

  constructor(
    private readonly state: GameState,
    private readonly options: InputManagerOptions = {},
  ) {
    this.jitterBuffer = new JitterBuffer(options.jitterBufferMs ?? 0)
    this.trackerConnection = new TrackerConnection({
      onRelayChange: connected => { this.state.relayConnected = connected },
      onTrackingInput: (input, recvTs) => this.receiveTrackingInput(input, recvTs),
      onClockSyncResponse: (message, recvTs) => {
        // The relay broadcasts replies to all tabs, each with its own clock.
        if (message.t1 !== this.clockRequestTime) return
        this.clockRequestTime = null
        this.state.trackerConnected = true
        this.latencyProfiler.recordClockSyncResponse(message, recvTs)
        this.state.latencyBreakdown = this.latencyProfiler.getStatusText()
      },
      onTrackerConnected: () => {
        this.state.trackerConnected = true
      },
      onTrackerDisconnected: () => {
        this.state.trackerConnected = false
        this.state.trackingPause = undefined
        this.state.cameraConfidence = 0
        this.state.playerView = false
        this.state.latencyBreakdown = ''
        this.clockRequestTime = null
        this.latencyProfiler.resetConnection()
        this.state.trackingDelayMs = null
        this.inputRateTimer = null
        this._inputRate = this.inputCount = 0
        this.state.confidence = 0
        this.resetTrackingState()
      },
    })
    this.keyboardInput = new KeyboardInput(this.state, {
      onLatencyExportRequested: options.onLatencyExportRequested,
      onStartRequested: options.onStartRequested,
      onPenaltyRequested: options.onPenaltyRequested,
      onStickhandleRequested: options.onStickhandleRequested,
      onMenuRequested: options.onMenuRequested,
    })
  }

  private readonly trackerConnection: TrackerConnection
  private readonly keyboardInput: KeyboardInput

  get inputRate(): number {
    return this._inputRate
  }

  connect(): void {
    this.trackerConnection.connect()
    this.startClockSync()
  }

  /** Route incoming input through jitter buffer or process immediately. */
  private receiveTrackingInput(input: TrackingInput, recvTs: number): void {
    // A Wi-Fi stall can release many old frames in one burst. Never replay
    // those cuts or shots as fresh player actions after a successful clock sync.
    if (this.latencyProfiler.transitTime(input, recvTs) >= PAUSE_RESUME_INPUT_WINDOW_MS) return
    this.inputRateTimer ??= recvTs
    this.latencyProfiler.recordReceived(input, recvTs)
    if (this.jitterBuffer.enabled) {
      this.jitterBuffer.push(input, performance.now())
    } else {
      this.handleTrackingInput(input)
    }
  }

  /** Consume any buffered samples. Call from game loop before updateInterpolatedPosition. */
  processBufferedInput(now: number): void {
    this.cancelStaleHold(now)
    if (!this.jitterBuffer.enabled) return
    for (const input of this.jitterBuffer.consume(now)) {
      this.handleTrackingInput(input, now)
    }
  }

  private handleTrackingInput(input: TrackingInput, now = performance.now()): void {
    if (!isTrackingInput(input)) return
    input = toPlayerInput(input, this.state.cameraFacingPlayer)
    // The first packet after a suspended tab can precede the next frame.
    this.cancelStaleHold(now)
    this.state.syncTime(now)

    const penalty = this.state.penalty
    const run = this.state.stickhandle
    if (now - this.state.lastInputTime > PAUSE_RESUME_INPUT_WINDOW_MS) {
      penalty?.loseSignal()
      run?.loseSignal()
    }
    this.state.trackerConnected = true
    this.state.lastInputTime = now
    this.state.confidence = input.confidence
    this.state.trackingPause = input.trackingPause
    this.state.cameraConfidence = input.trackingPause ? input.cameraConfidence ?? 0 : input.confidence
    this.state.playerView = input.playerView === true
    this.state.touchSimulation = null
    if (this.state.screen === 'playing') {
      const delta = resolveTouchDelta({ reported: input.stickhandling.touches, baseline: this.state.touchBaseline })
      this.state.touchBaseline = delta.baseline
      if (!input.trackingPause && input.confidence >= TRACKING_CONFIDENCE_MIN) this.state.pendingTouches += delta.paid
    } else {
      this.state.touchBaseline = null
    }
    // Preview-only detections may move the drill dot, never the gameplay predictor.
    if (input.confidence >= TRACKING_CONFIDENCE_MIN ||
        (this.state.screen === 'calibrating' && this.state.cameraConfidence >= TRACKING_CONFIDENCE_MIN)) {
      this.state.rawX = input.raw.x
      this.state.rawY = input.raw.y
    }
    this.state.latency = this.latencyProfiler.hasClockSync()
      ? this.state.latency
      : (Date.now() - input.ts)
    this.latencyProfiler.recordApplied(input, now)
    this.state.latencyBreakdown = this.latencyProfiler.getStatusText()

    if (run) {
      const minimum = run.phase === 'complete' ? 0.5 : TRACKING_CONFIDENCE_MIN
      if (this.state.screen !== 'stickhandle' || input.trackingPause || input.confidence < minimum) run.loseSignal()
      else run.track(input.lane, now)
      if (run.phase === 'complete') {
        if (run.centered) this.handleGameOverInput(input, now)
        else this.state.updateGameOverAction(null, 0)
      }
      this.inputCount++
      return
    }

    if (penalty) {
      if (this.state.screen === 'penalty') {
        // Use the phone's calibrated lanes and pull-back hysteresis directly.
        const side = input.lane === 'left' ? -1 : input.lane === 'right' ? 1 : 0
        penalty.track(side, input.deke, input.confidence, now)
        if (penalty.phase === 'complete') {
          if (penalty.centered) this.handleGameOverInput(input, now)
          else this.state.updateGameOverAction(null, 0)
        }
      }
      this.inputCount++
      return
    }

    // Feed Kalman filter with measurement (confidence scales noise)
    this.updateKalman(input.raw.x, input.raw.y, input.confidence, now)

    if (this.state.screen === 'game_over') {
      this.handleGameOverInput(input, now)
      if (input.confidence >= TRACKING_CONFIDENCE_MIN) this.prevDeke = input.deke
      this.inputCount++
      return
    }

    const trackingResolution = resolveControllableTracking({
      screen: this.state.screen,
      confidence: input.confidence,
      inputDeke: input.deke,
      prevDeke: this.prevDeke,
      now,
      stickhandling: {
        screen: this.state.screen,
        confidence: input.confidence,
        reportedActive: input.stickhandling.active,
        reportedCooldown: input.stickhandling.cooldown,
        reportedFrequency: input.stickhandling.frequency,
        currentActive: this.state.stickhandlingActive,
        currentFrequency: this.state.stickhandlingFrequency,
        streakStart: this.state.stickhandlingStreakStart,
        lastActiveTime: this.state.stickhandlingLastActiveTime,
        silkyMittsAwarded: this.state.silkyMittsAwarded,
        now,
      },
    })

    this.state.stickhandlingActive = trackingResolution.stickhandlingActive
    this.state.stickhandlingFrequency = trackingResolution.stickhandlingFrequency
    this.state.stickhandlingStreakStart = trackingResolution.stickhandlingStreakStart
    this.state.stickhandlingLastActiveTime = trackingResolution.stickhandlingLastActiveTime
    this.state.silkyMittsAwarded = trackingResolution.silkyMittsAwarded

    if (trackingResolution.shouldApplyControls) {
      this.state.setLane(input.lane, now, 'ball')

      if (trackingResolution.shouldTriggerDeke) {
        this.state.activateDeke(now)
      }
    }

    if (input.confidence >= TRACKING_CONFIDENCE_MIN) this.prevDeke = input.deke
    this.inputCount++
  }

  private cancelStaleHold(now: number): void {
    if (this.state.gameOverAction && now - this.state.lastInputTime > PAUSE_RESUME_INPUT_WINDOW_MS) {
      this.state.updateGameOverAction(null, 0)
    }
  }

  private handleGameOverInput(input: TrackingInput, now: number): void {
    const action = this.state.updateGameOverAction(
      resolveGameOverActionLane(input.lane, input.confidence),
      input.confidence,
    )

    if (action === 'replay') {
      this.keyboardInput.reset()
      if (this.state.stickhandle) {
        if (this.options.onStickhandleRequested) this.options.onStickhandleRequested()
        else this.state.startStickhandle()
      } else if (this.state.penalty) {
        if (this.options.onPenaltyRequested) this.options.onPenaltyRequested()
        else this.state.startPenalty()
      } else if (this.options.onReplayRequested) {
        this.options.onReplayRequested(now)
      } else {
        this.state.start(now)
      }
      return
    }

    if (action === 'menu') {
      this.keyboardInput.reset()
      if (this.options.onMenuRequested) {
        this.options.onMenuRequested()
      } else {
        this.state.reset()
      }
    }
  }

  /** Initialize or update Kalman filters with a new measurement. */
  private updateKalman(x: number, y: number, confidence: number, now: number): void {
    if (confidence < TRACKING_CONFIDENCE_MIN) return
    if (!this.kalmanX || !this.kalmanY || now - this.lastKalmanTime > 200) {
      this.kalmanX = new KalmanAxis(x)
      this.kalmanY = new KalmanAxis(y)
      this.lastKalmanTime = now
      return
    }

    // Predict to current time
    const dt = (now - this.lastKalmanTime) / 1000 // convert ms to seconds
    if (dt > 0) {
      this.kalmanX.predict(dt)
      this.kalmanY.predict(dt)
    }
    this.lastKalmanTime = now

    // Update with measurement (confidence scales noise)
    this.kalmanX.update(x, confidence)
    this.kalmanY.update(y, confidence)
  }

  getInterpolatedPosition(now: number): { x: number; y: number } | null {
    if (!this.kalmanX || !this.kalmanY) return null

    const age = now - this.lastKalmanTime
    if (age > 200) return null
    const dt = Math.min(0.06, Math.max(0, age / 1000))
    return {
      x: Math.min(1, Math.max(0, this.kalmanX.position + this.kalmanX.velocity * dt)),
      y: Math.min(1, Math.max(0, this.kalmanY.position + this.kalmanY.velocity * dt)),
    }
  }

  updateInterpolatedPosition(now: number): void {
    // The tracking drill must show exactly what the phone reported, even
    // during a reversal when the motion predictor is still catching up.
    if (this.state.screen === 'calibrating' || this.state.stickhandle) return
    const pos = this.getInterpolatedPosition(now)
    if (pos) {
      this.state.rawX = pos.x
      this.state.rawY = pos.y
    }
  }

  updateInputRate(now: number): void {
    if (this.inputRateTimer === null) return
    const elapsed = now - this.inputRateTimer
    if (elapsed >= 1000) {
      this._inputRate = Math.round(1000 * this.inputCount / elapsed)
      this.inputCount = 0
      this.inputRateTimer = now
    }
  }

  setupKeyboard(): void {
    this.keyboardInput.setup()
  }

  recordRenderedFrame(now: number): void {
    const snapshot = this.latencyProfiler.finalizeRenderedSamples(now)
    if (!snapshot) return

    this.state.latency = snapshot.average.totalMs
    this.state.trackingDelayMs = Math.round(snapshot.average.totalMs)
    this.state.latencyBreakdown = snapshot.summaryText
  }

  exportLatencyCsv(): void {
    const exported = this.latencyProfiler.downloadCsv()
    this.state.latencyBreakdown = exported
      ? `${this.latencyProfiler.getStatusText()} | EXPORTED CSV`
      : 'LAT no samples to export yet'
  }

  resetTrackingState(): void {
    this.state.touchBaseline = null
    this.state.penalty?.loseSignal()
    this.state.stickhandle?.loseSignal()
    if (this.state.gameOverAction) this.state.updateGameOverAction(null, 0)
    this.kalmanX = null
    this.kalmanY = null
    this.lastKalmanTime = 0
    this.prevDeke = false
    this.jitterBuffer.reset()
    this.keyboardInput.reset()
  }

  destroy(): void {
    if (this.clockSyncTimer !== null) {
      clearInterval(this.clockSyncTimer)
      this.clockSyncTimer = null
    }
    this.trackerConnection.destroy()
    this.keyboardInput.destroy()
    this.resetTrackingState()
  }

  private startClockSync(): void {
    if (this.clockSyncTimer !== null) return

    const sendSync = () => {
      const request = this.latencyProfiler.createClockSyncRequest(performance.now())
      this.clockRequestTime = this.trackerConnection.send(request) ? request.t1 : null
    }

    sendSync()
    this.clockSyncTimer = window.setInterval(sendSync, 2000)
  }
}
