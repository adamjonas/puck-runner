import { reducedEffects, setReducedEffects } from './graphics-settings'
import { wireSoundButton } from './sound-button'
import type { GameState } from './game-state'
import {
  addProfile, BUILTIN_PROFILES, deleteProfile, findProfile, loadProfiles, resetProfileStats, type PlayerProfile,
} from './profiles'
import { PENALTY_SHOTS, type PenaltyMode } from './penalty-series'
import { icon } from './icons'
import { mountIceSpray, skaterCard, titleMarkup } from './title-overlay-parts'
import { PlayerPageView } from './player-page'

/** Matches the columns of `.skaters` in title.css. */
const SKATERS_PER_ROW = 3

export function resolveSelectedProfile(
  selectedProfile: string | null,
  profiles: PlayerProfile[],
): string | null {
  return findProfile(selectedProfile, profiles)?.name ?? null
}

interface TitleOverlayViewOptions {
  root: HTMLDivElement
  onStart: () => void
  onPenalty?: (mode: PenaltyMode) => void
  onRush?: () => void
  onStickhandle?: () => void
  onTrackingCheck?: () => void
}

export class TitleOverlayView {
  readonly overlay = document.createElement('div')
  private readonly roster: HTMLDialogElement
  private readonly settings: HTMLDialogElement
  private readonly connection: HTMLElement
  private readonly best: HTMLElement
  private state?: GameState
  private selected: PlayerProfile | null = null
  private connected?: boolean
  private highScore = -1
  private profiles: PlayerProfile[] = []
  private readonly playerPage: PlayerPageView

  constructor(options: TitleOverlayViewOptions) {
    this.overlay.className = 'title-screen'
    this.overlay.hidden = true
    this.overlay.innerHTML = titleMarkup
    options.root.append(this.overlay)
    this.roster = this.get('.roster')
    this.settings = this.get('.options')
    this.best = this.get('.best strong')
    this.connection = this.get('.connection')
    this.get('.start-run').onclick = options.onStart
    this.get('.start-penalty').onclick = () => options.onPenalty?.('solo')
    this.get('.start-duel').onclick = () => options.onPenalty?.('duel')
    this.get('.start-rush').onclick = options.onRush ?? null
    this.get('.start-stickhandle').onclick = options.onStickhandle ?? null
    this.get('.check-tracking').onclick = options.onTrackingCheck ?? null
    mountIceSpray(this.get('.ice-spray'))
    this.playerPage = new PlayerPageView(this.overlay, {
      onPlay: options.onStart,
      onPenalty: () => options.onPenalty?.('solo'),
      onRush: options.onRush ?? (() => {}),
    })
    this.get('.page-link').onclick = () => this.openPlayerPage()

    for (const dialog of [this.roster, this.settings]) {
      dialog.querySelector('button.close')!.addEventListener('click', () => dialog.close())
      dialog.onkeydown = (event) => event.stopPropagation()
    }
    const input = this.get<HTMLInputElement>('input')
    const error = this.get('.form-error')
    this.get('form').onsubmit = (event) => {
      event.preventDefault()
      const created = addProfile(input.value)
      if (!created) {
        error.textContent = !input.value.trim() ? 'Enter a name.' : this.profiles.some(
          (p) => p.name.toLowerCase() === input.value.trim().toLowerCase(),
        ) ? 'That player already exists.' : 'The roster is full. Remove a player to make room.'
        input.focus()
        return
      }
      this.profiles = loadProfiles()
      const saved = this.profiles.find((profile) => profile.name === created.name)
      if (!saved) {
        error.textContent = 'Could not save this player. Check your browser storage.'
        return
      }
      this.select(saved)
    }
    this.get('.add-skater').onclick = () => {
      this.renderRoster()
      error.textContent = ''
      input.value = ''
      this.roster.showModal()
      // With only the family on the list there is nothing to look through first.
      if (this.profiles.length === BUILTIN_PROFILES.length) input.focus()
    }
    const resetStatus = this.get('.reset-status')
    this.get('.settings').onclick = () => {
      resetStatus.textContent = ''
      this.settings.showModal()
    }
    this.get('.reset-stats').append(...BUILTIN_PROFILES.map(({ name }) => {
      const reset = document.createElement('button')
      reset.className = 'secondary'
      reset.innerHTML = icon('trash')
      reset.append(`Reset ${name}’s stats`)
      reset.onclick = () => {
        if (!window.confirm(`Reset ${name}’s stats? Their high score, runs played and Penalty Shot, Stickhandle and Defender Rush bests are cleared. This cannot be undone.`)) return
        resetProfileStats(name)
        this.profiles = loadProfiles()
        this.selected = this.profiles.find(p => p.name === this.getSelectedProfile()) ?? null
        // The board shows the best score among the skaters, which may have just been cleared.
        if (this.state) this.state.highScore = Math.max(0, ...this.profiles.map(p => p.highScore))
        this.renderSkaters()
        resetStatus.textContent = `${name}’s stats are reset.`
      }
      return reset
    }))
    const toggle = this.get('.toggle')
    const syncEffects = () => {
      document.documentElement.dataset.reducedEffects = String(reducedEffects())
      toggle.setAttribute('aria-checked', String(reducedEffects()))
    }
    syncEffects()
    toggle.onclick = () => { setReducedEffects(!reducedEffects()); syncEffects() }
    wireSoundButton(this.get<HTMLButtonElement>('.audio'))
  }

