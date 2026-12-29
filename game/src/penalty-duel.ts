import type { Side } from './penalty-series'

export type DuelName = 'Colby' | 'Cora'

export class DuelSkater {
  readonly results: boolean[] = []
  goals = 0
  lastGoalSide: Side | 0 = 0

  constructor(readonly name: DuelName) {}
}

/** Both players shoot once at each difficulty. Only a completed pair can decide the match. */
export class PenaltyDuel {
  readonly colby = new DuelSkater('Colby')
  readonly cora = new DuelSkater('Cora')
  shooter = this.colby
  round = 1
  winner: DuelSkater | null = null

  constructor(readonly rounds: number) {}

  get goalie(): DuelSkater { return this.shooter === this.colby ? this.cora : this.colby }
  get overtime(): number { return Math.max(0, this.round - this.rounds) }

  record(goalSide: Side | 0): void {
    this.shooter.results.push(goalSide !== 0)
    this.shooter.lastGoalSide = goalSide
    if (goalSide) this.shooter.goals++
    if (this.shooter === this.cora && this.round >= this.rounds && this.colby.goals !== this.cora.goals) {
      this.winner = this.colby.goals > this.cora.goals ? this.colby : this.cora
    }
  }

  /** Keep the same goalie on the ice until the shot and its celebration are over. */
  changeEnds(): void {
    this.shooter = this.goalie
    if (this.shooter === this.colby) this.round++
  }
}
