// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import type { Announcer } from './announcer'
import { RUSH_WAVES } from './defender-rush'
import { isAudioMuted, muteAudio, setAudioMuted, unmuteAudio } from './audio'
import { GameState } from './game-state'
import { setReducedEffects } from './graphics-settings'
import { addProfile, findProfile, recordPenaltyResult, updateProfile } from './profiles'
import { encouragementsFor } from './encouragement'
import { StickhandleOverlay } from './stickhandle-overlay'
import { OverlayController } from './ui-overlay'

const el = <T extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<T>(selector)!
// jsdom has no modal dialogs.
HTMLDialogElement.prototype.showModal = function () { this.open = true }
HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new Event('close')) }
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
  setAudioMuted(true)
  unmuteAudio()
  storage.clear()
})

it('calls a missed dodge, deke or double team a steal in Defender Rush', () => {
  const state = new GameState()
  const view = new OverlayController()
  state.startRush()
  const run = state.rush!
  run.update(run.duration)
  const misses = new Set<string>()
  while (run.phase === 'attack') {
    run.update(run.duration)
    view.update(state, announcer)
    expect(el('.rush-call strong').textContent).toBe('Stolen!')
    expect(el('.rush-call span').textContent).toBe(run.deke ? 'Cross both ways between the gold zones' : 'Get out of red before contact')
    expect(el('.rush-call').dataset.tone).toBe('red')
    misses.add(run.kind)
    run.update(run.duration)
  }
  expect([...misses]).toEqual(['dodge', 'stickhandle', 'trap'])
})

it('names the safe zones for dodges and the pair for each stickhandling wave', () => {
  const state = new GameState()
  const view = new OverlayController()
  state.startRush()
  const run = state.rush!
  view.update(state, announcer)
  expect(el('.rush-call strong').textContent).toBe('Get ready')
  expect(el('.options').textContent).toContain('15 waves')
  expect(el('.rush-marks').children).toHaveLength(15)
  expect(el('.rush-call span').textContent).toBe('Dodge into green • Stickhandle between gold zones')
  // Keyboard practice has a button for each direction and nothing else.
  expect(Array.from(document.querySelectorAll('.rush-keys button'), button => button.textContent?.trim())).toEqual(['← Left', 'Right →'])
  run.update(run.duration)
  for (let wave = 1; wave <= RUSH_WAVES; wave++) {
    view.update(state, announcer)
    expect(el('.rush-wave').textContent).toBe(wave + ' / 15')
    if (run.deke) {
      expect(el('.rush-call').dataset.tone).toBe('gold')
      const [a, b] = run.deke.pair
      expect(el('.rush-call span').textContent).toBe('Stickhandle · ' + a + ' ↔ ' + b + ' · 0 / 2')
      if (!run.deke.next) run.move(a)
      const start = run.lane
      const target = run.deke.next!
      view.update(state, announcer)
      expect(el('.rush-call strong').textContent).toBe('Go ' + (target === 'center' ? 'to center' : target))
      run.move(target)
      view.update(state, announcer)
      expect(el('.rush-call strong').textContent).toBe('Back ' + (start === 'center' ? 'to center' : start))
      expect(el('.rush-call span').textContent).toContain('1 / 2')
      run.move(start)
      view.update(state, announcer)
      expect(el('.rush-call').dataset.tone).toBe('green')
      expect(el('.rush-call span').textContent).toContain('Defender cuts ' + (run.threats[0].lane === 'center' ? 'to center' : run.threats[0].lane))
      run.update(run.duration)
      view.update(state, announcer)
      expect(el('.rush-call strong').textContent).toBe('Clean deke!')
      run.update(run.duration)
      continue
    }
    const doubled = wave === 5 || wave > 6
    expect(el('.rush-call strong').textContent, 'wave ' + wave)
      .toMatch(doubled ? /^Dodge to (left|right|center)$/ : /^Dodge to (left|center) or (center|right)$/)
    expect(el('.rush-call span').textContent).toBe(doubled ? 'Two defenders • One open zone' : 'Move into a green zone')
    expect(el('.rush-call').dataset.tone).toBe('cyan')
    expect(el('.rush-call').textContent).not.toMatch(/stickhandl|reversal|gold/i)
    run.update(run.duration)
    run.update(run.duration)
  }
  expect(run.phase).toBe('complete')
  view.update(state, announcer)
  expect(el('.rush-final').textContent).not.toMatch(/stickhandl|reversal/i)
})

