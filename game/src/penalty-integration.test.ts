// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Lane } from '@shared/protocol'
import { GameRuntime } from './game-runtime'
import { GameState } from './game-state'
import { InputManager } from './input'
import { PenaltyOverlay } from './penalty-overlay'
import { NET } from './penalty-series'

describe('penalty shot controls', () => {
  let state: GameState
  let input: InputManager
  let runtime: GameRuntime
  const scoring = { update: vi.fn() }
  const tutorial = { update: vi.fn() }

  beforeEach(() => {
    vi.clearAllMocks()
    state = new GameState()
    input = new InputManager(state)
    input.setupKeyboard()
    runtime = new GameRuntime(state, { clientHeight: 720 }, {
      input, scoring, tutorial, announcer: { announce: vi.fn(), update: vi.fn() },
    })
  })

  afterEach(() => { input.destroy() })

  function press(key: string, repeat = false) {
    window.dispatchEvent(new KeyboardEvent('keydown', { key, repeat, cancelable: true }))
  }

  function sample(now: number, lane: Lane, deke = false, confidence = .9) {
    input['handleTrackingInput']({
      type: 'input', ts: now, raw: { x: lane === 'center' ? .5 : lane === 'left' ? .2 : .8, y: deke ? .15 : .5 },
      lane, deke, confidence, stickhandling: { active: false, cooldown: false, frequency: 0, amplitude: 0 },
    }, now)
  }

  function startWithBall() {
    state.startPenalty()
    sample(1000, 'center')
    sample(1150, 'center')
    sample(1200, 'left')
    sample(1250, 'left')
    const s = state.penalty!
    expect(s.controls).toBe('ball')
    return s
  }

  it('mirrors camera lanes for both cuts and keeps pull-back as the shot trigger', () => {
    state.cameraFacingPlayer = true
    const s = startWithBall()
    expect(s.aim).toBe(1)
    sample(1300, 'right')
    expect(s.aim).toBe(-1)
    sample(1350, 'right', true)
    expect(s.shot?.targetX).toBeLessThan(0)
  })

  it('follows a tracked stick reversal in 80ms while the goalie still has to commit', () => {
    const s = startWithBall()
    s.update(50)
    expect(s.puckX).toBeCloseTo(-NET.carryX)
    sample(1300, 'right')
    s.update(40)
    expect(s.puckX).toBeCloseTo(0)
    s.update(40)
    expect(s.puckX).toBeCloseTo(NET.carryX)
    expect(s.committed).toBe(0)
  })

  it('takes left and right as direct cuts, ignores repeats, and exits cleanly', () => {
    press('p')
    expect(state.screen).toBe('penalty')
    const s = state.penalty!
    press('ArrowLeft')
    runtime.update(800, 700)
    press('ArrowRight')
    runtime.update(995, 195)
    expect(s.open).toBe(true)
    press(' ', true)
    expect(s.shot).toBeNull()
    press(' ')
    runtime.update(1395, 400)
    expect(s.goals).toBe(1)
    expect(scoring.update).not.toHaveBeenCalled()
    expect(tutorial.update).not.toHaveBeenCalled()
    expect(state.score).toBe(0)
    press('Escape')
    expect(state.screen).toBe('title')
    expect(state.penalty).toBeNull()
    press('Enter')
    expect(state.screen).toBe('countdown')
  })

  it('will not let a connected tracker interfere with a manual attempt', () => {
    press('P')
    press('d')
    sample(1000, 'center')
    sample(1150, 'center')
    sample(1200, 'left', true)
    const s = state.penalty!
    expect(s.aim).toBe(1)
    expect(s.shot).toBeNull()
    runtime.update(3000, 700)
    expect(state.screen).toBe('penalty')
    press('a')
    press('ArrowDown')
    runtime.update(3400, 400)
    expect(s.goals).toBe(1)
  })

  it.each([30, 60, 120])('ignores isolated jumps at %i Hz and acts on a real first move in under 40ms', hz => {
    state.startPenalty()
    const s = state.penalty!
    sample(1000, 'center')
    sample(1150, 'center')
    sample(1200, 'left')
    sample(1200 + 1000 / hz, 'center')
    expect(s.phase).toBe('ready')
    sample(1250, 'right', true)
    expect(s.phase).toBe('ready')
    sample(1300, 'center')
    sample(1450, 'center')
    for (let t = 0; t < 40; t += 1000 / hz) sample(1500 + t, 'right')
    expect(s.aim).toBe(1)
    sample(1550, 'left')
    expect(s.aim).toBe(-1)
  })

  it('requires a stable center, ignores intermediate centers, and consumes a pull only once', () => {
    state.startPenalty()
    const s = state.penalty!
    sample(1000, 'center')
    sample(1050, 'left')
    sample(1150, 'right', true)
    expect(s.phase).toBe('ready')
    sample(1200, 'center')
    sample(1350, 'center')
    sample(1400, 'left')
    for (let now = 1500; now <= 2100; now += 100) {
      sample(now, 'left')
      runtime.update(now, 100)
    }
    sample(2150, 'center')
    expect(s.aim).toBe(-1)
    sample(2200, 'right')
    runtime.update(2300, 200)
    expect(s.open).toBe(true)
    sample(2300, 'right', true)
    sample(2350, 'right', true)
    expect(s.phase).toBe('flight')
    runtime.update(4650, 2300)
    expect(s.results).toEqual([true])
    sample(4700, 'right', true)
    sample(4800, 'left')
    expect(s.phase).toBe('ready')
    expect(s.centered).toBe(false)
  })

  it.each(['weak', 'silent'])('freezes on %s tracking and requires stable recovery and a new pull', loss => {
    const s = startWithBall()
    runtime.update(1250, 500)
    const timeLeft = s.remainingMs
    for (let now = 1500; now <= 2500; now += 100) {
      if (loss === 'weak') sample(now, 'right', true, .4)
      runtime.update(now, 100)
    }
    expect(state.screen).toBe('paused')
    expect(s.remainingMs).toBe(timeLeft)
    press('ArrowRight')
    press(' ')
    expect(s.aim).toBe(-1)
    for (let now = 2600; now <= 5200; now += 100) {
      sample(now, 'right', true)
      runtime.update(now, 100)
    }
    expect(state.screen).toBe('penalty')
    expect(s.remainingMs).toBe(timeLeft)
    sample(5250, 'right', true)
    expect(s.phase).toBe('approach')
    sample(5300, 'right')
    sample(5350, 'right', true)
    expect(s.phase).toBe('flight')
    runtime.update(7500, 400)
    expect(s.results).toEqual([true])
  })

  it('disarms a stale pull even if the first new packet precedes the next frame', () => {
    const s = startWithBall()
    sample(1750, 'left', true)
    expect(s.phase).toBe('approach')
    sample(1800, 'left')
    sample(1850, 'left', true)
    expect(s.phase).toBe('flight')
  })

  it.each(['left', 'right'] as const)('uses a fresh hold %s on the final screen', side => {
    state.startPenalty()
    const s = state.penalty!
    for (let i = 0; i < 5; i++) {
      s.cut(1)
      s.shoot()
      s.update(2300)
    }
    expect(s.phase).toBe('complete')
    for (let now = 1000; now <= 2000; now += 100) sample(now, side)
    expect(state.penalty).toBe(s)
    sample(2100, 'center')
    sample(2250, 'center')
    sample(2350, side)
    sample(2700, side)
    expect(state.gameOverAction).toBeNull()
    sample(2800, 'center')
    sample(2950, 'center')
    for (let now = 3000; now <= 3800; now += 100) sample(now, side)
    expect(state.screen).toBe(side === 'right' ? 'penalty' : 'title')
    expect(state.penalty).not.toBe(s)
    if (side === 'right') expect(state.penalty?.phase).toBe('ready')
  })

  it('responds on touch-down and ignores a late click from a finger still on the first side', () => {
    const root = document.createElement('div')
    const overlay = new PenaltyOverlay(root)
    const pressButton = (name: string, type: 'pointerdown' | 'click') => {
      const target = root.querySelector('.ps-' + name)!
      target.dispatchEvent(new PointerEvent(type, { pointerType: 'touch', button: 0, detail: 1, cancelable: true }))
    }
    state.startPenalty()
    const s = state.penalty!
    overlay.update(state, null)
    pressButton('left', 'pointerdown')
    expect(s.aim).toBe(-1)
    s.update(700)
    overlay.update(state, null)
    pressButton('right', 'pointerdown')
    pressButton('left', 'click')
    expect(s.aim).toBe(1)
    pressButton('shoot', 'pointerdown')
    expect(s.shot?.goal).toBe(true)
  })

  it('keeps on-screen buttons, scoring cues and results in sync with play', () => {
    const root = document.createElement('div')
    const replay = vi.fn(), menu = vi.fn()
    const overlay = new PenaltyOverlay(root, replay, menu)
    const el = (name: string) => root.querySelector<HTMLButtonElement>('.ps-' + name)!
    state.startPenalty()
    const s = state.penalty!
    const render = () => overlay.update(state, null)
    render()
    expect(el('shoot').disabled).toBe(true)
    expect(el('round').textContent).toBe('Shot 1 / 5')
    for (let i = 0; i < 5; i++) {
      el('left').click()
      s.update(700)
      render()
      expect(el('message').textContent).toBe('Cut right!')
      if (i < 3) el('right').click()
      s.update(200)
      render()
      expect(root.querySelector('.penalty')?.classList.contains('is-open')).toBe(i < 3)
      el('shoot').click()
      s.update(400)
      render()
      expect(el('verdict strong').textContent).toBe(i < 3 ? 'Goal!' : 'Saved')
      s.update(1900)
      render()
    }
    expect(el('final').hidden).toBe(false)
    expect(el('final h2').textContent).toBe('You win!')
    expect(root.querySelectorAll('.ps-final .in')).toHaveLength(3)
    expect(root.querySelectorAll('.ps-final .out')).toHaveLength(2)
    el('replay').click()
    el('menu').click()
    expect(replay).toHaveBeenCalledOnce()
    expect(menu).toHaveBeenCalledOnce()
    press('Enter')
    render()
    expect(state.penalty?.results).toEqual([])
    expect(el('final').hidden).toBe(true)
    expect(el('round').textContent).toBe('Shot 1 / 5')
  })
})
