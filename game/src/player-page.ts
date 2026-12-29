import { icon } from './icons'
import { DUEL_ART } from './duel-art'
import { wireSoundButton } from './sound-button'
import { RUSH_WAVES } from './defender-rush'
import { PENALTY_SHOTS } from './penalty-series'
import type { PlayerProfile } from './profiles'

type Theme = 'lightning' | 'zamboni' | 'ice'

interface Feature {
  theme: Theme
  accolade: string
  cheer: string
  /** Full-height cutout with a transparent background. */
  hero?: string
  /** A picture for the round badge, in place of the small avatar from the skater's menu card. */
  photo?: string
}

// Family pages. Any other player gets the default page with their own stats.
const FEATURES: Record<string, Feature> = {
  cora: {
    theme: 'lightning',
    hero: DUEL_ART.Cora.src,
    accolade: 'Hardest worker on the ice',
    cheer: 'First one on, last one off. Nobody outworks number 15.',
  },
  colby: {
    theme: 'zamboni',
    hero: DUEL_ART.Colby.src,
    accolade: 'Colby car goes side to side',
    cheer: 'Nobody clears the ice like the Zamboni Car.',
  },
  caleb: {
    theme: 'ice',
    photo: '/players/caleb.jpg',
    accolade: 'Coder, sailor, goal scorer',
    cheer: 'Steady hand on the tiller, quick hands on the stick.',
  },
}
const DEFAULT_FEATURE: Feature = {
  theme: 'ice',
  accolade: 'Ready for the next shift',
  cheer: 'Fresh ice, full speed. Go get it.',
}

// A player may be called constructor.
function featureOf(profile: PlayerProfile): Feature {
  const key = profile.name.toLowerCase()
  return Object.hasOwn(FEATURES, key) ? FEATURES[key] : DEFAULT_FEATURE
}

export interface PlayerPicture { src: string; cutout: boolean; theme: Theme }

/** The picture on a skater's page: a cutout or photo of their own, or else their avatar. A guest has none. */
export function playerPicture(profile: PlayerProfile | null): PlayerPicture | null {
  if (!profile) return null
  const { theme, hero, photo } = featureOf(profile)
  const src = hero ?? photo ?? profile.avatar
  return src ? { src, cutout: !!hero, theme } : null
}

export interface PlayerStat { label: string; value: string; empty: boolean }
export interface PlayerPage extends Feature { stats: PlayerStat[]; target: string }

/** A round number just above the current best, close enough to chase in one sitting. */
export function nextTarget(best: number): number {
  const step = best < 500 ? 100 : best < 2000 ? 250 : 500
  return (Math.floor(best / step) + 1) * step
}

export function describePlayer(profile: PlayerProfile): PlayerPage {
  const feature = featureOf(profile)
  const stat = (label: string, value: string | null, invitation: string): PlayerStat =>
    ({ label, value: value ?? invitation, empty: value === null })
  const best = profile.highScore
  const goal = nextTarget(best)
  return {
    ...feature,
    stats: [
      stat('High score', best.toLocaleString('en-US'), ''),
      stat('Runs played', profile.gamesPlayed.toLocaleString('en-US'), ''),
      stat('Penalty shot', profile.penaltyBest === undefined ? null
        : profile.penaltyBest + ' of ' + PENALTY_SHOTS + ' goals', 'Take your first five shots'),
      stat('Stickhandle', profile.stickhandleBest === undefined ? null
        : profile.stickhandleBest + ' crossings', 'Try your first minute'),
      stat('Defender Rush', profile.rushBest === undefined ? null
        : profile.rushBest + ' of ' + RUSH_WAVES + ' waves', 'Face the defenders'),
    ],
    target: best > 0
      ? 'Next target: ' + goal.toLocaleString('en-US') + '. That is ' + (goal - best).toLocaleString('en-US') + ' more than your best.'
      : 'Put your first score on the board.',
  }
}

const car = `
  <svg viewBox="0 0 200 96" role="img" aria-label="Zamboni car">
    <path class="car-body" d="M8 70V46Q8 40 14 40H86V20Q86 14 92 14H140Q146 14 149 19L162 40H184Q192 40 192 48V70Z"/>
    <path class="car-glass" d="M96 24H136L148 40H96Z"/>
    <path class="car-trim" d="M8 58H192V70H8Z"/>
    <path class="car-blade" d="M2 70H198V78H2Z"/>
    <circle class="car-wheel" cx="46" cy="78" r="13"/><circle class="car-hub" cx="46" cy="78" r="5"/>
    <circle class="car-wheel" cx="150" cy="78" r="13"/><circle class="car-hub" cx="150" cy="78" r="5"/>
    <text class="car-number" x="48" y="56" text-anchor="middle"></text>
  </svg>`

