import { RUSH_WAVES } from './defender-rush'
import { DUEL_ART } from './duel-art'
import { icon } from './icons'
import wordmark from './wordmark.svg?raw'
import type { PlayerProfile } from './profiles'

export const titleMarkup = `
  <div class="cover" aria-hidden="true">
    <div class="cover-art">
      <img src="/art/breakaway.webp" width="1672" height="941" fetchpriority="high" alt="">
      <i class="floodlight"></i><i class="floodlight right-lamp"></i>
      <i class="visor-shine"></i><div class="ice-spray"></div>
      <img class="cover-penalty" src="/art/last-line.webp" width="1672" height="941" decoding="async" fetchpriority="low" alt="">
      <img class="cover-rush" src="/art/rush.webp" width="1672" height="941" decoding="async" fetchpriority="low" alt="">
      <img class="cover-handles" src="/art/edgework.webp" width="1672" height="941" decoding="async" fetchpriority="low" alt="">
    </div>
    <div class="cover-duel">
      <img src="${DUEL_ART.Colby.src}" decoding="async" fetchpriority="low" alt="">
      <img src="${DUEL_ART.Cora.src}" decoding="async" fetchpriority="low" alt="">
      <b>VS</b>
    </div>
  </div>
  <header class="menu-bar">
    <div class="best">${icon('trophy')}<span>High score</span><strong>0</strong></div>
    <button class="utility audio"></button>
    <button class="utility settings" aria-label="Controls and settings" title="Controls and settings">${icon('settings')}</button>
  </header>
  <main class="menu-main">
    <h1>${wordmark}</h1>
    <div class="roster-title">
      <span class="eyebrow">Choose your skater</span>
      <span class="hairline"></span>
      <span class="current-player"></span>
      <button class="utility add-skater" aria-label="Add or remove players" title="Add or remove players">${icon('plus')}</button>
    </div>
    <div class="skater-row">
      <div class="skaters" role="group" aria-label="Choose your skater"></div>
      <button class="secondary page-link" hidden><span></span>${icon('arrow')}</button>
    </div>
    <div class="game-modes">
      <button class="action start-run" aria-label="Start run" aria-keyshortcuts="Space Enter">
        ${icon('play')} Start Run <kbd>Space</kbd>
      </button>
      <button class="action start-penalty" aria-label="Penalty shot" aria-keyshortcuts="P">
        ${icon('goal')} Penalty Shot <kbd>P</kbd>
      </button>
      <button class="action start-stickhandle" aria-label="Stickhandle" aria-keyshortcuts="H" aria-describedby="handles-hint" disabled>
        ${icon('handles')} Stickhandle <kbd>H</kbd>
        <span class="stickhandle-hint" id="handles-hint">Connect iPhone to play</span>
      </button>
      <button class="action start-rush" aria-label="Defender Rush" aria-keyshortcuts="R">
        ${icon('shield')} Defender Rush <kbd>R</kbd>
      </button>
      <button class="action start-duel" aria-label="Colby vs Cora" aria-keyshortcuts="V" title="Colby vs Cora · Five shots each (V)">
        <span>Colby</span> <b>vs</b> <span>Cora</span> <kbd>V</kbd>
      </button>
      <div class="menu-actions">
        <button class="secondary check-tracking">${icon('track')}Check tracking</button>
      </div>
    </div>
  </main>
  <footer class="menu-foot">
    <span class="connection">${icon('keyboard')}Keyboard</span>
    <span class="control"><kbd>←</kbd><kbd>→</kbd>Move</span>
    <span class="control simulate-touches"><kbd>S</kbd>Simulate touches</span>
  </footer>
  <dialog class="sheet options" aria-labelledby="settings-heading">
    <button class="utility close" aria-label="Close settings">${icon('close')}</button>
    <h2 id="settings-heading">Game settings</h2>
    <button class="toggle" role="switch"><span>Reduced effects</span><i></i></button>
    <p>Turn off camera movement, ice spray and extra animation.</p>
    <h3>Saved stats</h3>
    <div class="reset-stats"></div>
    <p>Clears the high score, runs played and the Penalty Shot, Stickhandle and Defender Rush bests. This cannot be undone.</p>
    <p class="reset-status" role="status"></p>
    <h3>How to play</h3>
    <p>Dodge obstacles and collect coins. Use a keyboard or track a real ball with the iPhone app.</p>
    <dl>
      <div><dt><kbd>←</kbd> <kbd>→</kbd></dt><dd>Move the ball left or right to switch lanes.</dd></div>
      <div><dt><kbd>S</kbd></dt><dd>Each touch inside a lane earns one point. With a keyboard, press S to toggle simulated touches.</dd></div>
    </dl>
    <h3>Penalty shot</h3>
    <p>Score three of five to win. Center the ball, then move to one side to skate in. When the goalie leans, cut across and hold the open side. The puck fires at zero.</p>
    <dl>
      <div><dt><kbd>←</kbd> <kbd>→</kbd></dt><dd>Practice with the arrow keys or tap Left or Right.</dd></div>
      <div><dt><kbd>Space</kbd></dt><dd>In keyboard or touch practice, press Space or tap Shoot to fire early.</dd></div>
    </dl>
    <h3>Colby vs Cora</h3>
    <p>Press V for a two-player shootout. Colby shoots first. Pass the puck after each shot. Hold it at center for half a second, then pick a side to start. The other skater appears in goal and the game moves the goalie.</p>
    <p>Each player takes five shots. If tied, keep trading shots until one player scores and the other misses in the same round.</p>
    <h3>Defender Rush</h3>
    <p>Press R to face ${RUSH_WAVES} waves. Dodge into green. When two zones turn gold, move from one to the other and back to make the defender turn away. Follow the bullseye.</p>
    <p>Connect the phone before starting, or practice with the arrow keys. From wave 7 on, two defenders leave just one green zone open.</p>
    <h3>Stickhandle</h3>
    <p>Connect your iPhone and press H. Move the ball between the left and right zones for 60 seconds. Reach either side to start, then cross to the other side for one count. The clock stops if tracking drops.</p>
  </dialog>
  <dialog class="sheet roster" aria-labelledby="roster-heading">
    <button class="utility close" aria-label="Close player list">${icon('close')}</button>
    <h2 id="roster-heading">Skaters</h2>
    <form>
      <input type="text" aria-label="New player name" maxlength="20" required autocomplete="off" placeholder="Player name">
      <button class="action" type="submit">Add player</button>
    </form>
    <p class="form-error" role="alert"></p>
    <div class="all-players"></div>
  </dialog>`

