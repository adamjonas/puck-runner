import { beforeEach, expect, it, vi } from 'vitest'

const storage = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (key: string) => storage.get(key) ?? null,
  setItem: (key: string, value: string) => storage.set(key, value),
})

// Stands in for every node and parameter of the Web Audio graph.
const node: any = new Proxy(function () {}, {
  get: (_target, key) => key === 'then' ? undefined : node,
  apply: () => node,
  set: () => true,
})
const oscillators = vi.fn(() => node)
vi.stubGlobal('AudioContext', class {
  state = 'running'
  currentTime = 0
  sampleRate = 8000
  destination = node
  createOscillator = oscillators
  createGain = () => node
  createBiquadFilter = () => node
  createBuffer = () => node
  createBufferSource = () => node
})

const reopen = () => { vi.resetModules(); return import('./audio') }

beforeEach(() => {
  storage.clear()
  oscillators.mockClear()
})

it('is muted until someone turns the sound on, and then stays on the next time the game is opened', async () => {
  let audio = await reopen()
  expect(audio.isAudioMuted()).toBe(true)
  audio.setAudioMuted(false)
  expect(audio.isAudioMuted()).toBe(false)

  audio = await reopen()
  expect(audio.isAudioMuted()).toBe(false)
  audio.setAudioMuted(true)
  audio = await reopen()
  expect(audio.isAudioMuted()).toBe(true)
})

it('still turns on for this visit when the browser will not save the choice', async () => {
  const blocked = vi.spyOn(localStorage, 'getItem').mockImplementation(() => { throw new Error('denied') })
  const refused = vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new Error('denied') })
  const audio = await reopen()
  expect(audio.isAudioMuted()).toBe(true)
  audio.setAudioMuted(false)
  expect(audio.isAudioMuted()).toBe(false)
  blocked.mockRestore()
  refused.mockRestore()
})

it('makes no game sound while muted, and the end-of-run hush leaves the choice alone', async () => {
  const audio = await reopen()
  audio.initAudio()
  audio.playSound('coin')
  expect(oscillators).not.toHaveBeenCalled()

  audio.setAudioMuted(false)
  audio.playSound('coin')
  expect(oscillators).toHaveBeenCalledOnce()

  audio.muteAudio()
  audio.playSound('coin')
  expect(oscillators).toHaveBeenCalledOnce()
  audio.unmuteAudio()
  expect(audio.isAudioMuted()).toBe(false)
  audio.playSound('coin')
  expect(oscillators).toHaveBeenCalledTimes(2)

  audio.setAudioMuted(true)
  audio.unmuteAudio()
  audio.playSound('coin')
  expect(oscillators).toHaveBeenCalledTimes(2)
})
