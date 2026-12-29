import type { GameState } from './game-state'
import type { PlayerProfile } from './profiles'
import { celebrate, resultMarkup } from './game-over-overlay-parts'
import { easeOutCubic, formatProfileLabel } from './overlay-utils'
import { reducedEffects } from './graphics-settings'
import { elapsedClock, updateText } from './hud-overlay-parts'
import { icon } from './icons'
import { showStarCard } from './star-card'

const GAME_OVER_SCORE_COUNT_MS = 1200

export function formatGameDuration(elapsedMs: number): string {
  const totalSeconds = Math.max(1, Math.floor(elapsedMs / 1000))
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  if (minutes === 0) return `${seconds}s`
  return `${minutes}:${String(seconds).padStart(2, '0')}`
}

export function buildGameOverMessage(
  playerName: string,
  elapsedMs: number,
  isHighScore: boolean,
): string {
  const seconds = Math.max(1, Math.floor(elapsedMs / 1000))

  if (isHighScore) {
    return `${playerName} set a new personal best in ${formatGameDuration(elapsedMs)}.`
  }
  if (seconds < 15) {
    return `Nice try! You lasted ${seconds}s. Switch lanes early to dodge the next obstacle.`
  }
  if (seconds < 30) {
    return `Good shift. You stayed on the ice for ${seconds}s.`
  }
  if (seconds < 60) {
    return `Strong effort. You held on for ${seconds}s. Try a longer coin streak next time.`
  }
  return `Great run. You stayed on the ice for ${formatGameDuration(elapsedMs)}.`
}

interface GameOverOverlayViewOptions {
  root: HTMLDivElement
  onReplay: () => void
  onMenu: () => void
}


export class GameOverOverlayView {
  readonly overlay = document.createElement('div')
  private readonly score: HTMLElement
  private readonly menuProgress: HTMLElement
  private readonly replayProgress: HTMLElement
  private readonly center: HTMLElement
  private start = 0

  constructor(options: GameOverOverlayViewOptions) {
    this.overlay.className = 'finish'
    this.overlay.hidden = true
    this.overlay.innerHTML = resultMarkup
    this.score = this.overlay.querySelector('.result-score')!
    this.menuProgress = this.overlay.querySelector('.menu i')!
    this.replayProgress = this.overlay.querySelector('.replay i')!
    this.center = this.overlay.querySelector('.result-center')!
    this.overlay.querySelector<HTMLButtonElement>('.menu')!.onclick = options.onMenu
    this.overlay.querySelector<HTMLButtonElement>('.replay')!.onclick = options.onReplay
    options.root.append(this.overlay)
  }

  update(state: GameState, profile: PlayerProfile | null): void {
    if (state.screen !== 'game_over') {
      if (!this.overlay.hidden) this.overlay.hidden = true
      return
    }
    if (this.overlay.hidden) this.enter(state, profile)
    const t = reducedEffects() ? 1 : Math.min(1, Math.max(0, (state.now - this.start) / GAME_OVER_SCORE_COUNT_MS))
    updateText(this.score, Math.round(state.score * easeOutCubic(t)).toLocaleString())
    this.overlay.classList.toggle('has-tracker', state.trackerConnected)
    this.center.hidden = !state.trackerConnected || state.gameOverCentered
    const { gameOverAction: action, gameOverActionProgress: progress } = state
    this.menuProgress.style.transform = `scaleX(${action === 'menu' ? progress : 0})`
    this.replayProgress.style.transform = `scaleX(${action === 'replay' ? progress : 0})`
  }

  private enter(state: GameState, profile: PlayerProfile | null): void {
    this.start = state.now
    const record = state.isNewHighScore && state.score > 0
    const name = profile ? formatProfileLabel(profile) : state.playerName || 'Guest'
    this.overlay.classList.toggle('record', record)
    showStarCard(this.overlay, profile, record)
    this.overlay.querySelector('.result-flag')!.innerHTML = record
      ? icon('trophy') + `<span>${state.isTopScore ? 'New high score' : 'New personal best'}</span>` : '<span>Final score</span>'
    this.overlay.querySelector('.result-time')!.textContent = elapsedClock(state.elapsed)
    this.overlay.querySelector('.result-speed')!.textContent = state.speed.toFixed(1) + '×'
    this.overlay.querySelector('.result-best')!.textContent = state.highScore.toLocaleString()
    this.overlay.querySelector('.result-message')!.textContent = buildGameOverMessage(name, state.elapsed, record)
    const confetti = this.overlay.querySelector<HTMLElement>('.confetti')!
    confetti.replaceChildren()
    if (record && !reducedEffects()) celebrate(confetti)
    this.overlay.hidden = false
  }
}
