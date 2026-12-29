import type { Lane } from '@shared/protocol'
import { RUSH_WAVES, ZONES, type DefenderRush } from './defender-rush'
import { encourage } from './encouragement'
import { celebrate } from './game-over-overlay-parts'
import type { GameState } from './game-state'
import { reducedEffects } from './graphics-settings'
import { punch, show, updateText } from './hud-overlay-parts'
import { icon } from './icons'
import { formatProfileLabel } from './overlay-utils'
import type { PlayerProfile } from './profiles'
import { showStarCard, starCardMarkup } from './star-card'

const markup = `
  <section class="rush-play" aria-label="Defender Rush">
    <header>
      <button class="utility rush-exit" aria-label="Back to menu" title="Back to menu (Esc)">${icon('back')}</button>
      <div><span class="eyebrow">Defender Rush</span><strong class="rush-player"></strong></div>
    </header>
    <div class="rush-board">
      <div>Wave <strong class="rush-wave"></strong></div>
      <div class="rush-marks" aria-hidden="true">${'<i></i>'.repeat(RUSH_WAVES)}</div>
      <div>Cleared <strong class="rush-score"></strong></div>
    </div>
    <div class="rush-call" role="status">
      <strong></strong>
      <span></span>
      <div class="rush-meter"><i></i></div>
    </div>
    <div class="rush-intro"><p></p><strong></strong></div>
    <div class="rush-zone"></div>
    <div class="rush-keys">
      <button class="secondary rush-left" aria-label="Move left">← Left</button>
      <button class="secondary rush-right" aria-label="Move right">Right →</button>
    </div>
  </section>
  <section class="rush-final" hidden>${starCardMarkup}
    <div class="confetti" aria-hidden="true"></div>
    <article>
      <div class="eyebrow">${icon('shield')} Defender Rush</div>
      <h2></h2>
      <div class="rush-total"><strong></strong> / ${RUSH_WAVES} waves</div>
      <p class="rush-best"></p>
      <div class="result-actions">
        <div>
          <button class="secondary rush-menu">${icon('back')} Main menu<i></i></button>
          <span><kbd>Esc</kbd><span class="gesture"> or hold left</span></span>
        </div>
        <div>
          <button class="action rush-replay">${icon('replay')} Play again<i></i></button>
          <span><kbd>Space</kbd><span class="gesture"> or hold right</span></span>
        </div>
      </div>
      <p class="rush-center"></p>
    </article>
  </section>`

function direction(lane: Lane): string {
  return lane === 'center' ? 'to center' : lane
}

/** Lead with the next move so the skater can react without reading the detail. */
function call(run: DefenderRush): [string, string] {
  if (run.phase === 'countdown') return ['Get ready', 'Dodge into green • Stickhandle between gold zones']
  const deke = run.deke
  if (deke) {
    if (deke.complete) return ['Clean deke!', '2 / 2 · Defender cuts ' + direction(run.threats[0].lane)]
    if (run.phase === 'result') return ['Stolen!', 'Cross both ways between the gold zones']
    const target = deke.next
    const title = target ? (deke.crossings ? 'Back ' : 'Go ') + direction(target) : 'Start in gold'
    return [title, 'Stickhandle · ' + deke.pair.join(' ↔ ') + ' · ' + deke.crossings + ' / 2']
  }
  if (run.phase === 'result') {
    return run.results.at(-1) ? ['Clean dodge!', 'Wave cleared'] : ['Stolen!', 'Get out of red before contact']
  }
  if (run.ready) return ['Hold ' + run.lane, 'You’re clear • Stay out of red']
  const safe = ZONES.filter(lane => !run.blocked(lane))
  return ['Dodge to ' + safe.join(' or '), run.kind === 'trap' ? 'Two defenders • One open zone' : 'Move into a green zone']
}

export class RushOverlay {
  private readonly root = document.createElement('div')
  private readonly nodes = new Map<string, HTMLElement>()
  private readonly marks: HTMLElement[]
  private run?: DefenderRush

