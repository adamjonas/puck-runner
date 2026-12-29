/**
 * HTML/CSS overlay UI for Puck Runner.
 *
 * OverlayController coordinates focused overlay views for title/profile selection,
 * gameplay HUD/countdown, and the game-over experience.
 */

import { TrackingDrillView } from './tracking-drill-view'
import { PenaltyOverlay } from './penalty-overlay'
import type { PenaltyMode } from './penalty-series'
import { RushOverlay } from './rush-overlay'
import { StickhandleOverlay } from './stickhandle-overlay'
import { GameState } from './game-state'
import type { Announcer } from './announcer'
import type { PlayerProfile } from './profiles'
import { div, ensureOverlayStyles, Z_HUD } from './overlay-utils'
import { GameOverOverlayView } from './game-over-overlay-view'
import { HudOverlayView } from './hud-overlay-view'
import { TitleOverlayView, resolveSelectedProfile } from './title-overlay-view'
import { wireSoundButton } from './sound-button'

interface OverlayControllerOptions {
  onReplay?: () => void
  onMenu?: () => void
  onPenalty?: (mode: PenaltyMode) => void
  onRush?: () => void
  onStickhandle?: () => void
  onTrackingCheck?: () => void
}

export { resolveSelectedProfile }

export class OverlayController {
  private readonly trackingDrill: TrackingDrillView
  private readonly penaltyOverlay: PenaltyOverlay
  private readonly rushOverlay: RushOverlay
  private readonly stickhandleOverlay: StickhandleOverlay
  private readonly root: HTMLDivElement
  private readonly titleOverlay: TitleOverlayView
  private readonly hudOverlay: HudOverlayView
  private readonly gameOverOverlay: GameOverOverlayView
  /** The sound switch for every screen but the menu, which has one in its top bar. */
  private readonly sound = wireSoundButton(document.createElement('button'))

  constructor(options: OverlayControllerOptions = {}) {
    ensureOverlayStyles()

    this.root = div({
      position: 'fixed',
      top: '0',
      left: '0',
      width: '100%',
      height: '100%',
      pointerEvents: 'none',
      zIndex: String(Z_HUD),
    })
    document.body.appendChild(this.root)

    this.trackingDrill = new TrackingDrillView(this.root, options.onMenu ?? (() => {}))
    this.hudOverlay = new HudOverlayView({ root: this.root, onMenu: options.onMenu })
    this.titleOverlay = new TitleOverlayView({
      root: this.root,
      onStart: options.onReplay ?? (() => {}),
      onPenalty: options.onPenalty,
      onRush: options.onRush,
      onStickhandle: options.onStickhandle,
      onTrackingCheck: options.onTrackingCheck,
    })
    this.gameOverOverlay = new GameOverOverlayView({
      root: this.root,
      onReplay: options.onReplay ?? (() => {}),
      onMenu: options.onMenu ?? (() => {}),
    })
    this.penaltyOverlay = new PenaltyOverlay(this.root, options.onPenalty, options.onMenu)
    this.rushOverlay = new RushOverlay(this.root, options.onRush, options.onMenu)
    this.stickhandleOverlay = new StickhandleOverlay(this.root, options.onStickhandle, options.onMenu)
    this.sound.className = 'utility audio sound-corner'
    this.root.append(this.sound)
  }

  getSelectedProfile(): string | null {
    return this.titleOverlay.getSelectedProfile()
  }

  update(state: GameState, announcer: Announcer): void {
    this.trackingDrill.update(state)
    const isTitle = state.screen === 'title'
    this.titleOverlay.update(isTitle, state)
    this.sound.hidden = isTitle

    const activeProfile = this.getActiveProfile(state.playerName)
    this.penaltyOverlay.update(state, activeProfile)
    this.rushOverlay.update(state, activeProfile)
    this.stickhandleOverlay.update(state, activeProfile)
    this.hudOverlay.update(state, announcer, activeProfile)
    this.gameOverOverlay.update(state, activeProfile)
  }

  private getActiveProfile(name: string): PlayerProfile | null {
    return this.titleOverlay.getActiveProfile(name)
  }
}
