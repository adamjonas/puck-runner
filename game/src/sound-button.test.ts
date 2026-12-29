// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { isAudioMuted, onSoundChange, setAudioMuted } from './audio'
import { wireSoundButton } from './sound-button'

const storage = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (key: string) => storage.get(key) ?? null,
  setItem: (key: string, value: string) => storage.set(key, value),
})
const add = () => {
  const button = wireSoundButton(document.createElement('button'))
  document.body.append(button)
  return button
}

afterEach(() => {
  document.body.replaceChildren()
  setAudioMuted(true)
  storage.clear()
})

it('gives every screen the same switch: pressing any copy changes them all and saves the choice', () => {
  const menu = add(), game = add()
  expect(menu.title).toBe('Turn sound on')
  expect(game.getAttribute('aria-label')).toBe('Turn sound on')

  game.click()
  expect(isAudioMuted()).toBe(false)
  expect(storage.get('puck-runner-sound')).toBe('true')
  for (const button of [menu, game]) {
    expect(button.title).toBe('Turn sound off')
    expect(button.getAttribute('aria-label')).toBe('Turn sound off')
  }
  const late = add() // a screen built after the sound was turned on
  expect(late.title).toBe('Turn sound off')

  menu.click()
  expect(isAudioMuted()).toBe(true)
  for (const button of [menu, game, late]) expect(button.title).toBe('Turn sound on')
})

it('shows a different picture for on and off', () => {
  const button = add()
  const off = button.innerHTML
  button.click()
  expect(button.innerHTML).not.toBe(off)
  expect(button.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true')
})

it('tells whoever is listening at the moment of the press, so music can start inside that click', () => {
  const heard: boolean[] = []
  const stop = onSoundChange(() => heard.push(isAudioMuted()))
  const button = add()
  button.click()
  expect(heard).toEqual([false])
  setAudioMuted(false) // no change, no news
  expect(heard).toEqual([false])
  stop()
  button.click()
  expect(heard).toEqual([false])
})

it('lets go of the keyboard after a mouse or finger press, so Space still starts the game', () => {
  const button = add()
  button.focus()
  button.dispatchEvent(new MouseEvent('click', { detail: 1, bubbles: true }))
  expect(isAudioMuted()).toBe(false)
  expect(document.activeElement).not.toBe(button)
  // Pressed from the keyboard, it keeps the place the player tabbed to.
  button.focus()
  button.click()
  expect(isAudioMuted()).toBe(true)
  expect(document.activeElement).toBe(button)
})
