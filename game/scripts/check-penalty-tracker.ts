import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { PENALTY_CONFIDENCE, PENALTY_SHOTS, PenaltySeries } from '../src/penalty-series'

interface Sequence {
  fps: number
  label: string
  play: 'cut' | 'straight' | 'early'
  samples: { lane: 'left' | 'center' | 'right', confidence: number }[]
}

const paths = readFileSync(0, 'utf8').trim().split('\n')
assert.equal(paths.length, 3 * 2 * 2 * 3 * 3, 'missing simulated paths')
let goals = 0, saves = 0
for (const line of paths) {
  const { fps, label, play, samples }: Sequence = JSON.parse(line)
  const series = new PenaltySeries()
  const step = 1000 / fps
  let now = 1000

  // Run the same maneuver against every difficulty, including a goalie
  // that remembers which corner was beaten on the last shot.
  for (let i = 0; i < PENALTY_SHOTS; i++) {
    for (const { lane, confidence } of samples) {
      series.track(lane === 'left' ? -1 : lane === 'right' ? 1 : 0, confidence, now)
      if (confidence >= PENALTY_CONFIDENCE || series.phase !== 'approach') series.update(step)
      now += step
    }
    const context = label + ', shot ' + (i + 1)
    if (play === 'cut') {
      // Beating the goalie releases the puck, well before the clock would.
      assert.ok(series.shot, 'cut missed for ' + context)
      assert.ok(series.remainingMs > 0, 'automatic release for ' + context)
    } else {
      // A covered net is left to the clock.
      assert.equal(series.shot, null, 'released early for ' + context)
      now += series.remainingMs
      series.update(series.remainingMs)
      assert.ok(series.shot, 'clock did not release for ' + context)
    }
    series.update(2300)
    now += 2300
    assert.equal(series.results[i], play === 'cut', context)
    if (series.results[i]) goals++
    else saves++
  }
  assert.equal(series.phase, 'complete', label)
}
console.log('Passed', paths.length, 'paths with', goals, 'goals and', saves, 'saves')