  constructor(parent: HTMLElement, replay?: () => void, menu?: () => void) {
    this.root.className = 'rush'
    this.root.hidden = true
    this.root.innerHTML = markup
    parent.append(this.root)
    this.marks = Array.from(this.root.querySelectorAll('.rush-marks i'))
    this.el('.rush-exit').onclick = this.el('.rush-menu').onclick = menu ?? null
    this.el('.rush-replay').onclick = replay ?? null
    this.el('.rush-left').onclick = () => this.run?.move(this.run.lane === 'right' ? 'center' : 'left')
    this.el('.rush-right').onclick = () => this.run?.move(this.run.lane === 'left' ? 'center' : 'right')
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
    const run = state.rush
    show(this.root, !!run && state.screen === 'rush')
    if (!run || this.root.hidden) return
    if (this.run !== run) {
      this.run = run
      this.el('.rush-final').hidden = true
      this.el('.confetti').replaceChildren()
      updateText(this.el('.rush-player'), profile ? formatProfileLabel(profile) : 'Guest')
      updateText(this.el('.rush-intro p'), encourage(profile, 'rush'))
    }
    show(this.el('.rush-play'), run.phase !== 'complete')
    if (run.phase === 'complete') return this.finish(run, state, profile)

    updateText(this.el('.rush-wave'), run.wave + ' / ' + RUSH_WAVES)
    if (updateText(this.el('.rush-score'), String(run.score)) && run.score) punch(this.el('.rush-score'), 1.3)
    this.marks.forEach((mark, i) => {
      const name = run.results[i] === true ? 'clear' : run.results[i] === false ? 'miss' : i === run.wave - 1 ? 'now' : ''
      if (mark.className !== name) mark.className = name
    })
    const lost = run.tracked && (!state.trackerConnected || !state.trackingFresh())
    const [title, hint] = lost ? ['Find the ball', 'Bring the ball into view to resume'] : call(run)
    const panel = this.el('.rush-call')
    const tone = lost ? 'gold' : run.phase === 'result' ? (run.results.at(-1) ? 'green' : 'red')
      : run.phase === 'attack' && run.ready ? 'green' : run.deke ? 'gold' : 'cyan'
    if (panel.dataset.tone !== tone) panel.dataset.tone = tone
    if (updateText(this.el('.rush-call strong'), title)) punch(this.el('.rush-call strong'), 1.08)
    updateText(this.el('.rush-call span'), hint)
    show(this.el('.rush-meter'), run.phase === 'attack')
    this.el('.rush-meter i').style.transform = 'scaleX(' + (1 - run.phaseMs / run.duration) + ')'
    show(this.el('.rush-intro'), !lost && run.phase === 'countdown')
    if (run.phase === 'countdown' && updateText(this.el('.rush-intro strong'), String(Math.ceil((3000 - run.phaseMs) / 1000)))) {
      punch(this.el('.rush-intro strong'), 1.26)
    }
    show(this.el('.rush-zone'), run.tracked && !lost)
    updateText(this.el('.rush-zone'), 'Your zone · ' + run.lane)
    show(this.el('.rush-keys'), !run.tracked)
  }

  private finish(run: DefenderRush, state: GameState, profile: PlayerProfile | null): void {
    const final = this.el('.rush-final')
    if (final.hidden) {
      const perfect = run.score === RUSH_WAVES
      const record = profile && run.newBest
      showStarCard(final, profile, perfect || !!record)
      updateText(this.el('.rush-final h2'), perfect ? 'Perfect!' : record ? 'New best!' : 'Rush over')
      updateText(this.el('.rush-total strong'), String(run.score))
      updateText(this.el('.rush-best'), profile ? formatProfileLabel(profile) + ' · Best ' + Math.max(run.score, run.previousBest)
        : 'Guest · Choose a skater to save your best')
      final.hidden = false
      if ((perfect || record) && !reducedEffects()) celebrate(this.el('.confetti'))
    }
    final.classList.toggle('has-tracker', state.trackerConnected)
    updateText(this.el('.rush-center'), state.trackerConnected && !run.centered ? 'Center the ball to enable gestures' : '')
    for (const action of ['menu', 'replay']) {
      this.el('.rush-' + action + ' i').style.transform = 'scaleX(' + (state.gameOverAction === action ? state.gameOverActionProgress : 0) + ')'
    }
  }
}
