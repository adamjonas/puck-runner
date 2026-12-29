import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { PENALTY_CONFIDENCE, PENALTY_SHOTS, PenaltySeries, type PenaltyMode } from '../src/penalty-series'

interface Sequence {
  fps: number
  label: string
  play: 'cut' | 'straight' | 'early'
  samples: { lane: 'left' | 'center' | 'right', confidence: number }[]
}

const paths: Sequence[] = readFileSync(0, 'utf8').trim().split('\n').map(line => JSON.parse(line))
assert.equal(paths.length, 3 * 2 * 2 * 3 * 3, 'missing simulated paths')
function check(mode: PenaltyMode, attempts: Sequence[]): number {
  const releases: number[] = []
  const series = new PenaltySeries(0, event => {
    if (event === 'release') releases.push(series.remainingMs)
  }, mode)
  let now = 1000

  for (const [i, { fps, label, play, samples }] of attempts.entries()) {
    const context = mode + ' ' + label + ', shot ' + (i + 1)
    const step = 1000 / fps
    const duel = series.duel
    if (duel) {
      assert.equal(duel.shooter.name, i % 2 ? 'Cora' : 'Colby', context)
      assert.equal(duel.round, 1 + Math.floor(i / 2), context)
      assert.equal(duel.winner, null, context)
    }
    for (const [frame, { lane, confidence }] of samples.entries()) {
      const side = lane === 'left' ? -1 : lane === 'right' ? 1 : 0
      // The fixture draws to one side after .28s. Keep the detected center
      // sample for an extra .4s to complete the two-player handoff first.
      if (duel && frame === fps / 5) {
        assert.equal(side, 0, context)
        assert.ok(confidence >= PENALTY_CONFIDENCE, context)
        for (let tick = 0; tick < fps * .4; tick++) {
          series.track(side, confidence, now)
          series.update(step)
          now += step
        }
        assert.equal(series.centered, true, context)
        assert.equal(series.phase, 'ready', context)
      }
      // The Swift fixture starts its cut at 1.30s. Extend its stationary
      // sample at 1.00s until the lean, leaving 300ms to react to the cue.
      if (play === 'cut' && frame === fps) {
        assert.equal(series.phase, 'approach', context)
        assert.ok(confidence >= PENALTY_CONFIDENCE && side, context)
        while (!series.committed && series.remainingMs > 0) {
          series.track(side, confidence, now)
          series.update(step)
          now += step
        }
        assert.equal(series.committed, side, context)
      }
      series.track(side, confidence, now)
      if (confidence >= PENALTY_CONFIDENCE || series.phase !== 'approach') series.update(step)
      now += step
    }
    now += series.remainingMs
    series.update(series.remainingMs)
    assert.equal(releases.length, i + 1, 'expected one release for ' + context)
    assert.equal(releases[i], 0, 'released early for ' + context)
    series.update(2300)
    now += 2300
    assert.equal(series.results[i], play === 'cut', context)
    if (duel) {
      const shooter = i % 2 ? duel.cora : duel.colby
      assert.equal(shooter.results[Math.floor(i / 2)], play === 'cut', context)
    }
  }
  assert.equal(series.phase, 'complete', attempts[0].label)
  if (series.duel) {
    assert.equal(series.duel.overtime, 1)
    assert.equal(series.duel.winner?.name, attempts.at(-1)!.play === 'cut' ? 'Cora' : 'Colby')
  }
  return series.goals
}

let soloGoals = 0, duelGoals = 0
for (const path of paths) {
  // Both players repeat this move against every goalie difficulty. The
  // second shooter changes tactics on the last shot to settle the tie.
  soloGoals += check('solo', Array(PENALTY_SHOTS).fill(path))
  const reply = paths.find(p => p.fps === path.fps && (p.play === 'cut') !== (path.play === 'cut'))
  assert.ok(reply)
  duelGoals += check('duel', [...Array(2 * PENALTY_SHOTS + 1).fill(path), reply])
}
console.log('Passed', paths.length, 'solo series with', soloGoals, 'goals and', paths.length * PENALTY_SHOTS - soloGoals, 'saves')
console.log('Passed', paths.length, 'duels with', duelGoals, 'goals and', paths.length * 2 * (PENALTY_SHOTS + 1) - duelGoals, 'saves')
