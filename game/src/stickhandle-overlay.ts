import type { GameState } from './game-state'
import { celebrate } from './game-over-overlay-parts'
import { reducedEffects } from './graphics-settings'
import { punch, show, updateText } from './hud-overlay-parts'
import { icon } from './icons'
import { encourage } from './encouragement'
import { formatProfileLabel } from './overlay-utils'
import type { PlayerProfile } from './profiles'
import { showStarCard, starCardMarkup } from './star-card'
import { STICKHANDLE_MS, type StickhandleRun } from './stickhandle-run'

const markup = `
  <section class="sh-play" aria-label="Stickhandle">
    <header>
      <button class="utility sh-exit" aria-label="Back to menu" title="Back to menu (Esc)">${icon('back')}</button>
      <div><span class="eyebrow">Stickhandle</span><strong class="sh-player"></strong></div>
    </header>
    <div class="sh-board">
      <div><span class="eyebrow">Seconds</span><strong class="sh-time"></strong></div>
      <div><span class="eyebrow">Crossings</span><strong class="sh-count"></strong></div>
      <div><span class="eyebrow">Best</span><strong class="sh-best"></strong></div>
      <div class="sh-track"><i></i></div>
    </div>
    <strong class="sh-ready" role="status"></strong>
    <div class="cheer sh-cheer" hidden><strong></strong><p class="cheer-line"></p></div>
    <div class="sh-prompt" role="status">
      ${icon('arrow')}<span></span>${icon('arrow')}
    </div>
  </section>
  <div class="sh-final" hidden>${starCardMarkup}
    <div class="confetti" aria-hidden="true"></div>
    <section>
      <div class="eyebrow">${icon('handles')} Stickhandle · 60 seconds</div>
      <h2></h2>
      <div class="sh-total"><strong></strong><span></span></div>
      <p class="sh-summary"></p>
      <div class="result-actions">
        <div>
          <button class="secondary sh-menu" aria-keyshortcuts="Escape">${icon('back')} Main menu<i></i></button>
          <span><kbd>Esc</kbd> <span class="gesture">or hold left</span></span>
        </div>
        <div>
          <button class="action sh-replay" aria-keyshortcuts="Space Enter">${icon('replay')} Play again<i></i></button>
          <span><kbd>Space</kbd> <span class="gesture">or hold right</span></span>
        </div>
      </div>
      <p class="sh-recenter"></p>
    </section>
  </div>`

export class StickhandleOverlay {
  private readonly root = document.createElement('div')
  private readonly nodes = new Map<string, HTMLElement>()
  private run?: StickhandleRun
  private hasCheer = false

  constructor(parent: HTMLElement, replay?: () => void, menu?: () => void) {
    this.root.className = 'stickhandle'
    this.root.hidden = true
    this.root.innerHTML = markup
    parent.append(this.root)
    this.el('.sh-exit').onclick = this.el('.sh-menu').onclick = menu ?? null
    this.el('.sh-replay').onclick = replay ?? null
  }

  private el(selector: string): HTMLElement {
    let node = this.nodes.get(selector)
    if (!node) {
      node = this.root.querySelector<HTMLElement>(selector)!
      this.nodes.set(selector, node)
    }
    return node
  }

  update(state: GameState, profile: PlayerProfile | null): void {
    const run = state.stickhandle
    show(this.root, !!run && state.screen === 'stickhandle')
    if (!run || this.root.hidden) return
    if (this.run !== run) {
      this.run = run
      this.el('.sh-final').hidden = true
      this.el('.confetti').replaceChildren()
      updateText(this.el('.sh-player'), profile ? formatProfileLabel(profile) : 'Guest')
      updateText(this.el('.sh-best'), profile ? String(run.previousBest) : '–')
      const cheer = encourage(profile, 'stickhandle')
      this.hasCheer = !!cheer
      updateText(this.el('.sh-cheer strong'), profile ? 'Get ready, ' + formatProfileLabel(profile) : '')
      updateText(this.el('.sh-cheer .cheer-line'), cheer)
    }
    show(this.el('.sh-play'), run.phase !== 'complete')
    if (run.phase === 'complete') {
      this.updateResult(run, state, profile)
      return
    }

    show(this.el('.sh-cheer'), this.hasCheer && run.phase === 'countdown')
    const fresh = state.trackerConnected && state.trackingFresh()
    const count = this.el('.sh-count')
    if (updateText(count, String(run.count)) && run.count) punch(count, 1.15, 150)
    updateText(this.el('.sh-time'), (Math.ceil(run.remainingMs / 100) / 10).toFixed(1))
    this.el('.sh-board').classList.toggle('urgent', run.remainingMs <= 10000)
    this.el('.sh-track i').style.transform = 'scaleX(' + run.remainingMs / STICKHANDLE_MS + ')'
    const ready = this.el('.sh-ready')
    show(ready, fresh && run.elapsed < 600)
    if (!ready.hidden && updateText(ready, run.countdownNumber ? String(run.countdownNumber) : 'Go!')) punch(ready, 1.25)
    const prompt = this.el('.sh-prompt')
    prompt.classList.toggle('waiting', !fresh)
    prompt.classList.toggle('left', run.side === 1)
    prompt.classList.toggle('right', run.side === -1)
    updateText(this.el('.sh-prompt span'), !fresh ? 'Bring the ball into view'
      : run.countdownNumber ? 'Cross from left to right and back'
      : !run.side ? 'Start on either side' : run.side === 1 ? 'Move left' : 'Move right')
  }

  private updateResult(run: StickhandleRun, state: GameState, profile: PlayerProfile | null): void {
    const final = this.el('.sh-final')
    if (final.hidden) {
      const record = !!profile && run.newBest
      final.classList.toggle('record', record)
      showStarCard(final, profile, record)
      updateText(this.el('.sh-final h2'), record ? 'New best!' : 'Time’s up!')
      updateText(this.el('.sh-total strong'), String(run.count))
      updateText(this.el('.sh-total span'), run.count === 1 ? 'crossing' : 'crossings')
      updateText(this.el('.sh-summary'), profile
        ? formatProfileLabel(profile) + ' · Best ' + Math.max(run.count, run.previousBest)
        : 'Guest · Choose a skater to save your best')
      if (record && !reducedEffects()) celebrate(this.el('.confetti'))
      final.hidden = false
    }
    const connected = state.trackerConnected
    final.classList.toggle('has-tracker', connected)
    const replay = this.el('.sh-replay') as HTMLButtonElement
    replay.disabled = !connected
    updateText(this.el('.sh-recenter'), !connected ? 'Connect iPhone to play again'
      : run.centered ? '' : 'Center the ball to enable gestures')
    const progress = state.gameOverActionProgress
    this.el('.sh-menu i').style.transform = 'scaleX(' + (state.gameOverAction === 'menu' ? progress : 0) + ')'
    this.el('.sh-replay i').style.transform = 'scaleX(' + (state.gameOverAction === 'replay' ? progress : 0) + ')'
  }
}
