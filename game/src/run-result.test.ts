// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { muteAudio, playSound } from './audio'
import { GameSessionController } from './game-session-controller'
import { InputManager } from './input'
import { loadProfiles } from './profiles'

vi.mock('./renderer', () => ({ Renderer: class { render() {} } }))
vi.mock('./audio', () => ({
  initAudio: vi.fn(), playSound: vi.fn(), unmuteAudio: vi.fn(), muteAudio: vi.fn(), isAudioMuted: () => true,
  setAudioMuted: vi.fn(), onSoundChange: () => () => {},
}))

const get = <T extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<T>(selector)!
const storage = new Map<string, string>()

describe('the end of a run', () => {
  let session: GameSessionController
  const draw = () => session['overlay'].update(session.state, session['announcer'])
  /** Play a run that ends on `score`. */
  const finish = (score: number) => {
    const { state } = session
    if (state.screen === 'game_over') get('.replay').click()
    else get('.start-run').click()
    draw()
    state.beginPlaying(4000)
    state.score = score
    state.lives = 1
    state.syncTime(9000)
    vi.mocked(playSound).mockClear()
    vi.mocked(muteAudio).mockClear()
    state.loseLife()
    session['scoring'].update(9000, 'hit')
    draw()
    expect(state.screen).toBe('game_over')
  }
  const sounds = () => vi.mocked(playSound).mock.calls.map(([sound]) => sound)

  beforeEach(() => {
    storage.clear()
    storage.set('puck-runner-score-reset-cora-colby-v1', '1')
    // Colby holds the top of the board. Cora's own best is 100.
    storage.set('puck-runner-profiles', JSON.stringify([
      { name: 'Cora', highScore: 100, gamesPlayed: 2, tutorialComplete: true },
      { name: 'Colby', highScore: 1000, gamesPlayed: 9, tutorialComplete: true },
    ]))
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    })
    vi.spyOn(InputManager.prototype, 'connect').mockImplementation(() => {})
    session = new GameSessionController(document.createElement('canvas'))
    draw()
  })
  afterEach(() => {
    session['input'].destroy()
    document.body.replaceChildren()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('calls a skater’s own best a personal best while someone else holds the high score', () => {
    get('.skaters button').click()
    expect(session.state.playerName).toBe('Cora')
    finish(300)
    expect(get('.result-flag').textContent).toBe('New personal best')
    expect(get('.result-message').textContent).toMatch(/^Cora.* set a new personal best/)
    expect(get('.result-best').textContent).toBe('1,000')
    expect(get('.finish').classList.contains('record')).toBe(true)
    expect(loadProfiles()[0]).toMatchObject({ name: 'Cora', highScore: 300, gamesPlayed: 3 })
    // The fanfare plays, and before the run goes quiet.
    expect(sounds()).toEqual(['hit', 'silky_mitts'])
    expect(vi.mocked(playSound).mock.invocationCallOrder.at(-1)!).toBeLessThan(vi.mocked(muteAudio).mock.invocationCallOrder[0])

    // Played again without going back to the menu: equalling the new best is not beating it.
    finish(300)
    expect(get('.result-flag').textContent).toBe('Final score')
    expect(get('.finish').classList.contains('record')).toBe(false)
    expect(sounds()).toEqual(['hit', 'game_over'])

    finish(1200)
    expect(get('.result-flag').textContent).toBe('New high score')
    expect(get('.result-best').textContent).toBe('1,200')
    expect(sounds()).toEqual(['hit', 'silky_mitts'])
  })

  it('gives a guest no personal best and no place on the board', () => {
    expect(session.state.playerName).toBe('')
    finish(5000)
    expect(get('.result-flag').textContent).toBe('Final score')
    expect(get('.result-message').textContent).not.toContain('personal best')
    expect(get('.result-best').textContent).toBe('1,000')
    expect(sounds()).toEqual(['hit', 'game_over'])
    expect(loadProfiles().map(profile => profile.highScore)).toEqual([100, 1000, 0])
  })

  it('tells the player with a ball to center it before a hold chooses anything', () => {
    finish(50)
    expect(get('.result-center').hidden).toBe(true)
    session.state.trackerConnected = true
    draw()
    expect(get('.result-center').hidden).toBe(false)
    expect(get('.result-center').textContent).toBe('Center the ball to enable gestures')
    session.state.gameOverCentered = true
    draw()
    expect(get('.result-center').hidden).toBe(true)
    // With no ball there is nothing to center.
    session.state.gameOverCentered = false
    session.state.trackerConnected = false
    draw()
    expect(get('.result-center').hidden).toBe(true)
  })
})

describe('a frame that fails', () => {
  it('is reported once and does not stop the game', () => {
    const storageStub = { getItem: () => null, setItem: () => {}, removeItem: () => {} }
    vi.stubGlobal('localStorage', storageStub)
    vi.spyOn(InputManager.prototype, 'connect').mockImplementation(() => {})
    const frames: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (frame: FrameRequestCallback) => frames.push(frame))
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const session = new GameSessionController(document.createElement('canvas'))
    const fault = new Error('lost the picture')
    const render = vi.spyOn(session['renderer'], 'render').mockImplementation(() => { throw fault })
    try {
      session.start()
      for (let i = 0; i < 3; i++) frames[i](1000 + i * 16)
      expect(frames).toHaveLength(4)
      expect(error).toHaveBeenCalledOnce()
      expect(error.mock.calls[0]).toContain(fault)
      render.mockImplementation(() => {})
      frames[3](1048)
      expect(frames).toHaveLength(5)
      expect(render).toHaveBeenCalledTimes(4)
    } finally {
      session['input'].destroy()
      document.body.replaceChildren()
      vi.restoreAllMocks()
      vi.unstubAllGlobals()
    }
  })
})
