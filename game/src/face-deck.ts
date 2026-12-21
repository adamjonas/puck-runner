/**
 * Hands out faces at random. Everyone in the folder gets a turn before anyone
 * comes round again, and nobody is on the ice twice at once or twice running.
 */
export class FaceDeck<T> {
  private pile: T[] = []
  private shown: T[] = []

  constructor(private readonly faces: readonly T[], private readonly random: () => number = Math.random) {}

  /** `count` different faces, or as many as there are. None of them is in `taken`, if that can be helped. */
  deal(count = 1, taken: readonly T[] = []): T[] {
    const hand: T[] = []
    const size = Math.min(count, this.faces.length)
    while (hand.length < size) {
      if (!this.pile.length) this.pile = this.shuffled()
      const free = (face: T) => !hand.includes(face) && !taken.includes(face)
      // Right after a reshuffle the top of the pile can be someone just seen.
      let at = this.find(face => free(face) && !this.shown.includes(face))
      if (at < 0) at = this.find(this.faces.some(free) ? free : face => !hand.includes(face))
      if (at < 0) {
        this.pile = []
        continue
      }
      hand.push(this.pile.splice(at, 1)[0])
    }
    this.shown = hand
    return hand
  }

  private find(wanted: (face: T) => boolean): number {
    for (let i = this.pile.length - 1; i >= 0; i--) if (wanted(this.pile[i])) return i
    return -1
  }

  private shuffled(): T[] {
    const pile = [...this.faces]
    for (let i = pile.length - 1; i > 0; i--) {
      const j = Math.floor(this.random() * (i + 1))
      ;[pile[i], pile[j]] = [pile[j], pile[i]]
    }
    return pile
  }
}
