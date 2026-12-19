// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import type { Announcer } from './announcer'
import { isAudioMuted, muteAudio, setAudioMuted, unmuteAudio } from './audio'
import { GameState } from './game-state'
import { setReducedEffects } from './graphics-settings'
import { recordPenaltyResult } from './profiles'
import { OverlayController } from './ui-overlay'

const el = <T extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<T>(selector)!
const announcer = { getCurrentText: () => null } as unknown as Announcer
const storage = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (key: string) => storage.get(key) ?? null,
  setItem: (key: string, value: string) => storage.set(key, value),
  removeItem: (key: string) => storage.delete(key),
})

afterEach(() => {
  document.body.replaceChildren()
  setReducedEffects(false)
  setAudioMuted(false)
  unmuteAudio()
  storage.clear()
})

it('starts as a guest, switches to a skater without waiting for another frame and hides offscreen controls', () => {
  const state = new GameState()
  const start = vi.fn(() => state.startCountdown(500))
  const view = new OverlayController({ onReplay: start })
  view.update(state, announcer)
  expect(state.playerName).toBe('')
  expect(el('.finish').hidden).toBe(true)
  el('.skaters button').click()
  expect(state.playerName).toBe('Cora')
  expect(document.activeElement).toBe(el('.start-run'))
  el('.start-run').click()
  expect(start).toHaveBeenCalledOnce()
  view.update(state, announcer)
  expect(el('.title-screen').hidden).toBe(true)
  expect(el('.dial strong').textContent).toBe('3')
  expect(el('.drop-name').textContent).toContain('CORA #12')
})

it('returns to the selected skater after penalty shots and displays both personal bests', () => {
  const state = new GameState()
  const view = new OverlayController({ onPenalty: () => state.startPenalty(), onMenu: () => state.reset() })
  view.update(state, announcer)
  el('.skaters button').click()
  el('.start-penalty').click()
  view.update(state, announcer)
  expect(state.screen).toBe('penalty')
  expect(el('.title-screen').hidden).toBe(true)
  expect(el('.ps-name').textContent).toContain('Cora')
  recordPenaltyResult(state.playerName, 4)
  el('.ps-exit').click()
  view.update(state, announcer)
  expect(state.screen).toBe('title')
  expect(el('.penalty').hidden).toBe(true)
  expect(el('.current-player').textContent).toBe('Best 0 · Goals 4/5')
})

it('uses text for player names and excludes the decorative initial from the accessible name', () => {
  const state = new GameState()
  const view = new OverlayController()
  view.update(state, announcer)
  el<HTMLInputElement>('.roster input').value = '<b>Skater</b>'
  el('.roster form').dispatchEvent(new Event('submit', { cancelable: true }))
  const chosen = el('.skaters [aria-pressed=true]')
  expect(chosen.querySelector('.skater-name b')?.textContent).toBe('<b>Skater</b>')
  expect(chosen.querySelector('b b')).toBeNull()
  expect(chosen.querySelector('.portrait')?.getAttribute('aria-hidden')).toBe('true')
  expect(state.playerName).toBe('<b>Skater</b>')
})

it('maintains the user mute choice across temporary game-over muting and the next countdown', () => {
  const s = new GameState()
  const view = new OverlayController()
  view.update(s, announcer)
  el('.audio').click()
  muteAudio()
  unmuteAudio()
  expect(isAudioMuted()).toBe(true)
  expect(el('.audio').getAttribute('aria-label')).toBe('Unmute sound')
  el('.audio').click()
  expect(isAudioMuted()).toBe(false)
})

it('shows paid touches in this streak, independently of the frequency detector', () => {
  const state = new GameState()
  const view = new OverlayController()
  state.beginPlaying(1000)
  state.stickhandlingActive = true
  view.update(state, announcer)
  expect(el('.handling').hidden).toBe(true)
  state.stickhandlingActive = false
  state.touchStreak = 27
  view.update(state, announcer)
  expect(el('.handling').hidden).toBe(false)
  expect(el('.handling b').textContent).toBe('Stickhandling ×27')
  state.touchStreak = 0
  view.update(state, announcer)
  expect(el('.handling').hidden).toBe(true)
})

it('shows coin progress and lives, collapses timing details, and hides callouts when tracking pauses', () => {
  const s = new GameState()
  const onMenu = vi.fn()
  const view = new OverlayController({ onMenu })
  s.beginPlaying(0)
  s.syncTime(1500)
  Object.assign(s, {
    elapsed: 1500, score: 127, lives: 2, coinStreak: 7, multiplier: 3, lastHitTime: 1280,
    lastInputTime: 1480, confidence: .91, latencyBreakdown: 'LAT 25ms',
  })
  view.update(s, announcer)
  expect(el('.score').textContent).toBe('127')
  expect(el('.lives').getAttribute('aria-label')).toBe('2 lives remaining')
  expect(el('.streak').getAttribute('aria-valuenow')).toBe('7')
  expect(el('.multiplier').textContent).toBe('3×')
  expect(el('.callout').textContent).toContain('Hit')
  expect(el('.signal strong').textContent).toBe('Tracking')
  expect(el('#latency').hidden).toBe(true)
  el('.signal button').click()
  s.syncTime(1820)
  view.update(s, announcer)
  expect(el('#latency').textContent).toBe('LAT 25ms')
  expect(el('.signal strong').textContent).toBe('Searching for ball')
  s.screen = 'paused'
  s.trackingRecoveryText = 'Resuming in 2'
  view.update(s, announcer)
  expect(el('.callout').hidden).toBe(true)
  expect(el('.signal').hidden).toBe(true)
  expect(el('.recovery p').textContent).toBe('Resuming in 2')
  el('.recovery button').click()
  expect(onMenu).toHaveBeenCalledOnce()
})

it('skips score counting and confetti under reduced motion while keeping gesture progress', () => {
  setReducedEffects(true)
  const s = new GameState()
  const replay = vi.fn()
  const view = new OverlayController({ onReplay: replay })
  Object.assign(s, { screen: 'game_over', score: 580, highScore: 580, isNewHighScore: true, trackerConnected: true,
    gameOverAction: 'replay', gameOverActionProgress: .55 })
  view.update(s, announcer)
  expect(el('.result-score').textContent).toBe('580')
  expect(el('.confetti').children.length).toBe(0)
  expect(el('.replay i').style.transform).toBe('scaleX(0.55)')
  expect(el('.menu i').style.transform).toBe('scaleX(0)')
  el('.replay').click()
  expect(replay).toHaveBeenCalledOnce()
})

it('plays the high-score count once and resets it across replay', () => {
  const s = new GameState()
  const view = new OverlayController()
  s.screen = 'game_over'
  s.isNewHighScore = true
  s.score = 321
  s.syncTime(100)
  view.update(s, announcer)
  expect(el('.result-score').textContent).toBe('0')
  expect(el('.confetti').childElementCount).toBeGreaterThan(0)
  s.syncTime(1450)
  view.update(s, announcer)
  expect(el('.result-score').textContent).toBe('321')
  s.startCountdown(1600)
  view.update(s, announcer)
  s.screen = 'game_over'
  view.update(s, announcer)
  expect(el('.result-score').textContent).toBe('0')
  expect(el('.confetti').childElementCount).toBe(0)
})
