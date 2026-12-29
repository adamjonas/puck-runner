// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { GameOverOverlayView } from './game-over-overlay-view'
import { GameState } from './game-state'
import { PenaltyOverlay } from './penalty-overlay'
import { playerPicture } from './player-page'
import { BUILTIN_PROFILES, type PlayerProfile } from './profiles'
import { RushOverlay } from './rush-overlay'
import { StickhandleOverlay } from './stickhandle-overlay'

const [cora, colby, caleb] = BUILTIN_PROFILES
const saved = (over: Partial<PlayerProfile> = {}): PlayerProfile => ({
  name: 'Maya', highScore: 0, gamesPlayed: 0, tutorialComplete: true, ...over,
})
const el = <T extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<T>(selector)!

afterEach(() => document.body.replaceChildren())

it('knows the picture on each skater’s page, and whether it is a cutout', () => {
  expect(playerPicture(cora)).toEqual({ src: '/players/cora.png', cutout: true, theme: 'lightning' })
  expect(playerPicture(colby)).toEqual({ src: '/players/colby.webp', cutout: true, theme: 'zamboni' })
  // Caleb with the chicken is a whole photo, not a cutout.
  expect(playerPicture(caleb)).toEqual({ src: '/players/caleb.jpg', cutout: false, theme: 'ice' })
  // The page's picture does not depend on what the saved profile carries.
  expect(playerPicture(saved({ name: 'cora' }))?.src).toBe('/players/cora.png')
  expect(playerPicture(saved({ avatar: '/avatars/maya.jpg' }))).toEqual({ src: '/avatars/maya.jpg', cutout: false, theme: 'ice' })
  expect(playerPicture(saved())).toBeNull()
  expect(playerPicture(null)).toBeNull()
})

/** Every game's end screen, each played to its finish as the given skater. */
function endScreens() {
  const root = document.createElement('div')
  document.body.append(root)
  const over = new GameOverOverlayView({ root, onReplay() {}, onMenu() {} })
  const penalty = new PenaltyOverlay(root)
  const stickhandle = new StickhandleOverlay(root)
  const rush = new RushOverlay(root)
  return {
    Run: {
      card: '.finish .star-card',
      play(profile: PlayerProfile | null, best = false) {
        const state = new GameState()
        over.update(state, profile)
        state.screen = 'game_over'
        state.score = 240
        state.isNewHighScore = best
        over.update(state, profile)
      },
    },
    'Penalty Shot': {
      card: '.ps-final .star-card',
      play(profile: PlayerProfile | null) {
        const state = new GameState()
        state.startPenalty()
        const series = state.penalty!
        for (let shot = 0; shot < 5; shot++) {
          series.cut(-1)
          series.shoot()
          series.update(2300)
        }
        expect(series.phase).toBe('complete')
        penalty.update(state, profile)
      },
    },
    Stickhandle: {
      card: '.sh-final .star-card',
      play(profile: PlayerProfile | null, best = false) {
        const state = new GameState()
        state.startStickhandle()
        const run = state.stickhandle!
        run.update(3000)
        if (best) {
          run.track('left', 3100)
          run.track('right', 3200)
        }
        run.update(60000)
        expect(run.phase).toBe('complete')
        stickhandle.update(state, profile)
      },
    },
    'Defender Rush': {
      card: '.rush-final .star-card',
      play(profile: PlayerProfile | null) {
        const state = new GameState()
        state.startRush()
        const run = state.rush!
        for (let i = 0; i < 400 && run.phase !== 'complete'; i++) run.update(3000)
        expect(run.phase).toBe('complete')
        rush.update(state, profile)
      },
    },
  }
}
const games = ['Run', 'Penalty Shot', 'Stickhandle', 'Defender Rush'] as const

describe.each(games)('the end of %s', game => {
  it('shows the skater’s page picture on a card with their name and number', () => {
    const { card, play } = endScreens()[game]
    play(cora)
    expect(el(card).hidden).toBe(false)
    expect(el(card).closest('[hidden]')).toBeNull()
    expect(el(card).querySelector('img')?.getAttribute('src')).toBe('/players/cora.png')
    expect(el(card).querySelector('figcaption b')?.textContent).toBe('Cora')
    expect(el(card).querySelector('figcaption small')?.textContent).toBe('#15')
    // A cutout stands out of the card, in the colours of the skater's page.
    expect(el(card).classList.contains('cutout')).toBe(true)
    expect(el(card).dataset.theme).toBe('lightning')
  })

  it('has no card for a guest or for a player without a picture', () => {
    const { card, play } = endScreens()[game]
    play(null)
    expect(el(card).hidden).toBe(true)
    play(saved())
    expect(el(card).hidden).toBe(true)
  })

  it('changes with the skater from one game to the next', () => {
    const { card, play } = endScreens()[game]
    play(colby)
    expect(el(card).querySelector('img')?.getAttribute('src')).toBe('/players/colby.webp')
    expect(el(card).dataset.theme).toBe('zamboni')

    play(caleb)
    expect(el(card).hidden).toBe(false)
    expect(el(card).querySelector('img')?.getAttribute('src')).toBe('/players/caleb.jpg')
    expect(el(card).querySelector('figcaption')?.textContent).toBe('Caleb#26')
    expect(el(card).classList.contains('cutout')).toBe(false)
    expect(el(card).dataset.theme).toBe('ice')

    play(saved({ avatar: '/avatars/maya.jpg' }))
    expect(el(card).querySelector('img')?.getAttribute('src')).toBe('/avatars/maya.jpg')
    expect(el(card).querySelector('figcaption b')?.textContent).toBe('Maya')
    expect(el(card).querySelector<HTMLElement>('figcaption small')?.hidden).toBe(true)

    play(null)
    expect(el(card).hidden).toBe(true)
  })
})

it('turns the card gold for a new best, and back for an ordinary finish', () => {
  const screens = endScreens()
  for (const game of ['Run', 'Stickhandle'] as const) {
    const { card, play } = screens[game]
    play(cora, true)
    expect(el(card).classList.contains('gold'), game).toBe(true)
    play(cora)
    expect(el(card).classList.contains('gold'), game).toBe(false)
  }
  // Losing every shot or every wave still gets the card, without the gold.
  for (const game of ['Penalty Shot', 'Defender Rush'] as const) {
    const { card, play } = screens[game]
    play(cora)
    expect(el(card).hidden, game).toBe(false)
    expect(el(card).classList.contains('gold'), game).toBe(false)
  }
})

it('keeps the card out of the way of screen readers, which already hear the name', () => {
  const { card, play } = endScreens().Run
  play(cora)
  expect(el(card).getAttribute('aria-hidden')).toBe('true')
  expect(el(card).querySelector('img')?.alt).toBe('')
})
