import type { Lane } from '@shared/protocol'
import type { GameState } from './game-state'
import type { PenaltyMode } from './penalty-series'
import { shouldSuppressGlobalKeydown } from './dom-utils'

interface KeyboardInputOptions {
  onLatencyExportRequested?: () => void
  onStartRequested?: (now: number) => void
  onPenaltyRequested: (mode: PenaltyMode) => void
  onRushRequested?: () => void
  onStickhandleRequested?: () => void
  onMenuRequested?: () => void
}

export class KeyboardInput {
  private keyboardLane: Lane = 'center'
  private keydownHandler: ((e: KeyboardEvent) => void) | null = null

  constructor(
    private readonly state: GameState,
    private readonly options: KeyboardInputOptions,
  ) {}

  setup(): void {
    if (this.keydownHandler) return

    this.keydownHandler = (e) => {
      if (shouldSuppressGlobalKeydown(e.target, e.key)) return
      if (e.target instanceof HTMLElement && e.target.closest('input, textarea, select, [contenteditable], dialog')) return

      if (e.shiftKey && e.key.toLowerCase() === 'l') {
        e.preventDefault()
        this.options.onLatencyExportRequested?.()
        return
      }

      // Escape leaves every screen but the menu itself, a run in play and its countdown included.
      if (this.state.screen !== 'title') {
        if (e.key === 'Escape' || (this.state.screen === 'game_over' && e.key.toLowerCase() === 'm')) {
          e.preventDefault()
          if (this.options.onMenuRequested) {
            this.options.onMenuRequested()
          } else {
            this.state.reset()
          }
          this.reset()
          return
        }
      }

      if (this.state.screen === 'rush' || (this.state.screen === 'title' && e.key.toLowerCase() === 'r')) {
        if (e.ctrlKey || e.metaKey || e.altKey) return
        const run = this.state.rush
        const key = e.key.toLowerCase()
        if (!['arrowleft', 'arrowright', 'a', 'd', 'r', ' ', 'enter'].includes(key)) return
        e.preventDefault()
        if (e.repeat) return
        if (!run || (run.phase === 'complete' && (key === ' ' || key === 'enter'))) {
          this.reset()
          if (this.options.onRushRequested) this.options.onRushRequested()
          else this.state.startRush()
        } else if (key === 'arrowleft' || key === 'a') run.move(run.lane === 'right' ? 'center' : 'left')
        else if (key === 'arrowright' || key === 'd') run.move(run.lane === 'left' ? 'center' : 'right')
        return
      }

      if (this.state.screen === 'stickhandle' || (this.state.screen === 'title' && e.key.toLowerCase() === 'h')) {
        if (e.ctrlKey || e.metaKey || e.altKey) return
        if (this.state.screen === 'title' || (this.state.stickhandle?.phase === 'complete' && (e.key === ' ' || e.key === 'Enter'))) {
          e.preventDefault()
          if (!e.repeat && this.state.trackerConnected) {
            this.reset()
            if (this.options.onStickhandleRequested) this.options.onStickhandleRequested()
            else this.state.startStickhandle()
          }
        }
        return
      }

      if (this.state.screen === 'title' && ['p', 'v'].includes(e.key.toLowerCase()) && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault()
        if (!e.repeat) this.startPenalty(e.key.toLowerCase() === 'v' ? 'duel' : 'solo')
        return
      }

      if (this.state.screen === 'penalty') {
        const series = this.state.penalty!
        if (e.altKey || e.metaKey || e.ctrlKey) return
        const key = e.key.toLowerCase()
        if (!['arrowleft', 'arrowright', 'arrowdown', 'a', 'd', ' ', 'enter'].includes(key)) return
        e.preventDefault()
        if (e.repeat) return
        if (key === 'arrowleft' || key === 'a') series.cut(-1)
        else if (key === 'arrowright' || key === 'd') series.cut(1)
        else if (series.phase === 'complete') {
          if (key !== 'arrowdown') this.startPenalty(series.mode)
        } else series.shoot()
        return
      }

      if (this.state.screen === 'title' || this.state.screen === 'game_over') {
        if (e.key === ' ' || e.key === 'Enter') {
          e.preventDefault()
          if (!this.state.tutorialActive) {
            const now = performance.now()
            if (this.options.onStartRequested) {
              this.options.onStartRequested(now)
            } else {
              this.state.start(now)
            }
            this.reset()
          }
          return
        }
      }

      if (this.state.screen !== 'playing' && this.state.screen !== 'tutorial') return

      switch (e.key) {
        case 'ArrowLeft':
          e.preventDefault()
          if (this.keyboardLane === 'right') this.keyboardLane = 'center'
          else if (this.keyboardLane === 'center') this.keyboardLane = 'left'
          this.state.setLane(this.keyboardLane, performance.now())
          break
        case 'ArrowRight':
          e.preventDefault()
          if (this.keyboardLane === 'left') this.keyboardLane = 'center'
          else if (this.keyboardLane === 'center') this.keyboardLane = 'right'
          this.state.setLane(this.keyboardLane, performance.now())
          break
        case 's':
        case 'S':
          e.preventDefault()
          if (e.repeat || this.state.trackerConnected) break
          {
            const now = performance.now()
            this.state.stickhandlingActive = !this.state.stickhandlingActive
            this.state.touchSimulation = this.state.stickhandlingActive ? { since: now, paid: 0 } : null
            if (this.state.stickhandlingActive) {
              this.state.stickhandlingFrequency = 3.0
              this.state.stickhandlingLastActiveTime = now
              if (this.state.stickhandlingStreakStart === 0) {
                this.state.stickhandlingStreakStart = now
              }
            } else {
              this.state.resetStickhandling()
            }
          }
          break
      }
    }

    window.addEventListener('keydown', this.keydownHandler)
  }

  reset(): void {
    this.keyboardLane = 'center'
  }

  private startPenalty(mode: PenaltyMode): void {
    this.reset()
    this.options.onPenaltyRequested(mode)
  }

  destroy(): void {
    if (this.keydownHandler) {
      window.removeEventListener('keydown', this.keydownHandler)
      this.keydownHandler = null
    }
  }
}
