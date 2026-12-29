import { DUEL_ART } from './duel-art'
import { encourage } from './encouragement'
import { punch, updateText } from './hud-overlay-parts'
import { icon } from './icons'
import type { DuelName, DuelSkater, PenaltyDuel } from './penalty-duel'
import { PENALTY_SHOTS } from './penalty-series'
import { BUILTIN_PROFILES, findProfile } from './profiles'
import { showStarCard } from './star-card'

const players = ['Colby', 'Cora'] as const
const MAX_MARKS = 2 * PENALTY_SHOTS
const profile = (name: DuelName) => findProfile(name, BUILTIN_PROFILES)!

function scoreWing(name: DuelName): string {
  return `<div class="duel-wing duel-${name.toLowerCase()}">
    <div class="duel-team"><div><b>${name}</b><small></small></div>
      <div class="duel-marks" role="img"></div>
    </div>
    <strong>0</strong>
  </div>`
}

export const duelGame = `
  <div class="duel-board" hidden aria-label="Shootout score">
    ${scoreWing('Colby')}
    <div class="duel-period"><small>Round</small><b class="duel-round"></b></div>
    ${scoreWing('Cora')}
  </div>
  <div class="duel-turn" hidden role="status" aria-atomic="true">
    <div class="duel-banner">
      <div class="duel-portrait"><img alt=""></div>
      <div class="duel-caption">
        <strong><b></b> shoots</strong>
        <p class="cheer-line"></p>
      </div>
    </div>
  </div>`

export const duelResults = `<div class="duel-results" hidden>
  ${players.map(name => `<div class="duel-${name.toLowerCase()}">
    <b>${name}</b> <strong></strong><div class="duel-marks" role="img"></div>
  </div>`).join('')}
</div>`

/** Append overtime in gold. Keep the newest ten pairs if sudden death runs long. */
function score(row: HTMLElement, player: DuelSkater, round: number, shooting: boolean): void {
  const tally = row.querySelector('strong')!
  if (updateText(tally, String(player.goals)) && player.goals) punch(tally, 1.22)
  const marks = row.querySelector<HTMLElement>('.duel-marks')!
  const start = Math.max(0, round - MAX_MARKS)
  const slots = Math.max(PENALTY_SHOTS, round - start)
  if (marks.childElementCount !== slots) marks.innerHTML = '<i></i>'.repeat(slots)
  marks.classList.toggle('extended', slots > PENALTY_SHOTS)
  const visible = player.results.slice(start)
  marks.setAttribute('aria-label', visible.length ? 'From round ' + (start + 1) + ' · ' +
    visible.map(goal => goal ? 'Goal' : 'Save').join(', ') : 'No shots taken')
  Array.from(marks.children).forEach((mark, i) => {
    const goal = visible[i]
    const state = goal === undefined ? (shooting && i + start === round - 1 ? 'current' : '') : goal ? 'in' : 'out'
    mark.className = state + (start + i >= PENALTY_SHOTS ? ' overtime' : '')
    mark.innerHTML = goal === undefined ? '' : icon(goal ? 'check' : 'close')
  })
}

function turnPrompt(duel: PenaltyDuel): string {
  if (duel.overtime && duel.shooter === duel.colby) return 'Sudden death • one shot each'
  if (duel.round >= duel.rounds && duel.shooter === duel.cora) {
    const lead = duel.colby.goals - duel.cora.goals
    if (lead === 0) return 'Cora, score to win!'
    if (lead === 1) return 'Cora, score to tie!'
  }
  return encourage(profile(duel.shooter.name), 'penalty')
}

export function duelNext(duel: PenaltyDuel): string {
  if (duel.winner) {
    const other = duel.winner === duel.colby ? duel.cora : duel.colby
    return duel.winner.name + ' wins ' + duel.winner.goals + '–' + other.goals
  }
  const extra = duel.round >= duel.rounds && duel.shooter === duel.cora
  return (extra ? 'Sudden death • ' : '') + duel.goalie.name + ' shoots next'
}

export function updateDuel(root: HTMLElement, duel: PenaltyDuel, ready: boolean): void {
  const period = root.querySelector<HTMLElement>('.duel-period')!
  period.querySelector('small')!.textContent = duel.overtime ? 'Sudden death' : 'Round'
  period.querySelector('b')!.textContent = duel.overtime ? 'OT ' + duel.overtime : duel.round + ' / ' + duel.rounds
  for (const player of [duel.colby, duel.cora]) {
    const selector = '.duel-' + player.name.toLowerCase()
    const shooting = player === duel.shooter
    const wing = root.querySelector<HTMLElement>('.duel-wing' + selector)!
    wing.classList.toggle('shooting', shooting)
    wing.querySelector('small')!.textContent = shooting ? 'Shooter' : 'Goalie'
    score(wing, player, duel.round, shooting)
  }
  if (!ready) return
  const name = duel.shooter.name
  const banner = root.querySelector<HTMLElement>('.duel-banner')!
  banner.className = 'duel-banner duel-' + name.toLowerCase()
  banner.querySelector('img')!.src = DUEL_ART[name].src
  banner.querySelector('b')!.textContent = name
  banner.querySelector('.cheer-line')!.textContent = turnPrompt(duel)
}

export function finishDuel(final: HTMLElement, duel: PenaltyDuel): void {
  const winner = duel.winner!
  final.querySelector('h2')!.textContent = winner.name + ' wins!'
  const history = duel.round > MAX_MARKS ? ' · last ' + MAX_MARKS + ' shown' : ''
  final.querySelector('.ps-summary')!.textContent =
    (duel.overtime ? 'Sudden death · ' : '') + duel.round + ' shots each' + history
  for (const player of [duel.colby, duel.cora]) {
    const row = final.querySelector<HTMLElement>('.duel-results .duel-' + player.name.toLowerCase())!
    row.classList.toggle('winner', winner === player)
    score(row, player, duel.round, false)
  }
  showStarCard(final, profile(winner.name), true)
}
