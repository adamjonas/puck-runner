import type { TrackingInput } from '@shared/protocol'
import { toPlayerInput } from './camera-perspective'
import type { GameState } from './game-state'
import {
  resolveControllableTracking,
  resolveGameOverActionLane,
} from './input-rules'
import { PAUSE_RESUME_INPUT_WINDOW_MS, recentTrackingSample, TRACKING_CONFIDENCE_MIN, TRACKING_CONFIDENCE_SOLID } from './runtime-config'
import { LatencyProfiler } from './latency-profiler'
import { KeyboardInput } from './keyboard-input'
import type { PenaltyMode } from './penalty-series'
import { TrackerConnection } from './tracker-connection'
import { resolveTouchDelta } from './scoring-rules'

/**
 * Input manager: handles WebSocket input from iPhone tracker + keyboard fallback.
 *
 * Input flow:
 *   iPhone ──WS──▶ Vite relay ──WS──▶ InputManager ──▶ GameState
 *   Keyboard ──────────────────────────▶ InputManager ──▶ GameState
 *
 * Pipeline: WS → validation (TrackerConnection) → state
 *
 * `state.rawX`/`rawY` are the phone's own filtered point. Nothing here predicts
 * ahead of it: the views that draw the point (tracking drill, Stickhandle rink)
 * must show a reversal the moment the phone reports it.
 */

interface InputManagerOptions {
  onLatencyExportRequested?: () => void
  onStartRequested?: (now: number) => void
  onReplayRequested?: (now: number) => void
  onPenaltyRequested?: (mode: PenaltyMode) => void
  onRushRequested?: () => void
  onStickhandleRequested?: () => void
  onMenuRequested?: () => void
}

export class InputManager {
  private inputCount = 0
  private inputRateTimer: number | null = null
  private _inputRate = 0
  private clockSyncTimer: number | null = null
  private clockRequestTime: number | null = null

  private readonly latencyProfiler = new LatencyProfiler()

