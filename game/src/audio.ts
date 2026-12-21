/**
 * Synthesized sound effects using Web Audio API.
 * All sounds are generated programmatically — no audio files needed.
 */

export type SoundName =
  | 'shot'
  | 'goal'
  | 'coin'
  | 'hit'
  | 'deke'
  | 'combo'
  | 'silky_mitts'
  | 'game_over'
  | 'countdown'
  | 'go'
  | 'life_lost'

let ctx: AudioContext | null = null

/** Maximum concurrent sound nodes to prevent audio overload. */
const MAX_CONCURRENT = 8
let activeSounds = 0

/** Create or resume the AudioContext. Call on first user interaction. */
export function initAudio(): void {
  if (!ctx) {
    ctx = new AudioContext()
  }
  if (ctx.state === 'suspended') {
    ctx.resume()
  }
}

const SAVED_CHOICE = 'puck-runner-sound'
let muted = false
let userMuted: boolean | undefined

/**
 * The game is silent, effects and music alike, until someone turns the sound
 * on. It then stays on, the next time the game is opened too, until it is turned off.
 */
export function isAudioMuted(): boolean {
  if (userMuted === undefined) {
    try { userMuted = localStorage.getItem(SAVED_CHOICE) !== 'true' } catch { userMuted = true }
  }
  return userMuted
}

/** The player's choice survives the temporary mute at the end of a run. */
export function setAudioMuted(value: boolean): void {
  const changed = value !== isAudioMuted()
  userMuted = value
  try { localStorage.setItem(SAVED_CHOICE, String(!value)) } catch { /* The choice still holds for this visit. */ }
  if (changed) for (const listener of [...listeners]) listener()
}

const listeners = new Set<() => void>()

/**
 * Calls `listener` each time the sound is turned on or off, within the press
 * that did it. Returns a function that stops the calls.
 */
