// @vitest-environment jsdom
import { expect, it, vi } from 'vitest'
import { TrackingDrillView } from './tracking-drill-view'
import { GameState } from './game-state'
import { cameraFacingPlayer } from './camera-perspective'

it('shows live drill instructions, hides stale dots, and provides an exit without starting a run', () => {
  const root = document.createElement('div')
  const onMenu = vi.fn()
  const view = new TrackingDrillView(root, onMenu)
  const state = new GameState()
  state.screen = 'calibrating'
  state.syncTime(1000)
  view.update(state)
  expect(root.textContent).toContain('Reconnecting')
  state.relayConnected = true
  view.update(state)
  expect(root.textContent).toContain('Open PuckTracker')
  expect(root.querySelector('.drill-stats b')!.textContent).toBe('—')
  state.trackerConnected = true
  view.update(state)
  expect(root.textContent).toContain('Waiting for camera')
  state.lastInputTime = 1000
  state.inputRate = 30
  state.trackingDelayMs = 42
  state.confidence = 0.9
  state.rawX = 0.5
  view.update(state)
  expect(root.textContent).toContain('Move LEFT')
  expect(root.querySelector('.drill-timing')!.textContent).toBe('30 Hz · ~42 ms')
  expect(state.screen).toBe('calibrating')
  expect(state.score).toBe(0)
  state.syncTime(1201)
  view.update(state)
  expect(root.querySelector<HTMLElement>('.detected-dot')!.hidden).toBe(true)
  expect(root.querySelector('.drill-timing')!.textContent).toBe('')
  expect(root.textContent).toContain('Waiting for camera')
  const button = Array.from(root.querySelectorAll('button')).find((b) => b.textContent === 'Back to menu')!
  button.click()
  expect(onMenu).toHaveBeenCalledOnce()
  state.screen = 'title'
  view.update(state)
  expect((root.firstChild as HTMLElement).style.display).toBe('none')
})

it('flips a camera sample immediately and remembers the setup in this browser', () => {
  const settings = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => settings.get(key) ?? null,
    setItem: (key: string, value: string) => settings.set(key, value),
  })
  const root = document.createElement('div')
  const view = new TrackingDrillView(root, vi.fn())
  const state = new GameState()
  state.syncTime(1000)
  Object.assign(state, { screen: 'calibrating', trackerConnected: true, lastInputTime: 1000,
    rawX: .25, rawY: .5, confidence: .96, cameraFacingPlayer: cameraFacingPlayer() })
  view.update(state)
  const swap = root.querySelector<HTMLButtonElement>('.drill-swap')!
  expect(root.textContent).toContain('Camera facing you')
  swap.click()
  view.update(state)
  expect(root.textContent).toContain('Camera behind you')
  expect(root.querySelector<HTMLElement>('.detected-dot')!.style.left).toBe('75%')
  expect(cameraFacingPlayer()).toBe(false)
  swap.click()
  expect(cameraFacingPlayer()).toBe(true)
  vi.unstubAllGlobals()
})

it('shows a player-oriented camera preview and a specific action without awarding paused targets', () => {
  const root = document.createElement('div')
  const view = new TrackingDrillView(root, vi.fn())
  const state = new GameState()
  Object.assign(state, { screen: 'calibrating', trackerConnected: true, playerView: true,
    rawX: .2, rawY: .25, cameraConfidence: .96, trackingPause: 'moved' })
  for (let t = 1000; t <= 2400; t += 50) {
    state.lastInputTime = t
    state.syncTime(t)
    view.update(state)
  }
  const dot = root.querySelector<HTMLElement>('.detected-dot')!
  expect(dot.hidden).toBe(false)
  expect(dot.classList.contains('preview')).toBe(true)
  expect([dot.style.left, dot.style.top]).toEqual(['20%', '75%'])
  expect(root.querySelector<HTMLButtonElement>('.drill-swap')!.hidden).toBe(true)
  expect(root.textContent).toContain('Keep area')
  expect(root.textContent).toContain('0 / 7')
  state.trackingPause = 'moving'
  view.update(state)
  expect(root.textContent).toContain('keep it still')
  state.trackingPause = 'marking'
  view.update(state)
  expect(root.textContent).toContain('Use area')
  state.trackingPause = undefined
  state.confidence = .95
  view.update(state)
  expect(dot.classList.contains('preview')).toBe(false)
  expect(root.textContent).toContain('100%')
  expect(root.textContent).toContain('Move LEFT')
})
