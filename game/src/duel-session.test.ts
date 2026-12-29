// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { GameSessionController } from './game-session-controller'
import { InputManager } from './input'
import { loadProfiles } from './profiles'
import type { Lane } from '@shared/protocol'

vi.mock('./renderer', () => ({ Renderer: class { render() {} } }))
vi.mock('./audio', () => ({
  initAudio: vi.fn(), playSound: vi.fn(), unmuteAudio: vi.fn(), isAudioMuted: () => true,
  setAudioMuted: vi.fn(), onSoundChange: () => () => {},
}))

const get = (selector: string) => document.querySelector<HTMLElement>(selector)!
function expectShooter(name: 'Colby' | 'Cora') {
  const turn = get('.duel-turn')
  const goalie = name === 'Colby' ? 'Cora' : 'Colby'
  expect(turn.hidden).toBe(false)
  expect(turn.querySelector('.duel-banner strong')?.textContent).toBe(name + ' shoots')
  expect(turn.querySelectorAll('img')).toHaveLength(1)
  expect(turn.querySelector('img')?.getAttribute('src')).toBe(name === 'Colby' ? '/players/colby.webp' : '/players/cora.png')
  expect(turn.textContent).not.toContain(goalie)
  expect(get('.duel-wing.shooting b').textContent).toBe(name)
  expect(get('.duel-wing:not(.shooting) b').textContent).toBe(goalie)
  expect(get('.duel-wing:not(.shooting) small').textContent).toBe('Goalie')
}