export function onSoundChange(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** Mute all sound effects. */
export function muteAudio(): void {
  muted = true
}

/** Unmute sound effects. */
export function unmuteAudio(): void {
  muted = false
}

/**
 * Play a named sound effect.
 * Silently no-ops if AudioContext is not yet initialised or if
 * the concurrent sound limit has been reached.
 */
export function playSound(name: SoundName): void {
  if (muted || isAudioMuted()) return
  if (!ctx || activeSounds >= MAX_CONCURRENT) return

  activeSounds++
  const done = () => {
    activeSounds = Math.max(0, activeSounds - 1)
  }

  switch (name) {
    case 'shot':
      playShot(ctx, done)
      break
    case 'goal':
      playGoalHorn(ctx, done)
      break
    case 'coin':
      playCoin(ctx, done)
      break
    case 'hit':
      playHit(ctx, done)
      break
    case 'deke':
      playDeke(ctx, done)
      break
    case 'combo':
      playCombo(ctx, done)
      break
    case 'silky_mitts':
      playSilkyMitts(ctx, done)
      break
    case 'game_over':
      playGameOver(ctx, done)
      break
    case 'countdown':
      playCountdown(ctx, done)
      break
    case 'go':
      playGo(ctx, done)
      break
    case 'life_lost':
      playLifeLost(ctx, done)
      break
  }
}

// ---------------------------------------------------------------------------
// Individual sound generators
// ---------------------------------------------------------------------------

/** A short wooden crack and a lower thump on release. */
function playShot(ac: AudioContext, done: () => void): void {
  const now = ac.currentTime
  const oscillator = ac.createOscillator()
  const gain = ac.createGain()
  oscillator.type = 'triangle'
  oscillator.frequency.setValueAtTime(1350, now)
  oscillator.frequency.exponentialRampToValueAtTime(98, now + .045)
  gain.gain.setValueAtTime(.48, now)
  gain.gain.exponentialRampToValueAtTime(.001, now + .13)
  oscillator.connect(gain).connect(ac.destination)
  oscillator.start(now)
  oscillator.stop(now + .13)
  oscillator.onended = done
}

/** Layer three slightly detuned horns behind a low-pass filter. */
function playGoalHorn(ac: AudioContext, done: () => void): void {
  const now = ac.currentTime
  const filter = ac.createBiquadFilter()
  filter.type = 'lowpass'
  filter.frequency.value = 1040
  const gain = ac.createGain()
  gain.gain.setValueAtTime(.001, now)
  gain.gain.linearRampToValueAtTime(.102, now + .055)
  gain.gain.setValueAtTime(.088, now + .53)
  gain.gain.exponentialRampToValueAtTime(.001, now + 1.04)
  filter.connect(gain).connect(ac.destination)
  for (const frequency of [146, 184.5, 220]) {
    const horn = ac.createOscillator()
    horn.type = 'sawtooth'
    horn.frequency.setValueAtTime(frequency * .92, now)
    horn.frequency.linearRampToValueAtTime(frequency, now + .06)
    horn.connect(filter)
    horn.start(now)
    horn.stop(now + 1.05)
    if (frequency === 220) horn.onended = done
  }
}

/** Short high-pitched blip — 800 Hz sine, 0.1 s */
function playCoin(ac: AudioContext, done: () => void): void {
  const now = ac.currentTime
  const dur = 0.1

  const osc = ac.createOscillator()
  const gain = ac.createGain()

  osc.type = 'sine'
  osc.frequency.value = 800

  gain.gain.setValueAtTime(0.3, now)
  gain.gain.exponentialRampToValueAtTime(0.001, now + dur)

  osc.connect(gain).connect(ac.destination)
  osc.start(now)
  osc.stop(now + dur)
  osc.onended = done
}

/** Low thud — 150 Hz triangle with fast decay, 0.3 s */
function playHit(ac: AudioContext, done: () => void): void {
  const now = ac.currentTime
  const dur = 0.3

  const osc = ac.createOscillator()
  const gain = ac.createGain()

  osc.type = 'triangle'
  osc.frequency.value = 150

  gain.gain.setValueAtTime(0.5, now)
  gain.gain.exponentialRampToValueAtTime(0.001, now + dur)

  osc.connect(gain).connect(ac.destination)
  osc.start(now)
  osc.stop(now + dur)
  osc.onended = done
}

/** Quick whoosh — white noise through bandpass filter sweeping 500→2000 Hz, 0.2 s */
function playDeke(ac: AudioContext, done: () => void): void {
  const now = ac.currentTime
  const dur = 0.2
  const sampleRate = ac.sampleRate
  const length = Math.ceil(sampleRate * dur)

  // Create white noise buffer
  const buffer = ac.createBuffer(1, length, sampleRate)
  const data = buffer.getChannelData(0)
  for (let i = 0; i < length; i++) {
    data[i] = Math.random() * 2 - 1
  }

  const source = ac.createBufferSource()
  source.buffer = buffer

  const filter = ac.createBiquadFilter()
  filter.type = 'bandpass'
  filter.Q.value = 2
  filter.frequency.setValueAtTime(500, now)
  filter.frequency.exponentialRampToValueAtTime(2000, now + dur)

  const gain = ac.createGain()
  gain.gain.setValueAtTime(0.3, now)
  gain.gain.exponentialRampToValueAtTime(0.001, now + dur)

  source.connect(filter).connect(gain).connect(ac.destination)
  source.start(now)
  source.stop(now + dur)
  source.onended = done
}

/** Ascending 3-note arpeggio — 400, 500, 600 Hz, 0.3 s total */
function playCombo(ac: AudioContext, done: () => void): void {
  const now = ac.currentTime
  const noteLen = 0.1
  const freqs = [400, 500, 600]

  freqs.forEach((freq, i) => {
    const t = now + i * noteLen
    const osc = ac.createOscillator()
    const gain = ac.createGain()

    osc.type = 'sine'
    osc.frequency.value = freq

    gain.gain.setValueAtTime(0.25, t)
    gain.gain.exponentialRampToValueAtTime(0.001, t + noteLen)

    osc.connect(gain).connect(ac.destination)
    osc.start(t)
    osc.stop(t + noteLen)

    // Only attach done to the last note
    if (i === freqs.length - 1) {
      osc.onended = done
    }
  })
}

/** Sparkle — high sine 1200 Hz with vibrato (LFO), 0.5 s */
function playSilkyMitts(ac: AudioContext, done: () => void): void {
  const now = ac.currentTime
  const dur = 0.5

  const osc = ac.createOscillator()
  osc.type = 'sine'
  osc.frequency.value = 1200

  // Vibrato via LFO modulating frequency
  const lfo = ac.createOscillator()
  const lfoGain = ac.createGain()
  lfo.type = 'sine'
  lfo.frequency.value = 15 // vibrato rate
  lfoGain.gain.value = 60 // vibrato depth in Hz
  lfo.connect(lfoGain).connect(osc.frequency)
  lfo.start(now)
  lfo.stop(now + dur)

  const gain = ac.createGain()
  gain.gain.setValueAtTime(0.001, now)
  gain.gain.linearRampToValueAtTime(0.3, now + 0.05)
  gain.gain.exponentialRampToValueAtTime(0.001, now + dur)

  osc.connect(gain).connect(ac.destination)
  osc.start(now)
  osc.stop(now + dur)
  osc.onended = done
}

/** Descending tone — sawtooth 400→100 Hz, 0.8 s */
function playGameOver(ac: AudioContext, done: () => void): void {
  const now = ac.currentTime
  const dur = 0.8

  const osc = ac.createOscillator()
  const gain = ac.createGain()

  osc.type = 'sawtooth'
  osc.frequency.setValueAtTime(400, now)
  osc.frequency.exponentialRampToValueAtTime(100, now + dur)

  gain.gain.setValueAtTime(0.25, now)
  gain.gain.exponentialRampToValueAtTime(0.001, now + dur)

  osc.connect(gain).connect(ac.destination)
  osc.start(now)
  osc.stop(now + dur)
  osc.onended = done
}

/** Short beep — 600 Hz sine, 0.15 s */
function playCountdown(ac: AudioContext, done: () => void): void {
  const now = ac.currentTime
  const dur = 0.15

  const osc = ac.createOscillator()
  const gain = ac.createGain()

  osc.type = 'sine'
  osc.frequency.value = 600

  gain.gain.setValueAtTime(0.3, now)
  gain.gain.exponentialRampToValueAtTime(0.001, now + dur)

  osc.connect(gain).connect(ac.destination)
  osc.start(now)
  osc.stop(now + dur)
  osc.onended = done
}

/** Higher beep — 900 Hz sine, 0.3 s */
function playGo(ac: AudioContext, done: () => void): void {
  const now = ac.currentTime
  const dur = 0.3

  const osc = ac.createOscillator()
  const gain = ac.createGain()

  osc.type = 'sine'
  osc.frequency.value = 900

  gain.gain.setValueAtTime(0.35, now)
  gain.gain.exponentialRampToValueAtTime(0.001, now + dur)

  osc.connect(gain).connect(ac.destination)
  osc.start(now)
  osc.stop(now + dur)
  osc.onended = done
}

/** Short descending tone — 300→150 Hz, 0.3 s */
function playLifeLost(ac: AudioContext, done: () => void): void {
  const now = ac.currentTime
  const dur = 0.3

  const osc = ac.createOscillator()
  const gain = ac.createGain()

  osc.type = 'sine'
  osc.frequency.setValueAtTime(300, now)
  osc.frequency.exponentialRampToValueAtTime(150, now + dur)

  gain.gain.setValueAtTime(0.35, now)
  gain.gain.exponentialRampToValueAtTime(0.001, now + dur)

  osc.connect(gain).connect(ac.destination)
  osc.start(now)
  osc.stop(now + dur)
  osc.onended = done
}
