import { describe, expect, it } from 'vitest'
import { CHEER_MODES, encourage, encouragementsFor, type CheerMode } from './encouragement'

const cora = { name: 'Cora' }, colby = { name: 'Colby' }, caleb = { name: 'Caleb' }, maya = { name: 'Maya' }

describe('encouragementsFor', () => {
  it('treats a player called constructor or toString like any other new player', () => {
    for (const name of ['constructor', 'toString', '__proto__']) {
      for (const mode of CHEER_MODES) {
        expect(encouragementsFor({ name }, mode)).toEqual(encouragementsFor(maya, mode).map(line => line.replaceAll('Maya', name)))
      }
    }
  })

  it('gives Cora and Colby the family’s own lines on every starting screen', () => {
    for (const mode of CHEER_MODES) {
      expect(encouragementsFor(cora, mode)).toContain('No one works harder than the Jonases')
      expect(encouragementsFor(cora, mode)).toContain('Cora’s favorite celly is to thank her mommy')
      expect(encouragementsFor(colby, mode)).toContain('No one works harder than the Jonases')
      expect(encouragementsFor(colby, mode)).toContain('Colby car goes side to side all the way to the goal')
    }
  })

  it('has plenty for each of them, none of it borrowed from the other', () => {
    for (const mode of CHEER_MODES) {
      const forCora = encouragementsFor(cora, mode), forColby = encouragementsFor(colby, mode)
      expect(forCora.length).toBeGreaterThanOrEqual(8)
      expect(forColby.length).toBeGreaterThanOrEqual(8)
      expect(new Set(forCora).size).toBe(forCora.length)
      expect(new Set(forColby).size).toBe(forColby.length)
      expect(forCora.some(line => /Colby|Zamboni|27|Caleb|26|sail/i.test(line))).toBe(false)
      expect(forColby.some(line => /Cora|violin|15|Caleb|26|sail/i.test(line))).toBe(false)
    }
  })

  it('finds the family skaters whatever the capitals', () => {
    expect(encouragementsFor({ name: 'cora' }, 'run')).toEqual(encouragementsFor(cora, 'run'))
    expect(encouragementsFor({ name: 'CALEB' }, 'rush')).toEqual(encouragementsFor(caleb, 'rush'))
  })

  it('cheers Caleb on as a coder and a sailor on every starting screen', () => {
    for (const mode of CHEER_MODES) {
      const lines = encouragementsFor(caleb, mode)
      expect(lines.length).toBeGreaterThanOrEqual(8)
      expect(new Set(lines).size).toBe(lines.length)
      expect(lines.some(line => /\b(code|codes|coder|bugs?|debugs?|loop)\b/i.test(line))).toBe(true)
      expect(lines.some(line => /\b(sail|sails|sailor|sailboat|wind|tack|captain|tiller)\b/i.test(line))).toBe(true)
      expect(lines.some(line => line.includes('26'))).toBe(true)
      expect(lines.some(line => /Cora|Colby|Zamboni|violin|\{name\}/.test(line))).toBe(false)
    }
    const own = encouragementsFor(caleb, 'run').filter(line => !encouragementsFor(maya, 'run').includes(line.replaceAll('Caleb', 'Maya')))
    expect(own.length).toBeGreaterThanOrEqual(8)
  })

  it('writes every line for any other profile around that player’s name', () => {
    for (const mode of CHEER_MODES) {
      const lines = encouragementsFor(maya, mode)
      expect(lines.length).toBeGreaterThanOrEqual(6)
      expect(lines.every(line => line.includes('Maya'))).toBe(true)
      expect(lines.some(line => /Jonases|\{name\}/.test(line))).toBe(false)
    }
  })

  it('keeps talk of coins, goalies and crossings to the mode that has them', () => {
    const only = (mode: CheerMode, word: RegExp) => {
      for (const player of [cora, colby, caleb, maya]) {
        expect(encouragementsFor(player, mode).some(line => word.test(line))).toBe(true)
        for (const other of CHEER_MODES) {
          if (other !== mode) expect(encouragementsFor(player, other).filter(line => word.test(line))).toEqual([])
        }
      }
    }
    only('run', /coin/i)
    only('penalty', /goalie/i)
    only('stickhandle', /crossing/i)
  })

  it('keeps each line short enough to read during a three-second countdown', () => {
    for (const player of [cora, colby, caleb, { name: 'Bartholomew-Alexander' }]) {
      for (const mode of CHEER_MODES) {
        for (const line of encouragementsFor(player, mode)) expect(line.split(' ').length, line).toBeLessThanOrEqual(12)
      }
    }
  })

  it('has nothing for a guest', () => {
    expect(encouragementsFor(null, 'run')).toEqual([])
    expect(encouragementsFor({ name: '  ' }, 'penalty')).toEqual([])
    expect(encourage(null, 'stickhandle')).toBe('')
  })
})

describe('encourage', () => {
  it('goes through every line for a player before any comes round again', () => {
    const tess = { name: 'Tess' }
    const pool = encouragementsFor(tess, 'run')
    const first = pool.map(() => encourage(tess, 'run'))
    expect([...first].sort()).toEqual([...pool].sort())
    const again = encourage(tess, 'run')
    expect(pool).toContain(again)
    expect(again).not.toBe(first[first.length - 1])
  })

  it('does not repeat in the next mode a line the player has just seen', () => {
    const finn = { name: 'Finn' }
    const shared = encouragementsFor(finn, 'run').filter(line => encouragementsFor(finn, 'penalty').includes(line))
    expect(shared.length).toBeGreaterThan(0)
    const seen = encouragementsFor(finn, 'run').map(() => encourage(finn, 'run'))
    const fresh = encouragementsFor(finn, 'penalty').filter(line => !seen.includes(line))
    for (const _ of fresh) expect(seen).not.toContain(encourage(finn, 'penalty'))
  })

  it('follows the dice it is given', () => {
    const noor = { name: 'Noor' }
    const pool = encouragementsFor(noor, 'stickhandle')
    expect(encourage(noor, 'stickhandle', () => 0)).toBe(pool[0])
    expect(encourage(noor, 'stickhandle', () => 0.999)).toBe(pool[pool.length - 1])
  })
})