it('shows the zone a tracked ball is in, with no count of touches beside it', () => {
  const state = new GameState()
  state.trackerConnected = true
  const view = new OverlayController()
  state.startRush()
  // A ball the phone can see.
  state.syncTime(1500)
  Object.assign(state, { lastInputTime: 1480, confidence: .9 })
  const run = state.rush!
  run.track('left', 1)
  for (let i = 0; i < 3; i++) run.update(run.duration)
  expect(run.wave).toBe(2)
  view.update(state, announcer)
  expect(el('.rush-zone').closest('[hidden]')).toBeNull()
  expect(el('.rush-zone').textContent).toBe('Your zone · left')
  expect(el('.rush-call strong').textContent).not.toBe('Touch count missing')
  expect(el('.rush-keys').hidden).toBe(true)
})

it('launches Defender Rush, shows a live objective, and supports replay and menu', () => {
  const state = new GameState()
  const view = new OverlayController({ onRush: () => state.startRush(), onMenu: () => state.reset() })
  const paint = () => view.update(state, announcer)
  paint()
  el('.skaters button').click()
  el('.start-rush').click()
  paint()
  expect(state.screen).toBe('rush')
  expect(el('.rush').hidden).toBe(false)
  expect(encouragementsFor({ name: 'Cora' }, 'rush')).toContain(el('.rush-intro p').textContent)
  const run = state.rush!
  run.update(3000)
  paint()
  expect(el('.rush-call').textContent).toContain('Dodge')
  el('.rush-right').click()
  paint()
  expect(el('.rush-call strong').textContent).toBe('Hold right')
  expect(el('.rush-call span').textContent).toBe('You’re clear • Stay out of red')
  expect(el('.rush-call').dataset.tone).toBe('green')
  run.update(run.duration)
  paint()
  expect(el('.rush-call strong').textContent).toBe('Clean dodge!')
  expect(el('.rush-score').textContent).toBe('1')
  run.update(90000)
  paint()
  expect(el('.rush-final').hidden).toBe(false)
  expect(el('.rush-total').textContent).toBe('1 / 15 waves')
  expect(el('.rush-best').textContent).toBe('Cora #15 · Best 1')
  el('.rush-replay').click()
  paint()
  expect(state.rush?.phase).toBe('countdown')
  el('.rush-exit').click()
  paint()
  expect(el('.rush').hidden).toBe(true)
  expect(state.rush).toBeNull()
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
  expect(el('.drop-name').textContent).toContain('CORA #15')
})

it('shows every saved skater on the menu itself, three to a row', () => {
  const state = new GameState()
  const view = new OverlayController()
  view.update(state, announcer)
  const cards = () => Array.from(document.querySelectorAll<HTMLButtonElement>('.skaters > button'))
  const names = () => cards().map(card => card.querySelector('.skater-name b')?.textContent)
  const rows = () => el('.title-screen').style.getPropertyValue('--skater-rows')
  expect(names()).toEqual(['Cora', 'Colby', 'Caleb'])
  expect(cards()[2].querySelector<HTMLImageElement>('.portrait img')?.src).toContain('/avatars/caleb.jpg')
  expect(cards()[2].querySelector('.skater-name small')?.textContent).toBe('#26')
  expect(rows()).toBe('1')

  // The plus button opens the list where players are added and removed.
  const add = el('.roster-title .add-skater')
  expect(add.getAttribute('aria-label')).toBe('Add or remove players')
  for (const name of ['Wayne', 'Hayley']) {
    add.click()
    expect(el<HTMLDialogElement>('.roster').open).toBe(true)
    el<HTMLInputElement>('.roster input').value = name
    el('.roster form').dispatchEvent(new Event('submit', { cancelable: true }))
  }
  expect(names()).toEqual(['Cora', 'Colby', 'Caleb', 'Wayne', 'Hayley'])
  expect(rows()).toBe('2')
  add.click()
  expect(document.querySelectorAll('.all-players .skater')).toHaveLength(5)
  el('.roster .close').click()

  // Choosing someone else leaves every card where it was.
  cards()[3].click()
  expect(state.playerName).toBe('Wayne')
  expect(names()).toEqual(['Cora', 'Colby', 'Caleb', 'Wayne', 'Hayley'])
  expect(cards().map(card => card.getAttribute('aria-pressed'))).toEqual(['false', 'false', 'false', 'true', 'false'])
})

