// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import type { PlayerProfile } from './profiles'
import { describePlayer, nextTarget, playerPicture, PlayerPageView } from './player-page'

const profile = (over: Partial<PlayerProfile> = {}): PlayerProfile => ({
  name: 'Cora', jerseyNumber: 15, highScore: 0, gamesPlayed: 0, tutorialComplete: false, ...over,
})
const el = <T extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<T>(selector)!

// jsdom has no modal dialogs.
HTMLDialogElement.prototype.showModal = function () { this.open = true }
HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new Event('close')) }

afterEach(() => document.body.replaceChildren())

it('picks a reachable target just above the current best', () => {
  expect(nextTarget(0)).toBe(100)
  expect(nextTarget(99)).toBe(100)
  expect(nextTarget(100)).toBe(200)
  expect(nextTarget(480)).toBe(500)
  expect(nextTarget(500)).toBe(750)
  expect(nextTarget(1250)).toBe(1500)
  expect(nextTarget(2000)).toBe(2500)
  expect(nextTarget(2300)).toBe(2500)
})

it('gives Cora and Colby their own accolades and everyone else a default', () => {
  const cora = describePlayer(profile())
  expect(cora.accolade).toBe('Hardest worker on the ice')
  expect(cora.hero).toBe('/players/cora.png')
  expect(cora.theme).toBe('lightning')

  const colby = describePlayer(profile({ name: 'colby', jerseyNumber: 27, nickname: 'Zamboni Car' }))
  expect(colby.accolade).toBe('Colby car goes side to side')
  expect(colby.theme).toBe('zamboni')
  // Colby in goalie gear, cut out of the photo.
  expect(colby.hero).toBe('/players/colby.webp')

  const guest = describePlayer(profile({ name: 'Maya' }))
  expect(guest.theme).toBe('ice')
  expect(guest.accolade).toBeTruthy()

  const caleb = describePlayer(profile({ name: 'Caleb', jerseyNumber: 26 }))
  expect(caleb.accolade).toBe('Coder, sailor, goal scorer')
  expect(caleb.accolade).not.toBe(guest.accolade)
  expect(caleb.cheer).toMatch(/tiller/)
  expect(caleb.cheer).not.toBe(guest.cheer)
})

it('shows Caleb with the chicken on his page, and his number', async () => {
  const { BUILTIN_PROFILES } = await import('./profiles')
  const caleb = BUILTIN_PROFILES.find(p => p.name === 'Caleb')!
  // His card on the menu keeps the close-up; the page has room for the chicken.
  expect(caleb.avatar).toBe('/avatars/caleb.jpg')
  expect(describePlayer(caleb).photo).toBe('/players/caleb.jpg')

  const view = new PlayerPageView(document.body, { onPlay: () => {}, onPenalty: () => {}, onRush: () => {} })
  view.open(caleb)
  expect(el('.pp-number').textContent).toBe('#26')
  expect(el('.pp-badge').hidden).toBe(false)
  expect(el<HTMLImageElement>('.pp-face').hidden).toBe(false)
  expect(el<HTMLImageElement>('.pp-face').src).toContain('/players/caleb.jpg')
  expect(el('.pp-initial').hidden).toBe(true)
  expect(el('.pp-cheer').textContent).toMatch(/tiller.*Codes on land, sails on water, scores on ice\./)

  // The page's own picture does not depend on the saved profile carrying one.
  view.open(profile({ name: 'caleb', jerseyNumber: 26 }))
  expect(el<HTMLImageElement>('.pp-face').hidden).toBe(false)
  expect(el<HTMLImageElement>('.pp-face').src).toContain('/players/caleb.jpg')
  expect(el('.pp-initial').hidden).toBe(true)

  // Anyone without one still gets their own avatar, or their initial.
  view.open(profile({ name: 'Maya', jerseyNumber: 4, avatar: '/avatars/maya.jpg' }))
  expect(el('.pp-badge').hidden).toBe(false)
  expect(el<HTMLImageElement>('.pp-face').src).toContain('/avatars/maya.jpg')
  view.open(profile({ name: 'Maya', jerseyNumber: undefined }))
  expect(el<HTMLImageElement>('.pp-face').hidden).toBe(true)
  expect(el('.pp-initial').hidden).toBe(false)
})

it('invites a first run when nothing has been played', () => {
  const page = describePlayer(profile())
  expect(page.stats.map(stat => stat.label)).toEqual(['High score', 'Runs played', 'Penalty shot', 'Stickhandle', 'Defender Rush'])
  expect(page.stats[0].value).toBe('0')
  expect(page.stats.slice(2).every(stat => stat.empty)).toBe(true)
  expect(page.target).toBe('Put your first score on the board.')
})

it('formats saved stats and the gap to the next target', () => {
  const page = describePlayer(profile({
    highScore: 1250, gamesPlayed: 14, penaltyBest: 4, stickhandleBest: 84, rushBest: 11,
  }))
  expect(page.stats.map(stat => stat.value)).toEqual(['1,250', '14', '4 of 5 goals', '84 crossings', '11 of 15 waves'])
  expect(page.stats.some(stat => stat.empty)).toBe(false)
  expect(page.target).toBe('Next target: 1,500. That is 250 more than your best.')
})

