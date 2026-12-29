import { expect, it, vi } from 'vitest'
import { GameState } from './game-state'
import { MusicPlayer, musicQuiet, trackTitle, type MusicAudio, type Track } from './music'

const track = (file: string): Track => ({ title: trackTitle(file), url: '/music/' + file })
const library = ['AC-DC - Thunderstruck.mp3', '03 Born to Run.m4a', 'Family Jam.mp3'].map(track)

it('reads a title from a file name', () => {
  expect(trackTitle('03 Born to Run.m4a')).toBe('Born to Run')
  expect(trackTitle('Bon_Jovi_-_Its_My_Life.mp3')).toBe('Bon Jovi - Its My Life')
  expect(trackTitle('/music/AC-DC - Thunderstruck.mp3')).toBe('AC-DC - Thunderstruck')
  expect(trackTitle('/music/Born%20to%20Run.mp3')).toBe('Born to Run')
  // A percent sign that is no escape must not stop the game from loading.
  expect(trackTitle('/music/100% Hockey.mp3')).toBe('100% Hockey')
})

it('plays at full volume on menus, results and every mode, and drops low only while fixing tracking', () => {
  const state = new GameState()
  expect(musicQuiet(state)).toBe(false) // title screen and player pages
  state.startCountdown(0)
  expect(musicQuiet(state)).toBe(false)
  state.beginPlaying(3000)
  expect(musicQuiet(state)).toBe(false)
  state.screen = 'paused'
  expect(musicQuiet(state)).toBe(true)
  state.screen = 'game_over'
  expect(musicQuiet(state)).toBe(false)
  state.startPenalty()
  expect(musicQuiet(state)).toBe(false)
  state.startStickhandle()
  expect(musicQuiet(state)).toBe(false)
  state.reset()
  state.screen = 'calibrating'
  expect(musicQuiet(state)).toBe(true)
})

function fakeAudio() {
  const audio = {
    src: '', volume: 1, currentTime: 0, paused: true, onended: null as null | (() => void),
    onerror: null as null | (() => void),
    play: vi.fn(() => { audio.paused = false; return Promise.resolve() }),
    pause: vi.fn(() => { audio.paused = true }),
  }
  return audio satisfies MusicAudio
}

it('plays nothing until the sound is turned on, stops when it is turned off and picks the song up again', () => {
  const audio = fakeAudio()
  const create = vi.fn(() => audio)
  let on = false
  const player = new MusicPlayer(library, create, () => on)

  player.update(false, 16)
  player.unblock() // the first click of a visit starts nothing either
  expect(create).not.toHaveBeenCalled()
  expect(player.nowPlaying).toBeNull()

  on = true
  player.update(false, 16)
  expect(audio.play).toHaveBeenCalledOnce()
  expect(player.nowPlaying).toBe('AC-DC - Thunderstruck')
  player.update(false, 2000)
  expect(audio.volume).toBeCloseTo(0.5)
  audio.currentTime = 42

  on = false
  player.update(false, 16)
  player.update(false, 16)
  expect(audio.pause).toHaveBeenCalledOnce()
  expect(audio.paused).toBe(true)
  expect(player.nowPlaying).toBeNull()
  player.unblock()
  expect(audio.play).toHaveBeenCalledOnce()

  on = true
  player.update(false, 16)
  expect(audio.play).toHaveBeenCalledTimes(2)
  expect(audio.src).toBe('/music/AC-DC - Thunderstruck.mp3')
  expect(audio.currentTime).toBe(42)
  expect(audio.volume).toBeLessThan(0.1) // fades back in
  expect(player.nowPlaying).toBe('AC-DC - Thunderstruck')
  player.update(false, 16)
  expect(audio.play).toHaveBeenCalledTimes(2)
})