it('puts a button to the chosen skater’s page beside the skaters, and none for a guest', () => {
  const view = new OverlayController()
  view.update(new GameState(), announcer)
  const link = el<HTMLButtonElement>('.page-link')
  expect(link.hidden).toBe(true)
  expect(link.closest('.roster-title')).toBeNull()
  expect(el('.skaters').nextElementSibling).toBe(link)

  el('.skaters button:nth-child(3)').click()
  expect(link.hidden).toBe(false)
  expect(link.textContent).toBe('Caleb’s page')
  link.click()
  expect(el<HTMLDialogElement>('.player-page').open).toBe(true)
  expect(el('.pp-name').textContent).toBe('Caleb')
  el('.pp-close').click()

  el('.skaters button:nth-child(3)').click()
  expect(link.hidden).toBe(true)
})

it('offers the tracking check as the only action below the game modes', () => {
  const check = vi.fn()
  const view = new OverlayController({ onTrackingCheck: check })
  view.update(new GameState(), announcer)
  const actions = Array.from(document.querySelectorAll('.menu-actions button'))
  expect(actions.map(button => button.textContent?.trim())).toEqual(['Check tracking'])
  el('.check-tracking').click()
  expect(check).toHaveBeenCalledOnce()
})

it('labels a new skater’s first lesson as the tutorial and lets them leave it', () => {
  const state = new GameState()
  const onMenu = vi.fn()
  const view = new OverlayController({ onMenu })
  state.enterTutorial(1000, 0.6)
  state.tutorialText = '🏒 Move left and right to switch lanes!'
  view.update(state, announcer)
  expect(el('.lesson').hidden).toBe(false)
  expect(el('.lesson .eyebrow').textContent).toBe('Tutorial')
  expect(el('.lesson strong').textContent).toBe('Move left and right to switch lanes!')
  expect(el('.scoreboard').hidden).toBe(true)
  el('.leave-lesson').click()
  expect(onMenu).toHaveBeenCalledOnce()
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

it('takes a removed player’s score off the board', () => {
  addProfile('Maya')
  updateProfile('Maya', 5000)
  updateProfile('Colby', 300)
  const state = new GameState()
  state.highScore = 5000
  const view = new OverlayController()
  view.update(state, announcer)
  el('[aria-label="Add or remove players"]').click()
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  el('[aria-label="Remove Maya"]').click()
  expect(findProfile('Maya')).toBeUndefined()
  expect(state.highScore).toBe(300)
})

it('resets one family skater’s stats from the settings, only after asking', () => {
  updateProfile('Cora', 900)
  recordPenaltyResult('Cora', 4)
  updateProfile('Colby', 300)
  const state = new GameState()
  state.highScore = 900
  const view = new OverlayController()
  view.update(state, announcer)
  el('.skaters button').click()
  expect(el('.current-player').textContent).toBe('Best 900 · Goals 4/5')

  const buttons = document.querySelectorAll<HTMLButtonElement>('.reset-stats button')
  expect(Array.from(buttons, button => button.textContent)).toEqual(['Reset Cora’s stats', 'Reset Colby’s stats', 'Reset Caleb’s stats'])
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
  buttons[0].click()
  expect(confirm).toHaveBeenCalledWith(expect.stringContaining('Cora'))
  expect(findProfile('Cora')?.highScore).toBe(900)
  expect(el('.reset-status').textContent).toBe('')

  confirm.mockReturnValue(true)
  buttons[0].click()
  expect(findProfile('Cora')).toMatchObject({ highScore: 0, gamesPlayed: 0 })
  expect(findProfile('Cora')?.penaltyBest).toBeUndefined()
  expect(findProfile('Colby')?.highScore).toBe(300)
  expect(el('.reset-status').textContent).toBe('Cora’s stats are reset.')
  // The menu shows the change at once: the selected skater's line and the best score on the board.
  expect(el('.current-player').textContent).toBe('Best 0')
  expect(state.playerName).toBe('Cora')
  view.update(state, announcer)
  expect(el('.best strong').textContent).toBe('300')
  confirm.mockRestore()
})

it('greets the skater by name with a line of their own while a run counts down, and has none for a guest', () => {
  const state = new GameState()
  const view = new OverlayController({ onReplay: () => state.startCountdown(500) })
  view.update(state, announcer)
  el('.start-run').click()
  view.update(state, announcer)
  expect(el('.drop-name').textContent).toBe('Get ready')
  expect(el('.drop-cheer').hidden).toBe(true)

  state.reset()
  view.update(state, announcer)
  el('.skaters button').click()
  el('.start-run').click()
  view.update(state, announcer)
  expect(el('.drop-name').textContent).toBe('Get ready, CORA #15')
  const line = el('.drop-cheer').textContent!
  expect(el('.drop-cheer').hidden).toBe(false)
  expect(encouragementsFor({ name: 'Cora' }, 'run')).toContain(line)
  // One line for the whole countdown, and another one next time.
  view.update(state, announcer)
  expect(el('.drop-cheer').textContent).toBe(line)
  state.startCountdown(9000)
  view.update(state, announcer)
  expect(encouragementsFor({ name: 'Cora' }, 'run')).toContain(el('.drop-cheer').textContent)
  expect(el('.drop-cheer').textContent).not.toBe(line)
})

it('cheers the skater on before the first penalty shot only', () => {
  const state = new GameState()
  const view = new OverlayController({ onPenalty: () => state.startPenalty() })
  view.update(state, announcer)
  el('.start-penalty').click()
  view.update(state, announcer)
  expect(el('.ps-cheer').hidden).toBe(true) // guest

  state.reset()
  view.update(state, announcer)
  el('.skaters button:nth-child(2)').click()
  el('.start-penalty').click()
  view.update(state, announcer)
  expect(el('.ps-cheer').hidden).toBe(false)
  expect(el('.ps-cheer strong').textContent).toBe('Get ready, Colby #27')
  expect(encouragementsFor({ name: 'Colby' }, 'penalty')).toContain(el('.ps-cheer .cheer-line').textContent)

  state.penalty!.cut(1)
  view.update(state, announcer)
  expect(state.penalty!.phase).toBe('approach')
  expect(el('.ps-cheer').hidden).toBe(true)
})

it('cheers on any saved player by name during the Stickhandle countdown, then gets out of the way', () => {
  addProfile('Maya')
  const maya = findProfile('Maya')!
  const state = new GameState()
  const overlay = new StickhandleOverlay(document.body)
  state.startStickhandle()
  overlay.update(state, maya)
  expect(el('.sh-cheer').hidden).toBe(false)
  expect(el('.sh-cheer strong').textContent).toBe('Get ready, Maya')
  const line = el('.sh-cheer .cheer-line').textContent!
  expect(line).toContain('Maya')
  expect(encouragementsFor(maya, 'stickhandle')).toContain(line)

  state.stickhandle!.update(3000)
  overlay.update(state, maya)
  expect(state.stickhandle!.phase).toBe('counting')
  expect(el('.sh-cheer').hidden).toBe(true)

  state.startStickhandle()
  overlay.update(state, null)
  expect(el('.sh-cheer').hidden).toBe(true)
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

it('starts muted, and one button turns game sounds and music on together and saves the choice', () => {
  const s = new GameState()
  const view = new OverlayController()
  view.update(s, announcer)
  const sound = el('.audio')
  expect(isAudioMuted()).toBe(true)
  expect(sound.getAttribute('aria-label')).toBe('Turn sound on')
  expect(sound.title).toBe('Turn sound on')
  expect(document.querySelector('.music')).toBeNull()

  sound.click()
  expect(isAudioMuted()).toBe(false)
  expect(storage.get('puck-runner-sound')).toBe('true')
  expect(sound.getAttribute('aria-label')).toBe('Turn sound off')
  // The hush at the end of a run is not the player's choice.
  muteAudio()
  unmuteAudio()
  expect(isAudioMuted()).toBe(false)

  sound.click()
  expect(isAudioMuted()).toBe(true)
  expect(storage.get('puck-runner-sound')).toBe('false')
  expect(sound.getAttribute('aria-label')).toBe('Turn sound on')
})

it('keeps the sound button within reach on every screen', () => {
  const state = new GameState()
  const view = new OverlayController({
    onReplay: () => state.startCountdown(500), onPenalty: () => state.startPenalty(), onMenu: () => state.reset(),
  })
  const inGame = () => el('.sound-corner')
  const reachable = (button: HTMLElement) => !button.closest('[hidden]')
  view.update(state, announcer)
  expect(reachable(el('.title-screen .audio'))).toBe(true)
  expect(inGame().hidden).toBe(true) // the menu has its own

  el('.start-run').click()
  view.update(state, announcer)
  expect(state.screen).toBe('countdown')
  expect(reachable(inGame())).toBe(true)
  inGame().click()
  expect(isAudioMuted()).toBe(false)
  expect(inGame().title).toBe('Turn sound off')

  for (const screen of ['playing', 'paused', 'tutorial', 'game_over', 'calibrating'] as const) {
    state.screen = screen
    view.update(state, announcer)
    expect(reachable(inGame()), screen).toBe(true)
  }
  state.startPenalty()
  view.update(state, announcer)
  expect(reachable(inGame())).toBe(true)
  state.startStickhandle()
  view.update(state, announcer)
  expect(reachable(inGame())).toBe(true)

  state.reset()
  view.update(state, announcer)
  expect(inGame().hidden).toBe(true)
  expect(el('.title-screen .audio').title).toBe('Turn sound off') // what was chosen mid-game shows here too
  // A skater's page covers the menu, so it carries its own.
  el('.skaters button').click()
  el('.page-link').click()
  const onPage = el('.player-page .audio')
  expect(onPage.title).toBe('Turn sound off')
  onPage.click()
  expect(isAudioMuted()).toBe(true)
  expect(el('.title-screen .audio').title).toBe('Turn sound on')
})

it('shows the sound button as on when the sound was left on last time', () => {
  setAudioMuted(false)
  const view = new OverlayController()
  view.update(new GameState(), announcer)
  expect(el('.audio').getAttribute('aria-label')).toBe('Turn sound off')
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

it('has no deke or pull back in the keyboard hints, the how-to-play notes or the run HUD', () => {
  const state = new GameState()
  const view = new OverlayController()
  view.update(state, announcer)
  expect(el('.menu-foot').textContent).not.toMatch(/deke/i)
  expect(el('.options').textContent).not.toMatch(/deke|pull/i)
  state.beginPlaying(0)
  state.syncTime(95_000)
  state.elapsed = 95_000
  view.update(state, announcer)
  expect(document.querySelector('.deke')).toBeNull()
  expect(el('.hud').textContent).not.toMatch(/deke/i)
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
  // A mouse press must not leave the button holding the keyboard: Space and Enter are for the game.
  el('.signal button').focus()
  el('.signal button').dispatchEvent(new MouseEvent('click', { detail: 1, bubbles: true }))
  expect(document.activeElement).not.toBe(el('.signal button'))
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