export function skaterCard(profile: PlayerProfile, selected: boolean): HTMLButtonElement {
  const button = document.createElement('button')
  button.className = 'skater'
  button.setAttribute('aria-pressed', String(selected))
  const portrait = document.createElement('span')
  portrait.className = 'portrait'
  portrait.setAttribute('aria-hidden', 'true')
  if (profile.avatar) {
    const photo = new Image()
    photo.alt = ''
    photo.src = profile.avatar
    portrait.append(photo)
  } else {
    portrait.textContent = Array.from(profile.name)[0]
  }

  const details = document.createElement('span')
  details.className = 'skater-name'
  const name = document.createElement('b')
  name.textContent = profile.name
  details.append(name)
  if (profile.jerseyNumber !== undefined) {
    const number = document.createElement('small')
    number.textContent = '#' + profile.jerseyNumber
    details.append(number)
  }
  button.title = [profile.name, profile.nickname, profile.tagline, 'Best ' + profile.highScore.toLocaleString()].filter(Boolean).join(' · ')
  button.append(portrait, details)
  return button
}

// Launch ice chips from the illustrated blade and skate. Each transform uses
// the artwork's coordinate space, so the spray stays attached as the art crops.
export function mountIceSpray(container: HTMLElement): void {
  for (let i = 0; i < 32; i++) {
    const chip = document.createElement('i')
    const fromPuck = i % 3 === 0
    chip.style.left = (fromPuck ? 55 : 68) + (i * 11 % (fromPuck ? 7 : 24)) + '%'
    chip.style.top = (fromPuck ? 94 : 91) - i % 4 + '%'
    chip.style.setProperty('--dx', (fromPuck ? -1 : 1) * (3 + i * 7 % 13) + 'em')
    chip.style.setProperty('--dy', -(3 + i * 13 % 12) + 'em')
    chip.style.setProperty('--size', (0.08 + i % 5 * 0.037) + 'em')
    chip.style.animationDuration = (1.6 + (i % 7) / 4) + 's'
    chip.style.animationDelay = -(i * 0.717) + 's'
    container.append(chip)
  }
}
