import { icon } from './icons'
import { starCardMarkup } from './star-card'

export const resultMarkup = `
  <div class="finish-scene" aria-hidden="true">
    <img src="/art/final-whistle.webp" alt="" fetchpriority="low">
    <div class="finish-sparkle"></div>
  </div>${starCardMarkup}
  <div class="confetti" aria-hidden="true"></div>
  <section class="results">
    <div class="result-flag eyebrow"><span>Final score</span></div>
    <h2>Game over</h2>
    <strong class="result-score"></strong>
    <div class="result-stats">
      <div><span class="eyebrow">Time</span><strong class="result-time"></strong></div>
      <div><span class="eyebrow">Top speed</span><strong class="result-speed"></strong></div>
      <div><span class="eyebrow">High score</span><strong class="result-best"></strong></div>
    </div>
    <p class="result-message"></p>
    <p class="result-center" role="status" hidden>Center the ball to enable gestures</p>
    <div class="result-actions">
      <div>
        <button class="secondary menu" aria-keyshortcuts="Escape M">${icon('back')}Main menu<i></i></button>
        <span><kbd>Esc</kbd> <span class="gesture">or hold left</span></span>
      </div>
      <div>
        <button class="action replay" aria-keyshortcuts="Space Enter">${icon('replay')}Play again<i></i></button>
        <span><kbd>Space</kbd> <span class="gesture">or hold right</span></span>
      </div>
    </div>
  </section>`

export function celebrate(container: HTMLElement): void {
  const pieces = document.createDocumentFragment()
  for (let i = 0; i < 54; i++) {
    const shard = document.createElement('i')
    shard.style.left = ((i * 73) % 100) + '%'
    shard.style.background = ['#ff5d22', '#f4feff', '#fed044', '#51eaff'][i % 4]
    shard.style.animationDelay = ((i * 21) % 44 + 20) / 38 + 's'
    shard.style.animationDuration = (2.2 + i % 8 * .18) + 's'
    shard.style.setProperty('--drift', (i % 12 - 6) * 2 + 'vw')
    pieces.append(shard)
  }
  container.replaceChildren(pieces)
}
