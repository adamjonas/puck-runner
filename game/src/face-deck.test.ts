import { describe, expect, it } from 'vitest'
import { FaceDeck } from './face-deck'

/** A repeatable stand-in for Math.random. */
function seeded(seed: number): () => number {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296
    return seed / 4294967296
  }
}

const faces = Array.from({ length: 53 }, (_, i) => 'face-' + i)

describe('FaceDeck', () => {
  it('shows every face once before anyone comes round again', () => {
    const deck = new FaceDeck(faces, seeded(1))
    const first = faces.map(() => deck.deal()[0])
    expect(new Set(first).size).toBe(faces.length)
    const second = faces.map(() => deck.deal()[0])
    expect(new Set(second).size).toBe(faces.length)
    expect(second).not.toEqual(first)
  })

  it('deals in a different order for a different shuffle', () => {
    const order = (seed: number) => {
      const deck = new FaceDeck(faces, seeded(seed))
      return faces.map(() => deck.deal()[0])
    }
    expect(order(1)).not.toEqual(order(2))
    expect(order(7)).toEqual(order(7))
  })

  it.each([2, 3, 4, 5, 53])('gives two defenders different faces from %i photos, wave after wave', count => {
    const deck = new FaceDeck(faces.slice(0, count), seeded(count))
    for (let wave = 0; wave < 200; wave++) {
      const [a, b] = deck.deal(2)
      expect(a).toBeDefined()
      expect(b).toBeDefined()
      expect(a).not.toBe(b)
    }
  })

  it.each([2, 3, 5, 53])('never shows the same face twice running with %i photos', count => {
    const deck = new FaceDeck(faces.slice(0, count), seeded(count + 10))
    let last = deck.deal()[0]
    for (let i = 0; i < 300; i++) {
      const next = deck.deal()[0]
      expect(next).not.toBe(last)
      last = next
    }
  })

  it('keeps a new pair clear of the pair before it when there are enough photos', () => {
    const deck = new FaceDeck(faces.slice(0, 5), seeded(3))
    let before = deck.deal(2)
    for (let i = 0; i < 200; i++) {
      const pair = deck.deal(2)
      for (const face of pair) expect(before).not.toContain(face)
      before = pair
    }
  })

  it.each([3, 4, 6, 53])('steers clear of the faces already on the ice, with %i photos', count => {
    const some = faces.slice(0, count)
    const deck = new FaceDeck(some, seeded(count + 20))
    let onIce: string[] = []
    for (let i = 0; i < 400; i++) {
      const [next] = deck.deal(1, onIce)
      expect(onIce).not.toContain(next)
      // The two before stay on the ice.
      onIce = [...onIce, next].slice(-2)
    }
    // Everyone still gets a turn.
    const seen = new Set<string>()
    for (let i = 0; i < count * 4; i++) {
      const [next] = deck.deal(1, onIce)
      seen.add(next)
      onIce = [...onIce, next].slice(-2)
    }
    expect(seen.size).toBe(count)
  })

  it('repeats a face on the ice only when there is nobody else', () => {
    const deck = new FaceDeck(['a', 'b'], seeded(5))
    for (let i = 0; i < 20; i++) {
      expect(deck.deal(1, ['a'])).toEqual(['b'])
      expect(['a', 'b']).toContain(deck.deal(1, ['a', 'b'])[0])
    }
  })

  it('deals what it has when there are fewer photos than players', () => {
    expect(new FaceDeck(['only'], seeded(1)).deal(2)).toEqual(['only'])
    expect(new FaceDeck(['only'], seeded(1)).deal()).toEqual(['only'])
    expect(new FaceDeck<string>([], seeded(1)).deal(2)).toEqual([])
  })
})
