import type { GameState } from './game-state'

const clamp = (value: number, low = 0, high = 1) => Math.min(high, Math.max(low, value))

/**
 * The puck sits three quarters down the screen. Anchor the camera by that
 * projection, then move it back on narrow displays to keep all lanes in view.
 */
export function chaseCamera(aspect: number, intro = 0, boost = 0) {
  const narrow = clamp((1.48 - aspect) / 1.05)
  const angle = (36.6 + narrow * 24 - 10 * intro) * Math.PI / 180
  const fov = 52 + boost * 3
  const tangent = Math.tan(fov * Math.PI / 360)
  const pitch = angle - Math.atan(.5 * tangent)
  const depth = Math.max(22, 14.7 / (Math.max(aspect, .05) * tangent))
  const radius = depth * Math.sqrt(1 + .25 * tangent ** 2) * (1 - .34 * intro)
  return { height: radius * Math.sin(angle), behind: radius * Math.cos(angle), pitch, fov }
}

/** Keep the presentation clock independent of the wall clock and tracker timestamps. */
export class SceneMotion {
  time = 0
  distance = 0
  travel = 0
  follow = 0
  boost = 0
  shake = 0
  intro = 0
  private previous: GameState['screen'] = 'title'
  private lastHit = -Infinity
  private impactTime = -Infinity
  private run?: GameState['run']

  update(state: GameState, dt: number, height: number, length: number, reduced: boolean): boolean {
    const entering = this.previous !== state.screen
    const restart = (this.run !== state.run) || (entering && (state.screen === 'countdown'
      || (state.screen === 'tutorial' && this.previous !== 'paused')
      || (state.screen === 'playing' && this.previous !== 'countdown' && this.previous !== 'paused')))
    this.previous = state.screen
    this.run = state.run
    if (restart) {
      this.time = this.distance = this.follow = this.shake = this.boost = 0
      this.lastHit = this.impactTime = -Infinity
    }
    this.travel = 0
    if (state.screen !== 'playing' && state.screen !== 'tutorial' && state.screen !== 'countdown') return false

    this.time += dt
    if (state.screen !== 'countdown') {
      this.travel = state.currentSpeed * length * dt / Math.max(1, height)
      this.distance += this.travel
    }
    this.intro = state.screen === 'countdown' && !reduced ? clamp((state.countdownEnd - state.now) / 3000) ** 2 : 0
    if (state.lastHitTime > this.lastHit) {
      this.impactTime = this.time
      this.lastHit = state.lastHitTime
    }
    const sinceHit = this.time - this.impactTime
    this.shake = reduced || sinceHit > 300 ? 0 : .22 * (1 - sinceHit / 300) ** 2 * Math.sin(sinceHit / 20)
    this.follow = reduced ? 0 : this.follow + ((state.avatarX - .5) * 3 - this.follow) * (1 - Math.exp(-dt / 170))
    this.boost = reduced ? 0 : this.boost + (Number(state.isDekeInvincible) - this.boost) * (1 - Math.exp(-dt / 140))
    return restart
  }
}
