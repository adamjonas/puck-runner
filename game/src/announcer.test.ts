// @vitest-environment jsdom
import { expect, it, vi } from 'vitest'
import { Announcer } from './announcer'
import { playSound } from './audio'

vi.mock('./audio', () => ({ playSound: vi.fn(), isAudioMuted: () => false }))

it('shows callouts on screen with their sound effect, most important first, and never speaks them', () => {
  const speak = vi.fn()
  vi.stubGlobal('SpeechSynthesisUtterance', class { constructor(readonly text: string) {} })
  vi.stubGlobal('speechSynthesis', {
    speak, cancel: vi.fn(), addEventListener: vi.fn(),
    getVoices: () => [{ name: 'Daniel', lang: 'en-GB' }],
  })
  const announcer = new Announcer()
  announcer.announce('Nice!', null, 2)
  announcer.announce('ON FIRE!', 'combo', 4)
  announcer.update(1000)
  expect(announcer.getCurrentText()).toBe('ON FIRE!')
  expect(playSound).toHaveBeenCalledWith('combo')

  announcer.update(2000) // still on screen
  expect(announcer.getCurrentText()).toBe('ON FIRE!')
  announcer.update(3000)
  expect(announcer.getCurrentText()).toBe('Nice!')
  announcer.clear()
  expect(announcer.getCurrentText()).toBeNull()
  expect(speak).not.toHaveBeenCalled()
})
