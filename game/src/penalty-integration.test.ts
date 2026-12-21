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
    runtime = new GameRuntime(state, {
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

  it('mirrors camera lanes for both cuts', () => {
    state.cameraFacingPlayer = true
    const s = startWithBall()
    expect(s.aim).toBe(1)
    sample(1300, 'right')
    expect(s.aim).toBe(-1)
  })

  it('never shoots on a pull back: the puck waits for a beaten goalie or the clock', () => {
    const s = startWithBall()
    for (let now = 1300; now <= 2000; now += 50) {
      sample(now, 'left', true)
      runtime.update(now, 50)
    }
    expect(s.committed).toBe(-1)
    expect(s.phase).toBe('approach')
    expect(s.shot).toBeNull()
    sample(2050, 'right', true)
    runtime.update(2130, 80)
    expect(s.shot?.goal).toBe(true)
    expect(s.shot?.targetX).toBeGreaterThan(0)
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
    expect(s.shot).toBeNull()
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
    sample(1250, 'right')
    expect(s.phase).toBe('ready')
    sample(1300, 'center')
    for (let t = 0; t < 40; t += 1000 / hz) sample(1350 + t, 'right')
    expect(s.aim).toBe(1)
    sample(1400, 'left')
    expect(s.aim).toBe(-1)
  })

  it('requires a stable center, ignores intermediate centers, and shoots once for the cut that beats the goalie', () => {
    state.startPenalty()
    const s = state.penalty!
    sample(1000, 'center')
    sample(1050, 'left')
    sample(1150, 'right')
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
    expect(s.open).toBe(true)
    expect(s.shot).toBeNull()
    runtime.update(2280, 80)
    expect(s.phase).toBe('flight')
    sample(2300, 'left')
    sample(2350, 'right')
    runtime.update(4650, 2300)
    expect(s.results).toEqual([true])
    sample(4700, 'right')
    sample(4800, 'left')
    expect(s.phase).toBe('ready')
    expect(s.centered).toBe(false)
  })

  it.each(['weak', 'silent'])('freezes on %s tracking and takes no cut or shot until tracking is stable again', loss => {
    const s = startWithBall()
    runtime.update(1250, 500)
    const timeLeft = s.remainingMs
    for (let now = 1500; now <= 2500; now += 100) {
      if (loss === 'weak') sample(now, 'right', false, .4)
      runtime.update(now, 100)
    }
    expect(state.screen).toBe('paused')
    expect(s.remainingMs).toBe(timeLeft)
    press('ArrowRight')
    press(' ')
    expect(s.aim).toBe(-1)
    for (let now = 2600; now <= 5200; now += 100) {
      sample(now, 'right')
      runtime.update(now, 100)
    }
    expect(state.screen).toBe('penalty')
    expect(s.remainingMs).toBe(timeLeft)
    expect(s.aim).toBe(-1)
    expect(s.shot).toBeNull()
    sample(5250, 'right')
    expect(s.aim).toBe(1)
    expect(s.phase).toBe('approach')
    runtime.update(5330, 80)
    expect(s.phase).toBe('flight')
    runtime.update(5730, 400)
    expect(s.results).toEqual([true])
  })

  it('holds a winning cut while the ball is hidden and shoots when it is seen again', () => {
    const s = startWithBall()
    for (let now = 1300; now <= 2000; now += 50) {
      sample(now, 'left')
      runtime.update(now, 50)
    }
    sample(2050, 'right')
    runtime.update(2090, 40)
    const timeLeft = s.remainingMs
    // The cut blurs the ball for a few frames.
    for (let now = 2100; now <= 2400; now += 50) {
      sample(now, 'right', false, .2)
      runtime.update(now, 50)
    }
    expect(s.shot).toBeNull()
    expect(s.remainingMs).toBe(timeLeft)
    sample(2450, 'right')
    runtime.update(2490, 40)
    expect(s.shot?.goal).toBe(true)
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

  it('shows a ball player the two sides and no shoot button, and says the cut takes the shot', () => {
    const root = document.createElement('div')
    const overlay = new PenaltyOverlay(root)
    const el = (name: string) => root.querySelector<HTMLElement>('.ps-' + name)!
    const render = (now: number) => {
      state.syncTime(now)
      overlay.update(state, null)
    }
    state.startPenalty()
    const s = state.penalty!
    render(900)
    expect(el('shoot').hidden).toBe(false)
    expect(el('message').textContent).toBe('Pick a side, cut back, then shoot')

    sample(1000, 'center')
    render(1000)
    expect(root.querySelector('.penalty')!.classList.contains('with-ball')).toBe(true)
    expect(el('shoot').hidden).toBe(true)
    expect(el('message').textContent).toBe('Center the ball to get ready')
    sample(1150, 'center')
    render(1150)
    expect(el('message').textContent).toBe('Move to one side, wait for the goalie to lean, then cut back to shoot')
    expect(root.textContent).not.toMatch(/pull/i)

    sample(1200, 'left')
    sample(1250, 'left')
    for (let now = 1300; now <= 2000; now += 50) {
      sample(now, 'left')
      runtime.update(now, 50)
    }
    render(2000)
    expect(el('message').textContent).toBe('Cut right!')
    sample(2050, 'right')
    runtime.update(2060, 10)
    render(2060)
    expect(el('message').textContent).toBe('Open!')
    runtime.update(2130, 70)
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
