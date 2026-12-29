import { GameState } from './game-state'
import { cameraFacingPlayer } from './camera-perspective'
import { GameRuntime } from './game-runtime'
import { Renderer } from './renderer'
import { InputManager } from './input'
import { createObstaclePool } from './obstacles'
import { createCoinPool } from './coins'
import { initAudio, isAudioMuted, onSoundChange, playSound, unmuteAudio } from './audio'
import { MusicPlayer, musicQuiet } from './music'
import { musicLibrary } from './music-library'
import { findProfile, loadProfiles, recordPenaltyResult, recordRushResult, recordStickhandleResult } from './profiles'
import { PENALTY_SHOTS, type PenaltyMode } from './penalty-series'
import { Announcer } from './announcer'
import { OverlayController } from './ui-overlay'
import { RunScoringSystem } from './run-scoring-system'
import { PAUSE_RESUME_INPUT_WINDOW_MS } from './runtime-config'
import { TutorialSession } from './tutorial-session'
import { reportOnce } from './report-once'

export class GameSessionController {
  readonly state: GameState

  private readonly renderer: Renderer
  private readonly runtime: GameRuntime
  private readonly input: InputManager
  private readonly announcer = new Announcer()
  private readonly scoring: RunScoringSystem
  private readonly tutorial: TutorialSession
  private readonly overlay: OverlayController

  private readonly music = new MusicPlayer(musicLibrary, () => new Audio(), () => !isAudioMuted())
  private audioReady = false
  private lastTime = performance.now()

  constructor(canvas: HTMLCanvasElement) {
    this.state = new GameState()
    this.state.cameraFacingPlayer = cameraFacingPlayer()
    this.renderer = new Renderer(canvas)
    this.input = new InputManager(this.state, {
      onLatencyExportRequested: () => this.exportLatencyCsv(),
      onStartRequested: (now) => this.startNewRun(now),
      onReplayRequested: (now) => this.startNewRun(now),
      onPenaltyRequested: mode => this.startPenalty(mode),
      onRushRequested: () => this.startRush(),
      onStickhandleRequested: () => this.startStickhandle(),
      onMenuRequested: () => this.returnToMainMenu(),
    })
    this.scoring = new RunScoringSystem(this.state, this.announcer)
    this.tutorial = new TutorialSession(this.state, this.announcer)
    this.runtime = new GameRuntime(this.state, {
      announcer: this.announcer,
      input: this.input,
      scoring: this.scoring,
      tutorial: this.tutorial,
    })
    this.overlay = new OverlayController({
      onReplay: () => this.startNewRun(performance.now()),
      onPenalty: mode => this.startPenalty(mode),
      onRush: () => this.startRush(),
      onStickhandle: () => this.startStickhandle(),
      onMenu: () => this.returnToMainMenu(),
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
    this.beginTutorial()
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

    // With the sound left on last time, music can only begin after the first interaction with the page.
    const startMusic = () => this.music.unblock()
    window.addEventListener('keydown', startMusic)
    window.addEventListener('pointerdown', startMusic)
    // Turning the sound on starts the music within that press. Some browsers allow play() nowhere else.
    onSoundChange(() => this.music.update(musicQuiet(this.state), 0))
    window.addEventListener('keydown', ensureAudio, { once: true })
    window.addEventListener('click', ensureAudio, { once: true })
  }

  private readonly gameLoop = (frameTime: number): void => {
    // Ask for the next frame first: a fault in this one must not stop the game.
    requestAnimationFrame(this.gameLoop)
    try {
      this.frame(frameTime)
    } catch (error) {
      reportOnce('A frame', error)
    }
  }

  private frame(frameTime: number): void {
    // Use display cadence for motion. A packet delivered before this callback
    // can be newer than the browser's frame timestamp, so compare input ages
    // against the same live clock used by the WebSocket handler.
    const frameGap = Math.max(0, frameTime - this.lastTime)
    const dt = Math.min(frameGap, 50)
    this.lastTime = frameTime

    // Use real elapsed time for timed modes, even below 20 fps. Leave gaps
    // longer than the freshness window (e.g. a suspended tab) out of play.
    const { screen } = this.state
    const timed = screen === 'stickhandle' || screen === 'rush' || screen === 'penalty'
    const trackedTime = frameGap <= PAUSE_RESUME_INPUT_WINDOW_MS ? frameGap : 0
    this.runtime.update(performance.now(), timed ? trackedTime : dt)
    this.renderer.render(this.state, dt)
    this.overlay.update(this.state, this.announcer)
    this.input.recordRenderedFrame(performance.now())
    this.music.update(musicQuiet(this.state), dt)
  }

  private startNewRun(now: number): void {
    this.resetSessionSystems()

    const profile = findProfile(this.state.playerName)
    if (profile && !profile.tutorialComplete) {
      this.beginTutorial()
      return
    }

    this.state.startCountdown(now)
  }

  private startRush(): void {
    this.resetSessionSystems()
    const profile = findProfile(this.state.playerName)
    this.state.startRush(profile?.rushBest, event => {
      const run = this.state.rush!
      if (event === 'tick') playSound('countdown')
      if (event === 'attack') playSound(run.wave === 1 ? 'go' : 'deke')
      if (event === 'cross') playSound('coin')
      if (event === 'clear') playSound('combo')
      if (event === 'hit') playSound('hit')
      if (event === 'complete' && profile) recordRushResult(profile.name, run.score)
    })
  }

  private startStickhandle(): void {
    if (!this.state.trackerConnected) return
    this.resetSessionSystems()
    const profile = findProfile(this.state.playerName)
    this.state.startStickhandle(profile?.stickhandleBest, event => {
      if (event === 'tick') playSound('countdown')
      if (event === 'go') playSound('go')
      if (event === 'complete' && profile && this.state.stickhandle?.newBest) {
        recordStickhandleResult(profile.name, this.state.stickhandle.count)
      }
    })
  }

  private startPenalty(mode: PenaltyMode = 'solo'): void {
    this.resetSessionSystems()
    // The duel has its own two-player score, independent of the menu selection.
    const profile = mode === 'solo' ? findProfile(this.state.playerName) : undefined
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
    }, mode)
  }

  private returnToMainMenu(): void {
    this.resetSessionSystems()
    this.state.reset()
  }

  private beginTutorial(): void {
    this.resetSessionSystems()
    this.tutorial.start(performance.now())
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
