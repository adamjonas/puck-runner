import type { GameState } from './game-state'
import { celebrate } from './game-over-overlay-parts'
import { reducedEffects } from './graphics-settings'
import { show, updateText } from './hud-overlay-parts'
import { icon } from './icons'
import { encourage } from './encouragement'
import { formatProfileLabel } from './overlay-utils'
import {
  GOALS_TO_WIN, PENALTY_CONFIDENCE, PENALTY_SHOTS, type PenaltySeries,
} from './penalty-series'
import type { PlayerProfile } from './profiles'

const marks = '<i></i>'.repeat(PENALTY_SHOTS)
const markup = `
  <div class="ps-game">
    <div class="ps-bar">
      <div class="ps-mode">
        <button class="utility ps-exit" title="Back to menu (Esc)" aria-label="Back to menu">${icon('back')}</button>
        <div><span class="eyebrow">Penalty shot</span><strong class="ps-name"></strong></div>
      </div>
      <div class="ps-series">
        <strong class="ps-round"></strong>
        <div class="ps-marks" role="img">${marks}</div>
      </div>
      <div class="ps-tally">
        ${icon('goal')}
        <div><strong></strong><span class="eyebrow">${GOALS_TO_WIN} to win</span></div>
      </div>
    </div>
    <div class="ps-clock"><div><i></i></div><span>Auto shot <b></b></span></div>
    <div class="cheer ps-cheer" hidden><strong></strong><p class="cheer-line"></p></div>
    <div class="ps-guide">
      <div class="ps-message" role="status"></div>
      <div class="ps-keys">
        <button class="secondary ps-left" aria-label="Cut left" aria-keyshortcuts="ArrowLeft A">${icon('arrow')} Left</button>
        <button class="action ps-shoot" aria-label="Shoot" aria-keyshortcuts="Space ArrowDown">
          Shoot <kbd>Space</kbd>
        </button>
        <button class="secondary ps-right" aria-label="Cut right" aria-keyshortcuts="ArrowRight D">Right ${icon('arrow')}</button>
      </div>
    </div>
    <div class="ps-verdict" role="status"><strong></strong><span></span></div>
  </div>
  <div class="ps-final">
    <div class="confetti" aria-hidden="true"></div>
    <section>
      <div class="eyebrow">${icon('goal')}<span>Penalty shot</span></div>
      <h2></h2>
      <div class="ps-total"><strong></strong> / ${PENALTY_SHOTS} goals</div>
      <div class="ps-marks" role="img">${marks}</div>
      <p class="ps-summary"></p>
      <div class="result-actions">
        <div>
          <button class="secondary ps-menu" aria-keyshortcuts="Escape">${icon('back')} Main menu<i></i></button>
          <span><kbd>Esc</kbd> <span class="gesture">or hold left</span></span>
        </div>
        <div>
          <button class="action ps-replay" aria-keyshortcuts="Space Enter">${icon('replay')} Play again<i></i></button>
          <span><kbd>Space</kbd> <span class="gesture">or hold right</span></span>
        </div>
      </div>
      <p class="ps-recenter">Center the ball to enable gestures</p>
    </section>
  </div>`

function describePlay(s: PenaltySeries, ball: boolean, fresh: boolean): string {
  if (ball && !fresh) return 'Bring the ball into view'
  if (s.phase === 'ready') {
    if (ball && !s.centered) return 'Center the ball to get ready'
    return ball ? 'Move to one side, wait for the goalie to lean, then cut back to shoot' : 'Pick a side, cut back, then shoot'
  }
  // With a ball the puck is already on its way across and releases itself.
  if (s.open) return ball ? 'Open!' : 'Open! Shoot now'
  if (s.committed && s.committed === s.aim) return s.aim < 0 ? 'Cut right!' : 'Cut left!'
  return 'Wait for the goalie to lean'
}

export class PenaltyOverlay {
  private readonly root = document.createElement('div')
  private readonly nodes = new Map<string, HTMLElement>()
  private state?: GameState
  private series?: PenaltySeries
  private lastMarks = ''
  private hasCheer = false

  constructor(parent: HTMLElement, replay?: () => void, menu?: () => void) {
    this.root.className = 'penalty'
    this.root.hidden = true
    this.root.innerHTML = markup
    parent.append(this.root)
    this.el('.ps-exit').onclick = this.el('.ps-menu').onclick = menu ?? null
    this.el('.ps-replay').onclick = replay ?? null
    const play = (selector: string, action: (s: PenaltySeries) => void) => {
      const button = this.el(selector) as HTMLButtonElement
      const activate = () => {
        if (this.state?.screen === 'penalty' && this.state.penalty) action(this.state.penalty)
      }
      // Time the cut on contact, matching keydown even if a finger stays on
      // the button. Keep keyboard and assistive click activation available.
      button.onpointerdown = event => {
        if (event.button !== 0 || button.disabled) return
        event.preventDefault()
        activate()
      }
      button.onclick = event => {
        if (event.detail === 0 || !window.PointerEvent) activate()
        else button.blur()
      }
    }
    play('.ps-left', s => s.cut(-1))
    play('.ps-right', s => s.cut(1))
    play('.ps-shoot', s => s.shoot())
  }

  private el(selector: string): HTMLElement {
    let el = this.nodes.get(selector)
    if (!el) {
      el = this.root.querySelector<HTMLElement>(selector)!
      this.nodes.set(selector, el)
    }
    return el
  }

