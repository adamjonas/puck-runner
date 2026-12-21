import type { GameState } from './game-state'

export interface Track { title: string; url: string }

/** The part of an audio element the player uses. */
export type MusicAudio = Pick<HTMLAudioElement, 'src' | 'volume' | 'currentTime' | 'paused' | 'play' | 'pause'> & {
  onended: ((...args: any[]) => unknown) | null
}

const FULL_VOLUME = 0.5
const QUIET_VOLUME = 0.12
const FADE_MS = 700

export function trackTitle(file: string): string {
  const name = decodeURIComponent(file.split('/').pop() ?? file).replace(/\.[a-z0-9]+$/i, '')
  return name.replace(/_/g, ' ').replace(/^\d+[\s.-]+/, '').replace(/\s+/g, ' ').trim()
}

/** Music plays everywhere. It drops low while someone is fixing the tracking. */
export function musicQuiet(state: GameState): boolean {
  return state.screen === 'paused' || state.screen === 'calibrating'
}

/** One rotation for the menus, player pages and every mode. */
export class MusicPlayer {
  private audio?: MusicAudio
  private next = 0
  private current: Track | null = null
  private volume = 0
  private blocked = false
  /** The sound was turned off part-way through a song. The song waits where it was. */
  private held = false

  constructor(
    private readonly tracks: Track[],
    private readonly createAudio: () => MusicAudio,
    private readonly isOn: () => boolean,
  ) {}

  get nowPlaying(): string | null { return this.blocked || this.held ? null : this.current?.title ?? null }

  update(quiet: boolean, dt: number): void {
    if (!this.tracks.length) return
    if (!this.isOn()) {
      this.hold()
      return
    }
    if (!this.current) this.playNext()
    else if (this.held) this.resume()
    const audio = this.audio!
    const target = quiet ? QUIET_VOLUME : FULL_VOLUME
    const step = FULL_VOLUME * Math.max(0, dt) / FADE_MS
    this.volume += Math.max(-step, Math.min(step, target - this.volume))
    audio.volume = this.volume
  }

  /** Browsers refuse sound before the first key press or click. Call this from one. */
  unblock(): void {
    if (!this.blocked || this.held || !this.audio) return
    this.blocked = false
    this.start(this.audio)
  }

  private hold(): void {
    if (!this.audio || this.held) return
    this.held = true
    this.audio.pause()
    this.volume = 0
  }

  private resume(): void {
    this.held = false
    this.blocked = false
    this.start(this.audio!)
  }

  private playNext(): void {
    const audio = this.audio ??= this.createAudio()
    audio.onended = () => this.playNext()
    this.current = this.tracks[this.next]
    this.next = (this.next + 1) % this.tracks.length
    audio.src = this.current.url
    audio.currentTime = 0
    audio.volume = this.volume
    this.start(audio)
  }

  private start(audio: MusicAudio): void {
    // Old browsers return nothing from play().
    void Promise.resolve(audio.play()).catch(() => { this.blocked = true })
  }
}