const markup = `
  <button class="utility pp-close" aria-label="Back to menu" title="Back to menu (Esc)">${icon('back')}</button>
  <button class="utility audio pp-sound"></button>
  <div class="pp-stage" aria-hidden="true">
    <span class="pp-backdrop"></span>
    <img class="pp-hero" alt="">
    <span class="pp-badge"><img class="pp-face" alt=""><b class="pp-initial"></b></span>
    <div class="pp-lane"><div class="pp-car">${car}</div></div>
  </div>
  <div class="pp-sheet">
    <h2><span class="pp-name"></span> <small class="pp-number"></small></h2>
    <p class="pp-accolade">${icon('trophy')}<strong></strong></p>
    <p class="pp-cheer"></p>
    <dl class="pp-stats"></dl>
    <p class="pp-target">${icon('bolt')}<span></span></p>
    <div class="pp-actions">
      <button class="action pp-play">${icon('play')}<span></span></button>
      <button class="secondary pp-penalty">${icon('goal')}Penalty shot</button>
      <button class="secondary pp-rush">${icon('shield')}Defender Rush</button>
    </div>
  </div>`

interface PlayerPageOptions {
  onPlay: () => void
  onPenalty: () => void
  onRush: () => void
}

export class PlayerPageView {
  private readonly page = document.createElement('dialog')

  constructor(parent: HTMLElement, options: PlayerPageOptions) {
    this.page.className = 'player-page'
    this.page.innerHTML = markup
    parent.append(this.page)
    // Keep Space and Enter on the page's own buttons instead of starting a run behind it.
    this.page.onkeydown = event => event.stopPropagation()
    this.el('.pp-close').onclick = () => this.close()
    wireSoundButton(this.el<HTMLButtonElement>('.pp-sound'))
    const leave = (action: () => void) => () => { this.close(); action() }
    this.el('.pp-play').onclick = leave(options.onPlay)
    this.el('.pp-penalty').onclick = leave(options.onPenalty)
    this.el('.pp-rush').onclick = leave(options.onRush)
  }

  get isOpen(): boolean { return this.page.open }

  open(profile: PlayerProfile): void {
    const view = describePlayer(profile)
    this.page.dataset.theme = view.theme
    this.page.setAttribute('aria-label', profile.name + '’s page')
    this.el('.pp-backdrop').textContent = profile.name
    this.el('.pp-name').textContent = profile.name
    const number = this.el('.pp-number')
    number.hidden = profile.jerseyNumber === undefined
    number.textContent = '#' + profile.jerseyNumber
    this.page.querySelector('.car-number')!.textContent = String(profile.jerseyNumber ?? '')

    const hero = this.el<HTMLImageElement>('.pp-hero')
    hero.hidden = !view.hero
    if (view.hero) hero.src = view.hero
    const badge = this.el('.pp-badge')
    badge.hidden = !!view.hero
    const face = this.el<HTMLImageElement>('.pp-face')
    const picture = view.photo ?? profile.avatar
    face.hidden = !picture
    if (picture) face.src = picture
    const initial = this.el('.pp-initial')
    initial.hidden = !!picture
    initial.textContent = Array.from(profile.name)[0]?.toUpperCase() ?? ''
    this.el('.pp-car').hidden = view.theme !== 'zamboni'

    this.el('.pp-accolade strong').textContent = view.accolade
    this.el('.pp-cheer').textContent = profile.tagline ? view.cheer + ' ' + profile.tagline : view.cheer
    this.el('.pp-stats').replaceChildren(...view.stats.map(stat => {
      const row = document.createElement('div')
      row.classList.toggle('empty', stat.empty)
      const label = document.createElement('dt'), value = document.createElement('dd')
      label.textContent = stat.label
      value.textContent = stat.value
      row.append(label, value)
      return row
    }))
    this.el('.pp-target span').textContent = view.target
    this.el('.pp-play span').textContent = 'Play as ' + profile.name

    if (!this.page.open) this.page.showModal()
    this.el('.pp-play').focus({ preventScroll: true })
  }

  close(): void {
    if (this.page.open) this.page.close()
  }

  private el<T extends HTMLElement = HTMLElement>(selector: string): T {
    return this.page.querySelector<T>(selector)!
  }
}