  private get<T extends HTMLElement = HTMLElement>(selector: string): T {
    return this.overlay.querySelector<T>(selector)!
  }

  update(visible: boolean, state: GameState): void {
    if (!visible) {
      if (!this.overlay.hidden) {
        if (this.roster.open) this.roster.close()
        if (this.settings.open) this.settings.close()
        this.playerPage.close()
        this.overlay.hidden = true
      }
      return
    }

    this.state = state
    if (this.overlay.hidden) {
      this.profiles = loadProfiles()
      const selected = resolveSelectedProfile(this.getSelectedProfile(), this.profiles)
      this.selected = this.profiles.find(p => p.name === selected) ?? null
      this.renderSkaters()
      this.overlay.hidden = false
    }
    state.playerName = this.getSelectedProfile() ?? ''
    state.personalBest = this.selected?.highScore ?? null
    if (this.highScore !== state.highScore) {
      this.highScore = state.highScore
      this.best.textContent = this.highScore.toLocaleString()
    }
    if (this.connected !== state.trackerConnected) {
      this.connected = state.trackerConnected
      this.connection.innerHTML = this.connected ? icon('phone') + 'Tracker connected' : icon('keyboard') + 'Keyboard'
      this.connection.classList.toggle('connected', this.connected)
      this.get<HTMLButtonElement>('.start-stickhandle').disabled = !this.connected
      this.get('.stickhandle-hint').textContent = this.connected ? '60 sec · Zone crossings' : 'Connect iPhone to play'
      this.get('.simulate-touches').hidden = this.connected
    }
  }

  getSelectedProfile(): string | null {
    return this.selected?.name ?? null
  }

  getActiveProfile(name: string): PlayerProfile | null {
    if (!name) return null
    return this.profiles.find(p => p.name.toLowerCase() === name.toLowerCase()) ?? null
  }

  private openPlayerPage(): void {
    if (!this.selected) return
    // Scores may have changed since the roster was last read.
    this.profiles = loadProfiles()
    this.selected = this.profiles.find(p => p.name === this.selected?.name) ?? null
    if (this.selected) this.playerPage.open(this.selected)
  }

  private select(profile: PlayerProfile | null): void {
    this.selected = profile
    if (this.state) {
      this.state.playerName = profile?.name ?? ''
      this.state.personalBest = profile?.highScore ?? null
    }
    if (this.roster.open) this.roster.close()
    this.renderSkaters()
    this.get('.start-run').focus({ preventScroll: true })
  }

  private makeCard(profile: PlayerProfile): HTMLButtonElement {
    const selected = profile.name === this.getSelectedProfile()
    const card = skaterCard(profile, selected)
    card.onclick = () => this.select(selected ? null : profile)
    return card
  }

  private renderSkaters(): void {
    const player = this.selected
    const penalty = player?.penaltyBest === undefined ? '' : ' · Goals ' + player.penaltyBest + '/' + PENALTY_SHOTS
    const handles = player?.stickhandleBest === undefined ? '' : ' · Handles ' + player.stickhandleBest
    this.get('.current-player').textContent = player ? 'Best ' + player.highScore.toLocaleString() + penalty + handles : 'Guest'
    const link = this.get('.page-link')
    link.hidden = !player
    link.firstElementChild!.textContent = player ? player.name + '’s page' : ''
    // Every saved player has a card here, three to a row. The menu scales down to keep extra rows on screen.
    this.get('.skaters').replaceChildren(...this.profiles.map(profile => this.makeCard(profile)))
    this.overlay.style.setProperty('--skater-rows', String(Math.ceil(this.profiles.length / SKATERS_PER_ROW)))
  }

  private renderRoster(): void {
    const list = this.get('.all-players')
    list.replaceChildren()
    for (const profile of this.profiles) {
      const row = document.createElement('div')
      row.append(this.makeCard(profile))
      const best = document.createElement('span')
      best.textContent = 'Best ' + profile.highScore.toLocaleString()
      row.append(best)
      if (!BUILTIN_PROFILES.some(p => p.name === profile.name)) {
        const remove = document.createElement('button')
        remove.className = 'utility'
        remove.innerHTML = icon('trash')
        remove.setAttribute('aria-label', 'Remove ' + profile.name)
        remove.onclick = () => {
          if (!window.confirm(`Remove ${profile.name} and their saved scores?`)) return
          deleteProfile(profile.name)
          this.profiles = loadProfiles()
          this.selected = this.profiles.find(p => p.name === this.getSelectedProfile()) ?? null
          // Their score may have been the best on the board.
          if (this.state) this.state.highScore = Math.max(0, ...this.profiles.map(p => p.highScore))
          this.renderSkaters()
          this.renderRoster()
        }
        row.append(remove)
      }
      list.append(row)
    }
  }
}