  constructor(
    private readonly state: GameState,
    private readonly options: InputManagerOptions = {},
  ) {
    this.trackerConnection = new TrackerConnection({
      onRelayChange: connected => { this.state.relayConnected = connected },
      onTrackingInput: (input, recvTs) => this.receiveTrackingInput(input, recvTs),
      onClockSyncResponse: (message, recvTs) => {
        // The relay broadcasts replies to all tabs, each with its own clock.
        if (message.t1 !== this.clockRequestTime) return
        this.clockRequestTime = null
        this.state.trackerConnected = true
        this.latencyProfiler.recordClockSyncResponse(message, recvTs)
        if (!this.latencyProfiler.hasClockSync()) this.state.trackingDelayMs = null
        this.state.latencyBreakdown = this.latencyProfiler.getStatusText()
      },
      onTrackerConnected: () => {
        this.state.trackerConnected = true
        this.sendClockSync()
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
      onPenaltyRequested: mode => this.requestPenalty(mode),
      onRushRequested: options.onRushRequested,
      onStickhandleRequested: options.onStickhandleRequested,
      onMenuRequested: options.onMenuRequested,
    })
  }

  private readonly trackerConnection: TrackerConnection
  private readonly keyboardInput: KeyboardInput

  private requestPenalty(mode: PenaltyMode): void {
    if (this.options.onPenaltyRequested) this.options.onPenaltyRequested(mode)
    else this.state.startPenalty(0, undefined, mode)
  }

  get inputRate(): number {
    return this._inputRate
  }

  connect(): void {
    this.trackerConnection.connect()
    this.startClockSync()
  }

  private receiveTrackingInput(input: TrackingInput, recvTs: number): void {
    // A quick network hop can still carry an old shot from the phone's queue.
    const age = this.latencyProfiler.captureAge(input, recvTs)
    if (age >= PAUSE_RESUME_INPUT_WINDOW_MS) return
    this.inputRateTimer ??= recvTs
    this.latencyProfiler.recordReceived(input, recvTs)
    this.handleTrackingInput(input, recvTs, Math.max(Number.EPSILON, recvTs - age))
    this.latencyProfiler.recordApplied(input, performance.now())
  }

  /** Cancel a hold or streak even if the socket stops sending entirely. */
  expireStaleInput(now: number): void {
    if (recentTrackingSample(this.state.lastInputTime, now)) return
    if (this.state.gameOverAction) this.state.updateGameOverAction(null, 0)
    this.state.loseGameOverCenter()
    if (this.state.stickhandlingActive && !this.state.touchSimulation) this.state.resetStickhandling()
  }

  /** TrackerConnection has already validated the message. */
  private handleTrackingInput(packet: TrackingInput, now = performance.now(), sampleTime = now): void {
    const input = toPlayerInput(packet, this.state.cameraFacingPlayer)
    this.updateTrackerStatus(input, now, sampleTime)
    this.inputCount++
    if (this.state.rush) this.handleRushInput(input, now)
    else if (this.state.stickhandle) this.handleStickhandleInput(input, now)
    else if (this.state.penalty) this.handlePenaltyInput(input, now)
    else if (this.state.screen === 'game_over') this.handleRunResultInput(input, now)
    else this.handleRunnerInput(input, now)
  }

  private updateTrackerStatus(input: TrackingInput, now: number, sampleTime: number): void {
    // A new packet can arrive before the first frame after a suspended tab.
    this.expireStaleInput(now)
    this.state.syncTime(now)
    if (!recentTrackingSample(this.state.lastInputTime, now) || input.trackingPause) {
      this.state.penalty?.loseSignal()
      this.state.rush?.loseSignal()
      this.state.stickhandle?.loseSignal()
      this.state.resetStickhandling()
    }
    this.state.trackerConnected = true
    this.state.lastInputTime = sampleTime
    this.state.confidence = input.confidence
    this.state.trackingPause = input.trackingPause
    this.state.cameraConfidence = input.trackingPause ? input.cameraConfidence ?? 0 : input.confidence
    this.state.playerView = input.playerView === true
    this.state.touchSimulation = null
    if (this.state.screen !== 'playing' || input.trackingPause) this.state.touchBaseline = null
    // Preview-only detections may move the drill dot, never the game.
    if (input.confidence >= TRACKING_CONFIDENCE_MIN ||
        (this.state.screen === 'calibrating' && this.state.cameraConfidence >= TRACKING_CONFIDENCE_MIN)) {
      this.state.rawX = input.raw.x
      this.state.rawY = input.raw.y
    }
    if (!this.latencyProfiler.hasClockSync()) {
      this.state.latency = Date.now() - input.ts
      this.state.trackingDelayMs = null
      this.state.latencyBreakdown = this.latencyProfiler.getStatusText()
    }
  }

  private handleRushInput(input: TrackingInput, now: number): void {
    const run = this.state.rush!
    const minimum = run.phase === 'complete' ? TRACKING_CONFIDENCE_SOLID : TRACKING_CONFIDENCE_MIN
    if (this.state.screen !== 'rush' || input.trackingPause) run.loseSignal()
    else if (input.confidence < minimum) run.blink(this.state.lastInputTime)
    else run.track(input.lane, this.state.lastInputTime)
    if (run.phase === 'complete') {
      if (run.centered) this.handleGameOverInput(input, now)
      else this.state.updateGameOverAction(null, 0)
    }
  }

  private handleStickhandleInput(input: TrackingInput, now: number): void {
    const run = this.state.stickhandle!
    const minimum = run.phase === 'complete' ? TRACKING_CONFIDENCE_SOLID : TRACKING_CONFIDENCE_MIN
    if (this.state.screen !== 'stickhandle' || input.trackingPause) run.loseSignal()
    else if (input.confidence < minimum) run.blink(this.state.lastInputTime)
    else run.track(input.lane, this.state.lastInputTime, input.stickhandling.zoneCrossings, now)
    if (run.phase === 'complete') {
      if (run.centered) this.handleGameOverInput(input, now)
      else this.state.updateGameOverAction(null, 0)
    }
  }

  private handlePenaltyInput(input: TrackingInput, now: number): void {
    if (this.state.screen !== 'penalty') return
    const penalty = this.state.penalty!
    const side = input.lane === 'left' ? -1 : input.lane === 'right' ? 1 : 0
    penalty.track(side, input.confidence, this.state.lastInputTime)
    if (penalty.phase === 'complete') {
      if (penalty.centered) this.handleGameOverInput(input, now)
      else this.state.updateGameOverAction(null, 0)
    }
  }

  private handleRunnerInput(input: TrackingInput, now: number): void {
    if (this.state.screen === 'playing' && !input.trackingPause) {
      const delta = resolveTouchDelta({ reported: input.stickhandling.touches, baseline: this.state.touchBaseline })
      this.state.touchBaseline = delta.baseline
      if (this.state.trackingFresh()) this.state.pendingTouches += delta.paid
    }
    const trackingResolution = resolveControllableTracking({
      screen: this.state.screen,
      confidence: input.confidence,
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
        now,
      },
    })

    this.state.stickhandlingActive = trackingResolution.stickhandlingActive
    this.state.stickhandlingFrequency = trackingResolution.stickhandlingFrequency
    this.state.stickhandlingStreakStart = trackingResolution.stickhandlingStreakStart
    this.state.stickhandlingLastActiveTime = trackingResolution.stickhandlingLastActiveTime

    if (trackingResolution.shouldApplyControls) {
      this.state.setLane(input.lane, now, 'ball')
    }
  }

  private handleRunResultInput(input: TrackingInput, now: number): void {
    const seen = !input.trackingPause && input.confidence >= TRACKING_CONFIDENCE_SOLID
    if (this.state.trackGameOverCenter(seen ? input.lane : null)) this.handleGameOverInput(input, now)
    else this.state.updateGameOverAction(null, 0)
  }

  private handleGameOverInput(input: TrackingInput, now: number): void {
    const action = this.state.updateGameOverAction(
      resolveGameOverActionLane(input.lane, input.confidence),
      input.confidence,
    )

    if (action === 'replay') {
      this.keyboardInput.reset()
      if (this.state.rush) {
        if (this.options.onRushRequested) this.options.onRushRequested()
        else this.state.startRush()
      } else if (this.state.stickhandle) {
        if (this.options.onStickhandleRequested) this.options.onStickhandleRequested()
        else this.state.startStickhandle()
      } else if (this.state.penalty) {
        this.requestPenalty(this.state.penalty.mode)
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
    this.state.rush?.loseSignal()
    this.state.stickhandle?.loseSignal()
    if (this.state.gameOverAction) this.state.updateGameOverAction(null, 0)
    this.state.loseGameOverCenter()
    this.state.resetStickhandling()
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

  private sendClockSync(): void {
    if (!this.state.trackerConnected) return
    const request = this.latencyProfiler.createClockSyncRequest(performance.now())
    this.clockRequestTime = this.trackerConnection.send(request) ? request.t1 : null
  }

  private startClockSync(): void {
    if (this.clockSyncTimer !== null) return
    this.clockSyncTimer = window.setInterval(() => this.sendClockSync(), 2000)
  }
}
