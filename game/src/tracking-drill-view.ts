import type { GameState } from './game-state'
import { TrackingDrill } from './tracking-drill'
import { icon } from './icons'
import { updateText } from './hud-overlay-parts'
import { saveCameraDirection } from './camera-perspective'
import { pauseGuidance } from './tracking-recovery'
import { TRACKING_CONFIDENCE_MIN } from './runtime-config'

export class TrackingDrillView {
  private readonly root = document.createElement('div')
  private readonly instruction: HTMLElement
  private readonly progress: HTMLElement
  private readonly signal: HTMLElement
  private readonly dot: HTMLElement
  private readonly target: HTMLElement
  private readonly ticks: HTMLElement
  private readonly connection: HTMLElement
  private readonly timing: HTMLElement
  private readonly direction: HTMLElement
  private readonly swap: HTMLButtonElement
  private readonly feet: HTMLElement
  private readonly explainer: HTMLElement
  private state?: GameState
  private model = new TrackingDrill()
  private wasVisible = false

  constructor(parent: HTMLElement, onMenu: () => void) {
    this.root.className = 'drill'
    this.root.style.display = 'none'
    this.root.innerHTML = `
      <section>
        <h1>Check tracking</h1>
        <p class="drill-hint" role="status"></p>
        <div class="drill-stats">
          <strong></strong>
          <div class="ticks" aria-hidden="true"></div>
          <span>${icon('track')} Signal availability <b></b></span>
        </div>
        <div class="tracking-pad" aria-hidden="true">
          <span>Left</span><span>Center</span><span>Right</span>
          <div class="drill-target">${icon('track')}</div>
          <b class="drill-feet" hidden>You</b>
          <div class="detected-dot"></div>
        </div>
        <div class="drill-perspective">
          <strong></strong>
          <small class="drill-timing" title="Recent input rate and estimated delay from camera capture to game render"></small>
          <span></span>
          <button class="drill-swap" aria-label="Swap left and right">⇄ Swap L/R</button>
        </div>
        <p class="drill-explainer"></p>
        <div class="drill-actions">
          <button class="secondary">${icon('back')}Back to menu</button>
          <button class="action">${icon('replay')}Try again</button>
        </div>
      </section>`
    this.instruction = this.root.querySelector('.drill-hint')!
    this.progress = this.root.querySelector('.drill-stats strong')!
    this.signal = this.root.querySelector('.drill-stats b')!
    this.dot = this.root.querySelector('.detected-dot')!
    this.target = this.root.querySelector('.drill-target')!
    this.ticks = this.root.querySelector('.ticks')!
    this.connection = this.root.querySelector('.drill-perspective strong')!
    this.timing = this.root.querySelector('.drill-timing')!
    this.direction = this.root.querySelector('.drill-perspective span')!
    this.feet = this.root.querySelector('.drill-feet')!
    this.explainer = this.root.querySelector('.drill-explainer')!
    this.swap = this.root.querySelector('.drill-swap')!
    this.swap.onclick = () => {
      const state = this.state
      if (!state || state.playerView) return
      state.cameraFacingPlayer = !state.cameraFacingPlayer
      state.rawX = 1 - state.rawX
      saveCameraDirection(state.cameraFacingPlayer)
      this.model = new TrackingDrill()
    }
    this.ticks.innerHTML = '<i></i>'.repeat(this.model.total)
    this.root.querySelector<HTMLButtonElement>('.secondary')!.onclick = onMenu
    this.root.querySelector<HTMLButtonElement>('.action')!.onclick = () => { this.model = new TrackingDrill() }
    parent.append(this.root)
  }

  update(state: GameState): void {
    const visible = state.screen === 'calibrating'
    if (visible !== this.wasVisible) {
      this.root.style.display = visible ? 'flex' : 'none'
      this.wasVisible = visible
      if (visible) this.model = new TrackingDrill()
    }
    if (!visible) return
    this.state = state
    const result = this.model.update(state.now, {
      x: state.rawX, y: state.rawY, confidence: state.confidence, sampleTime: state.lastInputTime,
      paused: !state.trackerConnected || !!state.trackingPause,
    })
    const receiving = state.trackerConnected && result.fresh
    const pause = receiving ? state.trackingPause : undefined
    const preview = receiving && !result.visible && state.cameraConfidence >= TRACKING_CONFIDENCE_MIN
    let hint = result.instruction
    let status = result.visible ? 'Tracking live' : 'iPhone connected'
    let help = 'The blue dot follows the ball. Signal availability shows how often tracking works after the first detection. No video or movement history is saved.'
    if (!state.trackerConnected) {
      status = state.relayConnected ? 'No iPhone' : 'Game offline'
      hint = state.relayConnected ? 'Open PuckTracker and connect to this Mac in Settings.' : 'Reconnecting to the game server…'
      help = 'Plug the iPhone into this Mac, or put both on the same Wi-Fi. In PuckTracker, enter the Mac’s name ending in .local and tap Reconnect Now.'
    } else if (!result.fresh) {
      status = 'Waiting for camera'
      hint = 'Keep PuckTracker open on the iPhone and check camera access.'
    } else if (pause) {
      status = 'Input paused'
      hint = pauseGuidance[pause]
    } else if (!result.visible && state.confidence === 0) {
      hint = 'Finish or cancel setup on the iPhone, then tap the ball in the camera view.'
    }
    if (preview) {
      status = pause ? 'Preview only' : 'Weak signal'
      help = 'The amber dot shows the camera detection. Targets count when the dot turns blue.'
    }
    updateText(this.connection, status)
    this.connection.classList.toggle('live', result.visible)
    const delay = state.trackingDelayMs
    updateText(this.timing, receiving && state.inputRate > 0
      ? state.inputRate + ' Hz' + (delay !== null && delay > 0 ? ' · ~' + delay + ' ms' : '') : '')
    updateText(this.direction, state.playerView ? 'Player view · Set on iPhone' :
      state.cameraFacingPlayer ? 'Camera facing you' : 'Camera behind you')
    this.feet.hidden = !state.playerView
    this.swap.hidden = state.playerView
    updateText(this.explainer, help)
    updateText(this.instruction, hint)
    this.dot.hidden = !result.visible && !preview
    this.dot.classList.toggle('preview', preview)
    if (!this.dot.hidden) {
      // Intentionally display the raw sample, with no CSS easing or interpolation.
      this.dot.style.left = state.rawX * 100 + '%'
      this.dot.style.top = (state.playerView ? 1 - state.rawY : state.rawY) * 100 + '%'
    }
    this.target.style.left = this.model.target * 100 + '%'
    this.target.hidden = this.model.complete
    if (updateText(this.progress, this.model.progress + ' targets')) {
      Array.from(this.ticks.children).forEach((tick, i) => tick.classList.toggle('done', i < this.model.step))
    }
    updateText(this.signal, this.model.hasSignal ? Math.round(this.model.availability * 100) + '%' : '—')
  }
}
