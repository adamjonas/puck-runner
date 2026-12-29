import { isAudioMuted, onSoundChange, setAudioMuted } from './audio'
import { icon } from './icons'

const buttons = new Set<HTMLButtonElement>()

function show(button: HTMLButtonElement): void {
  const muted = isAudioMuted()
  button.title = muted ? 'Turn sound on' : 'Turn sound off'
  button.setAttribute('aria-label', button.title)
  button.innerHTML = icon(muted ? 'muted' : 'sound')
}

onSoundChange(() => buttons.forEach(show))

/**
 * Makes `button` a copy of the game's one sound switch, which covers sound
 * effects and music. Every screen has one, and they all show the same state.
 */
export function wireSoundButton(button: HTMLButtonElement): HTMLButtonElement {
  buttons.add(button)
  button.type = 'button'
  button.onclick = event => {
    setAudioMuted(!isAudioMuted())
    // After a mouse or finger press the button would keep the keyboard, and
    // Space would switch the sound again when it should start the game.
    if (event.detail > 0) button.blur()
  }
  show(button)
  return button
}
