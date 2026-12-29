import './style.css'
import './title.css'
import './hud.css'
import './results.css'
import './drill.css'
import './penalty.css'
import './duel.css'
import './player-page.css'
import './stickhandle.css'
import './rush.css'
import wordmark from './wordmark.svg?raw'
import { GameSessionController } from './game-session-controller'

const canvas = document.getElementById('game') as HTMLCanvasElement

try {
  const session = new GameSessionController(canvas)
  session.start()
} catch (err) {
  console.error('[puck-runner] Failed to initialize:', err)
  const msg = document.createElement('div')
  msg.className = 'startup-error'
  msg.innerHTML = wordmark + '<p>The game couldn’t start. Check that your browser supports WebGL 2 and hardware acceleration, then reload.</p><button class="action">Reload</button>'
  msg.querySelector('button')!.onclick = () => location.reload()
  document.body.replaceChildren(msg)
}