it('once on, starts straight away, fades, keeps one song going across screens and rotates when it ends', () => {
  const audio = fakeAudio()
  const player = new MusicPlayer(library, () => audio, () => true)

  player.update(false, 16)
  expect(audio.src).toBe('/music/AC-DC - Thunderstruck.mp3')
  expect(audio.play).toHaveBeenCalledOnce()
  expect(player.nowPlaying).toBe('AC-DC - Thunderstruck')
  expect(audio.volume).toBeLessThan(0.1)
  player.update(false, 2000)
  expect(audio.volume).toBeCloseTo(0.5)

  player.update(true, 2000)
  expect(audio.volume).toBeCloseTo(0.12)
  player.update(false, 2000)
  expect(audio.volume).toBeCloseTo(0.5)
  expect(audio.play).toHaveBeenCalledOnce()
  expect(audio.paused).toBe(false)

  audio.onended!()
  expect(audio.src).toBe('/music/03 Born to Run.m4a')
  expect(audio.currentTime).toBe(0)
  audio.onended!()
  audio.onended!()
  expect(audio.src).toBe('/music/AC-DC - Thunderstruck.mp3')
})

it('waits for the first key press or click when the browser refuses to play', async () => {
  const audio = fakeAudio()
  let allowed = false
  audio.play = vi.fn(() => allowed ? Promise.resolve() : Promise.reject(new Error('NotAllowedError')))
  const player = new MusicPlayer(library, () => audio, () => true)
  player.update(false, 16)
  await Promise.resolve(); await Promise.resolve()
  expect(player.nowPlaying).toBeNull()
  player.update(false, 16)
  expect(audio.play).toHaveBeenCalledOnce() // no retry storm

  allowed = true
  player.unblock()
  expect(audio.play).toHaveBeenCalledTimes(2)
  expect(audio.src).toBe('/music/AC-DC - Thunderstruck.mp3')
  expect(player.nowPlaying).toBe('AC-DC - Thunderstruck')
  player.unblock()
  expect(audio.play).toHaveBeenCalledTimes(2)
})

it('does not start on a later click when the sound was turned off while the browser was refusing', async () => {
  const audio = fakeAudio()
  let allowed = false
  audio.play = vi.fn(() => allowed ? Promise.resolve() : Promise.reject(new Error('NotAllowedError')))
  let on = true
  const player = new MusicPlayer(library, () => audio, () => on)
  player.update(false, 16)
  await Promise.resolve(); await Promise.resolve()

  on = false
  player.update(false, 16)
  allowed = true
  player.unblock()
  expect(audio.play).toHaveBeenCalledOnce()

  on = true
  player.update(false, 16)
  expect(audio.play).toHaveBeenCalledTimes(2)
  expect(player.nowPlaying).toBe('AC-DC - Thunderstruck')
})

it('stays silent with an empty library', () => {
  const create = vi.fn(fakeAudio)
  const player = new MusicPlayer([], create, () => true)
  player.update(false, 16)
  expect(create).not.toHaveBeenCalled()
  expect(player.nowPlaying).toBeNull()
})

it('skips a song that will not load, and stops asking once every song has failed in a row', () => {
  const audio = fakeAudio()
  const player = new MusicPlayer(library, () => audio, () => true)
  player.update(false, 16)
  expect(audio.src).toBe('/music/AC-DC - Thunderstruck.mp3')
  audio.onerror!()
  expect(audio.src).toBe('/music/03 Born to Run.m4a')
  expect(player.nowPlaying).toBe('Born to Run')
  audio.onended!() // one that plays through starts the count again
  audio.onerror!()
  audio.onerror!()
  expect(player.nowPlaying).toBe('Born to Run')

  audio.onerror!()
  audio.onerror!()
  audio.onerror!()
  expect(player.nowPlaying).toBeNull()
  const plays = audio.play.mock.calls.length
  player.update(false, 16)
  player.unblock()
  player.update(false, 16)
  expect(audio.play).toHaveBeenCalledTimes(plays)
})

it('moves on at once, without waiting for a click, when the browser cannot play the file', async () => {
  const audio = fakeAudio()
  let playable = false
  audio.play = vi.fn(() => playable ? Promise.resolve()
    : Promise.reject(Object.assign(new Error('no supported source'), { name: 'NotSupportedError' })))
  const player = new MusicPlayer(library, () => audio, () => true)
  player.update(false, 16)
  const errorOnFirstSong = audio.onerror!
  playable = true
  await Promise.resolve(); await Promise.resolve()
  expect(audio.src).toBe('/music/03 Born to Run.m4a')
  expect(player.nowPlaying).toBe('Born to Run')
  // The page's own error event for that first file must not skip a second song.
  errorOnFirstSong()
  expect(audio.src).toBe('/music/03 Born to Run.m4a')
})
