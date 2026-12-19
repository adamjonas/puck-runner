import { GameState } from './game-state'
import { cameraFacingPlayer } from './camera-perspective'
import { GameRuntime } from './game-runtime'
import { Renderer } from './renderer'
import { InputManager } from './input'
import { createObstaclePool } from './obstacles'
import { createCoinPool } from './coins'
import { initAudio, playSound, unmuteAudio } from './audio'
import { loadProfiles, recordPenaltyResult, recordStickhandleResult } from './profiles'
import { PENALTY_SHOTS } from './penalty-series'
import { Announcer } from './announcer'
import { OverlayController } from './ui-overlay'
import { RunScoringSystem } from './run-scoring-system'
import { PAUSE_RESUME_INPUT_WINDOW_MS } from './runtime-config'
import { TutorialSession } from './tutorial-session'

export class GameSessionController {
  readonly state: GameState

  private readonly renderer: Renderer
  private readonly runtime: GameRuntime
  private readonly input: InputManager
  private readonly announcer = new Announcer()
  private readonly scoring: RunScoringSystem
  private readonly tutorial: TutorialSession
  private readonly overlay: OverlayController

  private audioReady = false
  private lastTime = performance.now()

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.state = new GameState()
    this.state.cameraFacingPlayer = cameraFacingPlayer()
    this.renderer = new Renderer(canvas)
    this.input = new InputManager(this.state, {
      onLatencyExportRequested: () => this.exportLatencyCsv(),
      onStartRequested: (now) => this.startNewRun(now),
      onReplayRequested: (now) => this.startNewRun(now),
      onPenaltyRequested: () => this.startPenalty(),
      onStickhandleRequested: () => this.startStickhandle(),
      onMenuRequested: () => this.returnToMainMenu(),
    })
    this.scoring = new RunScoringSystem(this.state, this.announcer)
    this.tutorial = new TutorialSession(this.state, this.announcer)
    this.runtime = new GameRuntime(this.state, canvas, {
      announcer: this.announcer,
      input: this.input,
      scoring: this.scoring,
      tutorial: this.tutorial,
    })
    this.overlay = new OverlayController({
      onReplay: () => this.startNewRun(performance.now()),
      onPenalty: () => this.startPenalty(),
      onStickhandle: () => this.startStickhandle(),
      onMenu: () => this.returnToMainMenu(),
      onPractice: () => this.startPractice(),
      onTrackingCheck: () => {
        this.resetSessionSystems()
        this.state.reset()
        this.state.screen = 'calibrating'
      },
    })

    this.initializeState()
    this.connectInput()
    this.setupAudio()
  }

  start(): void {
    requestAnimationFrame(this.gameLoop)
  }

  startTutorial(): void {
    this.beginTutorial(false)
  }

  startPractice(): void {
    this.beginTutorial(true)
    this.state.playerName = ''
  }

  private initializeState(): void {
    const profiles = loadProfiles()
    if (profiles.length > 0) {
      this.state.highScore = Math.max(...profiles.map((profile) => profile.highScore))
    }

    this.state.obstacles = createObstaclePool()
    this.state.coins = createCoinPool()
  }

  private connectInput(): void {
    this.input.connect()
    this.input.setupKeyboard()
  }

  private setupAudio(): void {
    const ensureAudio = () => {
      if (!this.audioReady) {
        initAudio()
        this.audioReady = true
      }
    }

    window.addEventListener('keydown', ensureAudio, { once: true })
    window.addEventListener('click', ensureAudio, { once: true })
  }

  private readonly gameLoop = (frameTime: number): void => {
    // Use display cadence for motion. A packet delivered before this callback
    // can be newer than the browser's frame timestamp, so compare input ages
    // against the same live clock used by the WebSocket handler.
    const frameGap = Math.max(0, frameTime - this.lastTime)
    const dt = Math.min(frameGap, 50)
    this.lastTime = frameTime

    // Keep the one-minute clock accurate on slow displays. Leave gaps longer
    // than the freshness window (e.g. a suspended tab) out of counted time.
    const trackedTime = frameGap <= PAUSE_RESUME_INPUT_WINDOW_MS ? frameGap : 0
    this.runtime.update(performance.now(), this.state.screen === 'stickhandle' ? trackedTime : dt)
    this.renderer.render(this.state, dt)
    this.input.recordRenderedFrame(performance.now())
    this.overlay.update(this.state, this.announcer)

    requestAnimationFrame(this.gameLoop)
  }

  private startNewRun(now: number): void {
    this.resetSessionSystems()

    const name = this.state.playerName
    if (name) {
      const profiles = loadProfiles()
      const profile = profiles.find(
        (candidate) => candidate.name.toLowerCase() === name.toLowerCase(),
      )
      if (profile && !profile.tutorialComplete) {
        this.beginTutorial(false)
        return
      }
    }

    this.state.startCountdown(now)
  }

  private startStickhandle(): void {
    if (!this.state.trackerConnected) return
    this.resetSessionSystems()
    const profile = loadProfiles().find(p => p.name === this.state.playerName)
    this.state.startStickhandle(profile?.stickhandleBest, event => {
      if (event === 'tick') playSound('countdown')
      if (event === 'go') playSound('go')
      if (event === 'complete' && profile && this.state.stickhandle?.newBest) {
        recordStickhandleResult(profile.name, this.state.stickhandle.count)
      }
    })
  }

  private startPenalty(): void {
    this.resetSessionSystems()
    const profile = loadProfiles().find(p => p.name === this.state.playerName)
    this.state.startPenalty(profile?.penaltyBest, event => {
      const series = this.state.penalty!
      if (event === 'cut') playSound('deke')
      if (event === 'release') playSound('shot')
      if (event === 'ready') playSound('countdown')
      if (event === 'save' || event === 'goal') {
        playSound(event === 'goal' ? 'goal' : 'hit')
        if (profile && series.results.length === PENALTY_SHOTS) {
          recordPenaltyResult(profile.name, series.goals)
        }
      }
    })
  }

  private returnToMainMenu(): void {
    this.resetSessionSystems()
    this.state.reset()
  }

  private beginTutorial(isPractice: boolean): void {
    this.resetSessionSystems()
    const now = performance.now()
    this.tutorial.start(isPractice, now)
  }

  private exportLatencyCsv(): void {
    this.input.exportLatencyCsv()
  }

  private resetSessionSystems(): void {
    unmuteAudio()
    this.scoring.resetSession()
    this.tutorial.reset()
    this.input.resetTrackingState()
  }
}
