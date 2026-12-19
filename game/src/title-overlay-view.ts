import { reducedEffects, setReducedEffects } from './graphics-settings'
import { isAudioMuted, setAudioMuted } from './audio'
import type { GameState } from './game-state'
import { addProfile, BUILTIN_PROFILES, deleteProfile, loadProfiles, type PlayerProfile } from './profiles'
import { PENALTY_SHOTS } from './penalty-series'
import { icon } from './icons'
import { mountIceSpray, skaterCard, titleMarkup } from './title-overlay-parts'

export function resolveSelectedProfile(
  selectedProfile: string | null,
  profiles: PlayerProfile[],
): string | null {
  return profiles.some((profile) => profile.name === selectedProfile) ? selectedProfile : null
}

interface TitleOverlayViewOptions {
  root: HTMLDivElement
  onStart: () => void
  onPenalty?: () => void
  onStickhandle?: () => void
  onPractice: () => void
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
    this.get('.start-penalty').onclick = options.onPenalty ?? null
    this.get('.start-stickhandle').onclick = options.onStickhandle ?? null
    this.get('.practice').onclick = options.onPractice
    this.get('.check-tracking').onclick = options.onTrackingCheck ?? null
    mountIceSpray(this.get('.ice-spray'))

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
    this.get('.settings').onclick = () => this.settings.showModal()
    const toggle = this.get('.toggle')
    const syncEffects = () => {
      document.documentElement.dataset.reducedEffects = String(reducedEffects())
      toggle.setAttribute('aria-checked', String(reducedEffects()))
    }
    syncEffects()
    toggle.onclick = () => { setReducedEffects(!reducedEffects()); syncEffects() }
    const audio = this.get('.audio')
    const updateSound = () => {
      audio.title = isAudioMuted() ? 'Unmute sound' : 'Mute sound'
      audio.setAttribute('aria-label', audio.title)
      audio.innerHTML = icon(isAudioMuted() ? 'muted' : 'sound')
    }
    updateSound()
    audio.onclick = () => {
      setAudioMuted(!isAudioMuted())
      updateSound()
    }
  }

  private get<T extends HTMLElement = HTMLElement>(selector: string): T {
    return this.overlay.querySelector<T>(selector)!
  }

  update(visible: boolean, state: GameState): void {
    if (!visible) {
      if (!this.overlay.hidden) {
        if (this.roster.open) this.roster.close()
        if (this.settings.open) this.settings.close()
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

  private select(profile: PlayerProfile | null): void {
    this.selected = profile
    if (this.state) this.state.playerName = profile?.name ?? ''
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
    const list = this.get('.skaters')
    const shown = this.profiles.slice(0, 2)
    if (this.selected && !shown.includes(this.selected)) shown[1] = this.selected
    list.replaceChildren(...shown.map(profile => this.makeCard(profile)))
    const player = this.selected
    const penalty = player?.penaltyBest === undefined ? '' : ' · Goals ' + player.penaltyBest + '/' + PENALTY_SHOTS
    const handles = player?.stickhandleBest === undefined ? '' : ' · Handles ' + player.stickhandleBest
    this.get('.current-player').textContent = player ? 'Best ' + player.highScore.toLocaleString() + penalty + handles : 'Guest'
    const manage = document.createElement('button')
    manage.className = 'skater add-skater'
    manage.title = this.profiles.length > 2 ? 'All players' : 'Add player'
    manage.setAttribute('aria-label', manage.title)
    manage.innerHTML = icon('plus')
    if (this.profiles.length > 2) manage.append(String(this.profiles.length - 2))
    manage.onclick = () => {
      this.renderRoster()
      this.get('.form-error').textContent = ''
      const input = this.get<HTMLInputElement>('input')
      input.value = ''
      this.roster.showModal()
      if (this.profiles.length === 2) input.focus()
    }
    list.append(manage)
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
          this.renderSkaters()
          this.renderRoster()
        }
        row.append(remove)
      }
      list.append(row)
    }
  }
}