let session: GameSessionController
const draw = () => session['overlay'].update(session.state, session['announcer'])
const press = (key: string) => window.dispatchEvent(new KeyboardEvent('keydown', { key }))
function play(goal: boolean) {
  const series = session.state.penalty!
  press('ArrowLeft')
  series.update(750)
  if (goal) {
    press('ArrowRight')
    series.update(160)
  }
  press(' ')
  series.update(2300)
  draw()
}
beforeEach(() => {
  const storage = new Map<string, string>()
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

it('starts from the menu for any selected skater and swaps the named shooter, goalie and shot marks', () => {
  get('.skaters button:last-child').click()
  const before = loadProfiles()
  expect(Array.from(document.querySelectorAll<HTMLImageElement>('.cover-duel img'), img => img.getAttribute('src')))
    .toEqual(['/players/colby.webp', '/players/cora.png'])
  get('.start-duel').click()
  draw()
  expect(session.state.screen).toBe('penalty')
  expect(get('.duel-board').hidden).toBe(false)
  expectShooter('Colby')
  expect(get('.duel-turn').textContent).not.toContain('Caleb')
  const s = session.state.penalty!
  get('.ps-left').click()
  s.update(750)
  draw()
  expect(get('.duel-turn').hidden).toBe(true)
  expect(get('.ps-message').textContent).toBe('Cut right!')
  get('.ps-right').click()
  s.update(160)
  get('.ps-shoot').click()
  s.update(400)
  draw()
  expect(get('.ps-verdict strong').textContent).toBe('Colby scores!')
  expect(get('.ps-verdict span').textContent).toBe('Cora shoots next')
  expect(get('.duel-colby .in')).toBeTruthy()
  expect(get('.duel-cora .in')).toBeNull()
  s.update(1900)
  draw()
  expectShooter('Cora')
  expect(get('.duel-cora .current')).toBeTruthy()
  for (let i = 1; i < 10; i++) play(i % 2 === 1)
  expect(get('.ps-final h2').textContent).toBe('Cora wins!')
  expect(get('.ps-final .star-card.gold b').textContent).toBe('Cora')
  expect(get('.ps-final .duel-results').textContent).toMatch(/Colby\s*1.*Cora\s*5/s)
  expect(get('.ps-replay').textContent).toContain('Rematch')
  expect(loadProfiles()).toEqual(before)
  get('.ps-replay').click()
  draw()
  expect(session.state.penalty?.duel?.shooter.name).toBe('Colby')
  expectShooter('Colby')
  expect(get('.duel-board .duel-colby .in')).toBeNull()
  expect(get('.ps-final').hidden).toBe(true)
  get('.ps-exit').click()
  draw()
  expect(session.state.screen).toBe('title')
  expect(session.state.playerName).toBe('Caleb')
  get('.start-penalty').click()
  draw()
  expect(get('.duel-board').hidden).toBe(true)
  expect(get('.duel-turn').hidden).toBe(true)
  expect(get('.ps-name').textContent).toContain('Caleb')
  for (let i = 0; i < 5; i++) play(true)
  expect(get('.ps-final h2').textContent).toBe('Perfect!')
  expect(get('.ps-replay').textContent).toContain('Play again')
  expect(get('.ps-final .duel-results').hidden).toBe(true)
  expect(loadProfiles()[2].penaltyBest).toBe(5)
})

it('starts with V, displays paired overtime and supports keyboard and tracker rematches', () => {
  press('V')
  draw()
  for (let i = 0; i < 9; i++) play(false)
  expect(get('.duel-turn .cheer-line').textContent).toContain('score to win')
  play(false)
  expect(get('.duel-round').textContent).toContain('OT 1')
  expectShooter('Colby')
  expect(get('.duel-turn .cheer-line').textContent).toContain('one shot each')
  expect(get('.duel-wing.duel-colby .duel-marks').children).toHaveLength(6)
  expect(document.querySelectorAll('.duel-wing.duel-colby .out')).toHaveLength(5)
  expect(get('.duel-wing.duel-colby .current.overtime')).toBeTruthy()
  expect(get('.ps-final').hidden).toBe(true)
  play(true)
  expectShooter('Cora')
  expect(get('.duel-turn .cheer-line').textContent).toContain('score to tie')
  expect(get('.ps-final').hidden).toBe(true)
  press('ArrowRight')
  press(' ')
  session.state.penalty!.update(400)
  draw()
  expect(get('.ps-verdict strong').textContent).toBe('Saved!')
  expect(get('.duel-turn').hidden).toBe(true)
  expect(get('.ps-verdict span').textContent).toBe('Colby wins 1–0')
  session.state.penalty!.update(1900)
  draw()
  expect(get('.ps-final h2').textContent).toBe('Colby wins!')
  expect(get('.ps-summary').textContent).toMatch(/sudden death/i)
  expect(get('.duel-results .duel-colby .duel-marks').children).toHaveLength(6)
  expect(get('.duel-results .duel-colby .in.overtime')).toBeTruthy()
  press('Enter')
  draw()
  expect(session.state.penalty?.duel?.round).toBe(1)
  expect(get('.duel-wing.duel-colby .duel-marks').children).toHaveLength(5)
  for (let i = 0; i < 10; i++) play(i === 0)
  let now = 1000
  function hold(lane: Lane, count: number) {
    while (count-- > 0) {
      now += 80
      session['input']['handleTrackingInput']({
        type: 'input', ts: now, raw: { x: lane === 'center' ? .5 : .8, y: .5 }, lane, playerView: true, deke: false,
        confidence: .95, stickhandling: { active: false, cooldown: false, frequency: 0, amplitude: 0 },
      }, now)
    }
  }
  hold('right', 12)
  expect(session.state.penalty?.phase).toBe('complete')
  hold('center', 4)
  hold('right', 12)
  expect(session.state.penalty?.duel?.shooter.name).toBe('Colby')
  expect(session.state.penalty?.phase).toBe('ready')
  press('Escape')
  draw()
  expect(session.state.penalty).toBeNull()
  press('p')
  draw()
  expect(session.state.penalty?.duel).toBeNull()
})

it('labels a shortened shot history and still shows the full score in a long sudden death', () => {
  press('v')
  draw()
  for (let i = 0; i < 21; i++) play(true)
  play(false)
  expect(get('.ps-final h2').textContent).toBe('Colby wins!')
  expect(get('.duel-results .duel-colby strong').textContent).toBe('11')
  expect(get('.duel-results .duel-cora strong').textContent).toBe('10')
  expect(get('.ps-summary').textContent).toContain('last 10')
  expect(get('.duel-results .duel-cora .duel-marks').children).toHaveLength(10)
  expect(get('.duel-results .duel-cora .duel-marks').getAttribute('aria-label')).toContain('From round 2')
})
