// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GameSessionController } from './game-session-controller'
import { InputManager } from './input'
import { loadProfiles, recordPenaltyResult, recordRunResult } from './profiles'
import { playSound } from './audio'

vi.mock('./renderer', () => ({ Renderer: class { render() {} } }))
vi.mock('./audio', () => ({
  initAudio: vi.fn(), playSound: vi.fn(), unmuteAudio: vi.fn(), isAudioMuted: () => false,
  setAudioMuted: vi.fn(), onSoundChange: () => () => {},
}))

const get = <T extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<T>(selector)!
const storage = new Map<string, string>()
const save = vi.fn((key: string, value: string) => storage.set(key, value))

describe('Stickhandle session', () => {
  let session: GameSessionController
  const draw = () => session['overlay'].update(session.state, session['announcer'])
  const button = () => get<HTMLButtonElement>('.start-stickhandle')
  function connect() {
    session.state.trackerConnected = true
    draw()
  }
  function play() {
    connect()
    button().click()
    draw()
    const run = session.state.stickhandle!
    run.update(3000)
    run.track('left', 3100)
    run.track('right', 3200)
    run.track('left', 3300)
    run.update(1200)
    draw()
    return run
  }

  beforeEach(() => {
    vi.clearAllMocks()
    storage.clear()
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: save, removeItem: (key: string) => storage.delete(key),
    })
    vi.spyOn(InputManager.prototype, 'connect').mockImplementation(() => {})
    session = new GameSessionController(document.createElement('canvas'))
    draw()
    save.mockClear()
  })
  afterEach(() => {
    session['input'].destroy()
    document.body.replaceChildren()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('disables the title control with guidance when there is no phone and checks again on start', () => {
    expect(button().disabled).toBe(true)
    expect(get('.stickhandle-hint').textContent).toBe('Connect iPhone to play')
    connect()
    expect(button().disabled).toBe(false)
    session.state.trackerConnected = false
    button().click()
    expect(session.state.screen).toBe('title')
  })

  it('skips the runner tutorial, displays the clock, plays only countdown sounds and saves once', () => {
    get('.skaters button').click()
    const run = play()
    expect(session.state.screen).toBe('stickhandle')
    expect(get('.sh-count').textContent).toBe('2')
    expect(get('.sh-time').textContent).toBe('58.8')
    expect(vi.mocked(playSound).mock.calls.map(args => args[0])).toEqual(['countdown', 'countdown', 'countdown', 'go'])
    expect(save).not.toHaveBeenCalled()
    run.update(60000)
    for (let i = 0; i < 100; i++) { run.update(17); draw() }
    expect(save).toHaveBeenCalledOnce()
    expect(loadProfiles()[0]).toMatchObject({ stickhandleBest: 2, highScore: 0, gamesPlayed: 0, tutorialComplete: false })
    expect(get('.sh-final').textContent).toContain('New best')
    get('.sh-replay').click()
    draw()
    expect(session.state.stickhandle?.previousBest).toBe(2)
    expect(session.state.stickhandle?.phase).toBe('countdown')
    expect(session.state.penalty).toBeNull()
    get('.sh-exit').click()
    draw()
    expect(session.state.screen).toBe('title')
    expect(get('.current-player').textContent).toContain('Handles 2')
  })

  it('loads the same saved bests regardless of the case of the selected name', () => {
    recordPenaltyResult('Cora', 3)
    connect()
    session.state.playerName = 'cOra'
    session['startStickhandle']()
    const run = session.state.stickhandle!
    run.update(3000)
    run.track('left', 3100)
    run.track('right', 3200)
    run.update(60_000)
    session['startStickhandle']()
    expect(session.state.stickhandle?.previousBest).toBe(1)
    session['startPenalty']()
    expect(session.state.penalty?.previousBest).toBe(3)
  })

  it('keeps runner, penalty and count records together on the menu', () => {
    recordPenaltyResult('Cora', 4)
    recordRunResult('Cora', { score: 1250 })
    get('.skaters button').click()
    play().update(60000)
    draw()
    get('.sh-menu').click()
    draw()
    expect(get('.current-player').textContent).toBe('Best ' + (1250).toLocaleString() + ' · Goals 4/5 · Handles 2')
    get('.start-penalty').click()
    expect(session.state.screen).toBe('penalty')
    expect(session.state.stickhandle).toBeNull()
  })

  function trackedFrames() {
    vi.stubGlobal('requestAnimationFrame', vi.fn())
    let now = 1000
    vi.spyOn(performance, 'now').mockImplementation(() => now)
    connect()
    session['lastTime'] = now
    return (dt: number) => {
      now += dt
      session.state.confidence = 1
      session.state.lastInputTime = now
      session['gameLoop'](now)
    }
  }

  it('times the penalty skate and shot on slow displays and ignores time in a suspended tab', () => {
    const frame = trackedFrames()
    get('.start-penalty').click()
    const series = session.state.penalty!
    series.cut(-1, 'ball')
    for (let i = 0; i < 45; i++) frame(100)
    expect(series.remainingMs).toBe(750)
    frame(5000)
    expect(series.remainingMs).toBe(750)
    series.cut(1, 'ball')
    for (let i = 0; i < 7; i++) frame(100)
    expect(series.shot).toBeNull()
    frame(50)
    expect(series.shot?.goal).toBe(true)
    expect(get('.ps-clock b').textContent).toBe('0.0s')
  })

  it('gives a minute of play even when rendering below 20 fps and drops a suspended frame', () => {
    const frame = trackedFrames()
    button().click()
    const run = session.state.stickhandle!
    for (let i = 0; i < 30; i++) frame(100)
    expect(run.phase).toBe('counting')
    frame(5000)
    expect(run.elapsed).toBe(0)
    for (let i = 0; i < 749; i++) frame(80)
    expect(run.remainingMs).toBe(80)
    frame(80)
    expect(run.phase).toBe('complete')
  })

  it('leaves storage untouched after a guest minute or an abandoned profile minute', () => {
    play().update(60000)
    draw()
    expect(get('.sh-final').textContent).toContain('Guest')
    expect(get('.sh-final').textContent).not.toContain('New best')
    get('.sh-menu').click()
    draw()
    get('.skaters button').click()
    play()
    get('.sh-exit').click()
    draw()
    expect(save).not.toHaveBeenCalled()
  })
})
