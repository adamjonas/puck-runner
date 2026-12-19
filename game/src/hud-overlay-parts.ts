import { icon } from './icons'
import { reducedEffects } from './graphics-settings'

export function punch(el: HTMLElement, scale: number, ms = 240): void {
  if (reducedEffects()) return
  el.animate?.([{ transform: `scale(${scale})` }, { transform: 'scale(1)' }], { duration: ms, easing: 'ease-out' })
}

export const hudMarkup = `
  <section class="scoreboard" aria-label="Run statistics">
    <div class="score-block scoreboard-panel">
      <div class="points"><div><span class="eyebrow player">Score</span><strong class="score" aria-label="Score">0</strong></div>
      <span class="multiplier">1×</span></div>
      <div class="streak" role="progressbar" aria-label="Coins toward next multiplier" aria-valuemin="0">
        ${icon('coin')}<div><i></i></div>
      </div>
    </div>
    <div class="clock-block">
      <span class="timer"></span>
    </div>
    <div class="life-block scoreboard-panel">
      <div class="lives" role="img">${icon('heart').repeat(3)}</div>
      <span class="pace">${icon('speed')} <b></b> speed</span>
    </div>
  </section>
  <section class="lesson">
    <div class="eyebrow">Practice</div>
    <strong role="status"></strong>
    <div class="lane-hint"><kbd>←</kbd> <kbd>→</kbd></div>
  </section>
  <button class="leave-lesson utility" title="Back to menu" aria-label="Back to menu">${icon('back')}</button>
  <div class="ice-flash"></div>
  <div class="callout"><strong role="status"></strong></div>
  <div class="skills">
    <span class="handling">${icon('practice')}<b></b></span>
    <span class="deke">${icon('shield')}<b></b><i></i></span>
  </div>
  <div class="signal">
    <button aria-expanded="false" aria-controls="latency">${icon('track')}<strong></strong></button>
    <p id="latency" hidden></p>
  </div>
  <section class="countdown">
    <div class="drop">
      <div class="drop-name"></div>
      <div class="dial">
        <svg aria-hidden="true" viewBox="0 0 120 120" fill="none" stroke="currentColor">
          <circle r="55" cx="60" cy="60" opacity=".3" stroke-dasharray="2 3.76" stroke-width="5"/>
          <circle class="sweep" r="51" cx="60" cy="60" pathLength="1" stroke-dasharray="1" stroke-width="3"/>
        </svg>
        <strong aria-live="polite"></strong>
      </div>
    </div>
  </section>
  <section class="lost-tracking">
    <div class="recovery">${icon('track')}
      <h2>Game paused</h2>
      <p role="status"></p>
      <button class="secondary">${icon('back')}Back to menu</button>
    </div>
  </section>`

export function plainCallout(text: string): string {
  return text.replace(/[\p{Extended_Pictographic}\uFE0F]/gu, '').trim()
}

export function elapsedClock(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000))
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
}

export function show(el: HTMLElement, visible: boolean): void {
  if (el.hidden === visible) el.hidden = !visible
}

export function updateText(el: Element, value: string): boolean {
  if (el.textContent === value) return false
  el.textContent = value
  return true
}
