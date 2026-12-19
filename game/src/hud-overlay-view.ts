import { GameState } from './game-state'
import type { Announcer } from './announcer'
import type { PlayerProfile } from './profiles'
import { elapsedClock, hudMarkup, plainCallout, punch, show, updateText } from './hud-overlay-parts'
import { formatProfileLabel } from './overlay-utils'
import { reducedEffects } from './graphics-settings'
import { PAUSE_RESUME_INPUT_WINDOW_MS } from './runtime-config'

interface HudOverlayViewOptions {
  root: HTMLDivElement
  onMenu?: () => void
}

export class HudOverlayView {
  private readonly hud = document.createElement('div')
  private readonly nodes = new Map<string, HTMLElement>()
  private lastScore = -1
  private lastCoin = 0
  private lastLives = 0
  private lastStreak = -1
  private lastMultiplier = -1

  constructor({ root, onMenu }: HudOverlayViewOptions) {
    this.hud.hidden = true
    this.hud.className = 'hud'
    this.hud.innerHTML = hudMarkup
    this.el('.leave-lesson').onclick = this.el('.recovery button').onclick = onMenu ?? null
    const signal = this.el('.signal button')
    const latency = this.el('#latency')
    signal.onclick = () => {
      latency.hidden = !latency.hidden
      signal.setAttribute('aria-expanded', String(!latency.hidden))
    }
    root.append(this.hud)
  }

  private el(selector: string): HTMLElement {
    let node = this.nodes.get(selector)
    if (!node) {
      node = this.hud.querySelector<HTMLElement>(selector)!
      this.nodes.set(selector, node)
    }
    return node
  }

  update(state: GameState, announcer: Announcer, profile: PlayerProfile | null): void {
    const { screen, now } = state
    const playing = screen === 'playing'
    const practice = screen === 'tutorial'
    const paused = screen === 'paused'
    const counting = screen === 'countdown'
    const go = playing && state.elapsed < 640
    show(this.hud, playing || practice || paused || counting)
    if (this.hud.hidden) return
    const name = profile ? formatProfileLabel(profile, true) : state.playerName
    show(this.el('.scoreboard'), playing)
    show(this.el('.lesson'), practice)
    show(this.el('.leave-lesson'), practice)
    show(this.el('.lost-tracking'), paused)
    show(this.el('.countdown'), counting || go)
    if (paused) updateText(this.el('.recovery p'), state.trackingRecoveryText)
    if (counting || go) {
      const remaining = Math.max(0, state.countdownEnd - now)
      this.el('.countdown').classList.toggle('go', go)
      updateText(this.el('.drop-name'), name ? `Get ready, ${name}` : 'Get ready')
      const number = this.el('.dial strong')
      if (updateText(number, go ? 'Go!' : String(Math.max(1, Math.ceil(remaining / 1000))))) punch(number, 1.32, 310)
      const sweep = this.el('.sweep')
      sweep.style.strokeDashoffset = reducedEffects() ? '0' : String(1 - ((remaining - 1) % 1000 + 1) / 1000)
    }
    if (practice) {
      const instruction = plainCallout(state.tutorialText)
      updateText(this.el('.lesson strong'), instruction)
      show(this.el('.lane-hint'), !state.trackerConnected && instruction.startsWith('Move left'))
    }
    if (playing) this.updateScoreboard(state, name)

    const hasSignal = state.lastInputTime > 0 && (playing || practice)
    show(this.el('.signal'), hasSignal)
    if (hasSignal) {
      const fresh = state.confidence >= .5 && now - state.lastInputTime < PAUSE_RESUME_INPUT_WINDOW_MS
      this.el('.signal').classList.toggle('searching', !fresh)
      updateText(this.el('.signal strong'), fresh ? 'Tracking' : 'Searching for ball')
      if (!this.el('#latency').hidden) updateText(this.el('#latency'), state.latencyBreakdown || 'Waiting for timing data')
    }

    show(this.el('.handling'), playing && state.touchStreak > 0)
    if (state.touchStreak > 0) updateText(this.el('.handling b'), 'Stickhandling ×' + state.touchStreak)
    show(this.el('.deke'), playing && state.elapsed >= GameState.DEKE_UNLOCK_MS - 10000)
    if (!this.el('.deke').hidden) this.updateDeke(state)

    const hit = playing && now - state.lastHitTime < 700
    const combo = playing && state.comboText && now < state.comboTextUntil
    show(this.el('.ice-flash'), hit)
    const text = hit ? 'Hit · Lane blocked' : combo ? state.comboText : playing && !go ? announcer.getCurrentText() : ''
    const callout = this.el('.callout')
    show(callout, !!text)
    if (text) {
      callout.classList.toggle('hit', hit)
      callout.classList.toggle('bonus', !!combo && !hit)
      const label = this.el('.callout strong')
      if (updateText(label, plainCallout(text))) punch(label, 1.2)
    }
  }

  private updateScoreboard(state: GameState, name: string): void {
    const score = this.el('.score')
    if (state.score !== this.lastScore) {
      updateText(score, state.score.toLocaleString())
      if (state.lastCoinCollectTime > this.lastCoin) punch(score, 1.19)
      this.lastScore = state.score
      this.lastCoin = state.lastCoinCollectTime
    }
    if (state.lives !== this.lastLives) {
      const lives = this.el('.lives')
      Array.from(lives.children).forEach((heart, index) => heart.classList.toggle('lost', index >= state.lives))
      lives.setAttribute('aria-label', state.lives + ' lives remaining')
      if (state.lives < this.lastLives) punch(lives, 1.2)
      this.lastLives = state.lives
    }
    if (state.coinStreak !== this.lastStreak || state.multiplier !== this.lastMultiplier) {
      const multiplier = this.el('.multiplier')
      updateText(multiplier, state.multiplier + '×')
      if (state.multiplier > this.lastMultiplier && this.lastMultiplier > 0) punch(multiplier, 1.4, 380)
      const goal = GameState.STREAK_FOR_MULTIPLIER
      const count = state.multiplier === GameState.MAX_MULTIPLIER ? goal : state.coinStreak
      const streak = this.el('.streak')
      streak.setAttribute('aria-valuemax', String(goal))
      streak.setAttribute('aria-valuenow', String(count))
      this.el('.streak i').style.transform = `scaleX(${count / goal})`
      this.lastStreak = state.coinStreak
      this.lastMultiplier = state.multiplier
    }
    updateText(this.el('.timer'), elapsedClock(state.elapsed))
    updateText(this.el('.pace b'), state.speed.toFixed(1) + '×')
    updateText(this.el('.player'), name || 'Score')
  }

  private updateDeke(state: GameState): void {
    const remaining = state.isDekeUnlocked ? state.dekeCooldownUntil - state.now : GameState.DEKE_UNLOCK_MS - state.elapsed
    const text = state.isDekeInvincible ? 'Deke active' : state.isDekeReady ? '↓ Deke ready' : `Deke in ${Math.ceil(Math.max(0, remaining) / 1000)}s`
    updateText(this.el('.deke b'), text)
    this.el('.deke').classList.toggle('ready', state.isDekeReady)
    this.el('.deke').classList.toggle('active', state.isDekeInvincible)
    const progress = 1 - Math.min(1, Math.max(0, remaining / GameState.DEKE_COOLDOWN_MS))
    this.el('.deke i').style.transform = `scaleX(${progress})`
  }
}