  update(state: GameState, profile: PlayerProfile | null): void {
    const s = state.penalty
    show(this.root, !!s && state.screen === 'penalty')
    if (!s || this.root.hidden) return
    if (this.series !== s) {
      this.series = s
      this.state = state
      this.lastMarks = ''
      updateText(this.el('.ps-name'), profile ? formatProfileLabel(profile) : 'Guest')
      const cheer = encourage(profile, 'penalty')
      this.hasCheer = !!cheer
      updateText(this.el('.ps-cheer strong'), profile ? 'Get ready, ' + formatProfileLabel(profile) : '')
      updateText(this.el('.ps-cheer .cheer-line'), cheer)
      this.el('.ps-final').hidden = true
      this.el('.confetti').replaceChildren()
    }
    const done = s.phase === 'complete'
    show(this.el('.ps-game'), !done)
    const marksKey = s.attempt + '/' + s.results.length
    if (this.lastMarks !== marksKey) {
      this.lastMarks = marksKey
      this.updateMarks(s)
      updateText(this.el('.ps-round'), 'Shot ' + s.attempt + ' / ' + PENALTY_SHOTS)
      updateText(this.el('.ps-tally strong'), s.goals + (s.goals === 1 ? ' goal' : ' goals'))
      const target = s.won ? 'Win secured' : s.goalieWon ? 'Goalie wins' : (GOALS_TO_WIN - s.goals) + ' to win'
      updateText(this.el('.ps-tally .eyebrow'), target)
    }
    if (done) {
      if (this.el('.ps-final').hidden) this.finish(s, profile)
      this.el('.ps-final').classList.toggle('has-tracker', state.trackerConnected)
      show(this.el('.ps-recenter'), state.trackerConnected && !s.centered)
      const progress = state.gameOverActionProgress
      this.el('.ps-menu i').style.transform = 'scaleX(' + (state.gameOverAction === 'menu' ? progress : 0) + ')'
      this.el('.ps-replay i').style.transform = 'scaleX(' + (state.gameOverAction === 'replay' ? progress : 0) + ')'
      return
    }
    const playing = s.phase === 'approach'
    const active = playing || s.phase === 'ready'
    const ball = s.controls === 'ball' || (!s.controls && state.trackerConnected)
    const fresh = state.trackingFresh(PENALTY_CONFIDENCE)
    show(this.el('.ps-guide'), active)
    // Encouragement is for the wait before the first shot. It sits where the shot clock will be.
    show(this.el('.ps-cheer'), this.hasCheer && s.phase === 'ready' && !s.results.length)
    show(this.el('.ps-clock'), playing)
    show(this.el('.ps-verdict'), s.phase === 'result')
    if (active) {
      const open = s.open && (!ball || fresh)
      this.root.classList.toggle('is-open', open)
      this.root.classList.toggle('with-ball', ball)
      this.el('.ps-left').classList.toggle('picked', s.aim < 0)
      this.el('.ps-right').classList.toggle('picked', s.aim > 0)
      // A ball has no shot gesture, so its player sees the two sides only.
      const shoot = this.el('.ps-shoot') as HTMLButtonElement
      show(shoot, !ball)
      shoot.disabled = !playing
      updateText(this.el('.ps-message'), describePlay(s, ball, fresh))
      if (playing) {
        updateText(this.el('.ps-clock b'), (Math.ceil(s.remainingMs / 100) / 10).toFixed(1) + 's')
        this.el('.ps-clock i').style.transform = 'scaleX(' + (1 - s.progress) + ')'
        this.el('.ps-clock').classList.toggle('urgent', s.remainingMs <= 1200)
      }
    } else if (s.phase === 'result' && s.shot) {
      this.el('.ps-verdict').classList.toggle('goal', s.shot.goal)
      updateText(this.el('.ps-verdict strong'), s.shot.goal ? 'Goal!' : 'Saved')
      updateText(this.el('.ps-verdict span'), s.shot.feedback)
    }
  }

  private updateMarks(s: PenaltySeries): void {
    const description = s.results.map(goal => goal ? 'Goal' : 'Save').join(', ')
    for (const row of this.root.querySelectorAll('.ps-marks')) {
      row.setAttribute('aria-label', description || 'No shots taken')
      Array.from(row.children).forEach((mark, i) => {
        const result = s.results[i]
        mark.className = result === undefined ? (i === s.attempt - 1 ? 'current' : '') : result ? 'in' : 'out'
        mark.innerHTML = result === undefined ? '' : icon(result ? 'check' : 'close')
      })
    }
  }

  private finish(s: PenaltySeries, profile: PlayerProfile | null): void {
    const final = this.el('.ps-final')
    final.classList.toggle('won', s.won)
    updateText(this.el('.ps-final h2'), s.goals === PENALTY_SHOTS ? 'Perfect!' : s.won ? 'You win!' : 'Goalie wins')
    updateText(this.el('.ps-total strong'), String(s.goals))
    const best = Math.max(s.previousBest, s.goals)
    const summary = profile
      ? formatProfileLabel(profile) + ' · ' + (s.goals > s.previousBest ? 'New best' : 'Best') + ' ' + best + ' / ' + PENALTY_SHOTS
      : s.won ? 'You beat the goalie!' : 'Score ' + GOALS_TO_WIN + ' to win. Wait for the lean, then cut back.'
    updateText(this.el('.ps-summary'), summary)
    if (s.won && !reducedEffects()) celebrate(this.el('.confetti'))
    final.hidden = false
  }
}
