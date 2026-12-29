// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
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

describe('Escape during a run', () => {
  let session: GameSessionController
  const draw = () => session['overlay'].update(session.state, session['announcer'])
  const press = (key: string) => {
    const event = new KeyboardEvent('keydown', { key, cancelable: true })
    window.dispatchEvent(event)
    draw()
    return event
  }

  beforeEach(() => {
    storage.clear()
    // Cora has finished the tutorial and has a best of 100 from two runs.
    storage.set('puck-runner-score-reset-cora-colby-v1', '1')
    storage.set('puck-runner-profiles', JSON.stringify([
      { name: 'Cora', highScore: 100, gamesPlayed: 2, bestCombo: '', tutorialComplete: true },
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

  it('leaves the countdown for the main menu', () => {
    get('.start-run').click()
    draw()
    expect(session.state.screen).toBe('countdown')
    const event = press('Escape')
    expect(event.defaultPrevented).toBe(true)
    expect(session.state.screen).toBe('title')
    expect(get('.title-screen').hidden).toBe(false)
  })

  it('ends a run in play and returns to the main menu, with the same skater still chosen', () => {
    get('.skaters button').click()
    get('.start-run').click()
    const { state } = session
    state.beginPlaying(4000)
    state.score = 640
    state.lives = 1
    state.setLane('left', 4100)
    draw()
    expect(state.screen).toBe('playing')

    press('Escape')
    expect(state.screen).toBe('title')
    expect(get('.title-screen').hidden).toBe(false)
    expect(get('.finish').hidden).toBe(true)
    expect(state.playerName).toBe('Cora')
    expect(state.score).toBe(0)
  })

  it('saves nothing from the run it ends, as when a run is left from the pause screen', () => {
    get('.skaters button').click()
    get('.start-run').click()
    session.state.beginPlaying(4000)
    session.state.score = 640
    press('Escape')
    expect(session.state.screen).toBe('title')
    expect(loadProfiles()[0]).toMatchObject({ name: 'Cora', highScore: 100, gamesPlayed: 2 })
    expect(get('.current-player').textContent).toBe('Best 100')
  })

  it('starts the next run fresh, in the middle with all its lives', () => {
    get('.start-run').click()
    const { state } = session
    state.beginPlaying(4000)
    state.score = 640
    state.lives = 1
    press('ArrowLeft')
    expect(state.lane).toBe('left')
    press('Escape')

    press(' ')
    expect(state.screen).toBe('countdown')
    expect([state.score, state.lives, state.lane]).toEqual([0, 3, 'center'])
    // The arrow keys start from the middle too: one press right goes to the right lane.
    state.beginPlaying(9000)
    press('ArrowRight')
    expect(state.lane).toBe('right')
  })

  it('still does nothing on the main menu', () => {
    const event = press('Escape')
    expect(event.defaultPrevented).toBe(false)
    expect(session.state.screen).toBe('title')
  })
})