it('shows the player and starts a run or a penalty series for them', () => {
  const play = vi.fn(), penalty = vi.fn()
  const view = new PlayerPageView(document.body, { onPlay: play, onPenalty: penalty, onRush: () => {} })
  const cora = profile({ highScore: 300 })
  const colby = profile({ name: 'Colby', jerseyNumber: 27, avatar: '/avatars/colby.jpg' })

  view.open(cora)
  const page = el<HTMLDialogElement>('.player-page')
  expect(page.open).toBe(true)
  expect(page.dataset.theme).toBe('lightning')
  expect(el('.pp-name').textContent).toBe('Cora')
  expect(el('.pp-number').textContent).toBe('#15')
  expect(el('.pp-accolade strong').textContent).toBe('Hardest worker on the ice')
  expect(el<HTMLImageElement>('.pp-hero').src).toContain('/players/cora.png')
  expect(el('.pp-car').hidden).toBe(true)
  expect(el('.pp-play').textContent).toContain('Play as Cora')
  expect(el('.pp-stats').textContent).toContain('300')

  expect(document.querySelector('.pp-other')).toBeNull()
  view.open(colby)
  expect(page.dataset.theme).toBe('zamboni')
  expect(el('.pp-accolade strong').textContent).toBe('Colby car goes side to side')
  expect(el('.pp-car').hidden).toBe(false)
  // The goalie cutout stands in for the round badge, with the car still driving past.
  expect(el('.pp-hero').hidden).toBe(false)
  expect(el<HTMLImageElement>('.pp-hero').src).toContain('/players/colby.webp')
  expect(el('.pp-badge').hidden).toBe(true)

  el('.pp-play').click()
  expect(page.open).toBe(false)
  expect(play).toHaveBeenCalledOnce()
  view.open(colby)
  el('.pp-penalty').click()
  expect(penalty).toHaveBeenCalledOnce()
  expect(page.open).toBe(false)
})

it('has a Defender Rush button on every page, which starts the mode for that skater', async () => {
  const { BUILTIN_PROFILES } = await import('./profiles')
  const rush = vi.fn(), play = vi.fn(), penalty = vi.fn()
  const view = new PlayerPageView(document.body, { onPlay: play, onPenalty: penalty, onRush: rush })
  const page = () => el<HTMLDialogElement>('.player-page')
  const skaters = [...BUILTIN_PROFILES, profile({ name: 'Maya', jerseyNumber: undefined })]
  expect(skaters.map(skater => skater.name)).toEqual(['Cora', 'Colby', 'Caleb', 'Maya'])
  skaters.forEach((skater, i) => {
    view.open(skater)
    const button = el<HTMLButtonElement>('.pp-actions .pp-rush')
    expect(button.hidden).toBe(false)
    expect(button.disabled).toBe(false)
    expect(button.textContent?.trim()).toBe('Defender Rush')
    button.click()
    expect(rush).toHaveBeenCalledTimes(i + 1)
    expect(page().open).toBe(false)
  })
  expect(play).not.toHaveBeenCalled()
  expect(penalty).not.toHaveBeenCalled()
})

it('falls back to an initial and no number for a custom player', () => {
  const view = new PlayerPageView(document.body, { onPlay: () => {}, onPenalty: () => {}, onRush: () => {} })
  const solo = profile({ name: 'Maya', jerseyNumber: undefined })
  view.open(solo)
  expect(el('.pp-number').hidden).toBe(true)
  expect(el('.pp-initial').textContent).toBe('M')
})

it('opens from the title screen for the selected skater and starts their run', async () => {
  const storage = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  })
  const { OverlayController } = await import('./ui-overlay')
  const { GameState } = await import('./game-state')
  const state = new GameState()
  const start = vi.fn(), rush = vi.fn()
  const view = new OverlayController({ onReplay: start, onRush: rush })
  view.update(state, { getCurrentText: () => null } as never)

  expect(el('.page-link').hidden).toBe(true)
  el('.skaters button').click()
  expect(el('.page-link').hidden).toBe(false)
  expect(el('.page-link').textContent).toBe('Cora’s page')
  el('.page-link').click()
  expect(el<HTMLDialogElement>('.player-page').open).toBe(true)
  expect(el('.pp-name').textContent).toBe('Cora')

  el('.pp-play').click()
  expect(start).toHaveBeenCalledOnce()
  expect(el<HTMLDialogElement>('.player-page').open).toBe(false)

  // Defender Rush starts from the page too.
  el('.page-link').click()
  el('.pp-rush').click()
  expect(rush).toHaveBeenCalledOnce()
  expect(el<HTMLDialogElement>('.player-page').open).toBe(false)
  vi.unstubAllGlobals()
})

it('gives a player called constructor or toString the same page as any other new player', () => {
  const page = describePlayer(profile({ name: 'Maya', jerseyNumber: undefined }))
  for (const name of ['constructor', 'toString', '__proto__']) {
    expect(describePlayer(profile({ name, jerseyNumber: undefined }))).toEqual(page)
    expect(playerPicture(profile({ name, jerseyNumber: undefined, avatar: '/avatars/maya.jpg' })))
      .toEqual(playerPicture(profile({ name: 'Maya', jerseyNumber: undefined, avatar: '/avatars/maya.jpg' })))
  }
})
