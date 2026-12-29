/**
 * A line of encouragement for the skater on each mode's starting screen.
 * Cora, Colby and Caleb have their own; any other saved player gets lines
 * written around their name. A guest gets none.
 */

import type { PlayerProfile } from './profiles'

export const CHEER_MODES = ['run', 'penalty', 'stickhandle', 'rush'] as const
export type CheerMode = typeof CHEER_MODES[number]

/** `any` fits every mode. The rest mention something only that mode has. */
type Lines = { any: string[] } & Record<CheerMode, string[]>

const FAMILY = 'No one works harder than the Jonases'

// Keep each line to a dozen words: a run's countdown lasts three seconds.
const SKATERS: Record<string, Lines> = {
  cora: {
    any: [
      FAMILY,
      'Cora’s favorite celly is to thank her mommy',
      'First on the ice and last one off, that’s Cora',
      'Cora scores goals and plays violin on the same day',
      'Nobody outworks number 15',
      'Fast feet, soft hands, big heart. Go Cora!',
      'Cora never gives up on a puck',
    ],
    run: [
      'Head up, Cora. Find the open lane',
      'Every coin on the ice belongs to Cora',
      'Cora skates hard from the first stride to the last',
    ],
    penalty: [
      'Wait for the goalie to lean, Cora, then cut across',
      'The goalie is nervous. Cora is not',
      'Cora shoots, Cora scores, Cora thanks her mommy',
    ],
    rush: ['Head up, Cora. Make the defenders miss!'],
    stickhandle: [
      'Quick hands, Cora. Every crossing counts',
      'Side to side, Cora. Beat your best',
      'Cora’s hands get quicker every single minute',
    ],
  },
  colby: {
    any: [
      FAMILY,
      'Colby car goes side to side all the way to the goal',
      'Nobody clears the ice like the Zamboni Car',
      'Number 27, start your engine',
      'Beep beep! Colby car coming through',
      'Colby’s one foot stop is the best in the rink',
      'Colby never gives up on a puck',
    ],
    run: [
      'Vroom! Colby car finds the open lane',
      'Every coin goes in the Colby car',
      'Full speed ahead, Colby. The ice is clear',
    ],
    penalty: [
      'Colby car drives right at the goalie',
      'Wait for the goalie to lean, Colby, then cut across',
      'Colby shoots, Colby scores, Colby car honks the horn',
    ],
    rush: ['Colby car can slip past any defender!'],
    stickhandle: [
      'Side to side, Colby. That’s your move',
      'Quick hands, Colby. Every crossing counts',
      'Colby car goes side to side faster than anyone',
    ],
  },
  // Caleb codes and sails.
  caleb: {
    any: [
      'Caleb codes it, sails it and scores it',
      'Number 26 has the wind at his back',
      'Smooth sailing, Captain Caleb. This ice is yours',
      'No bugs in Caleb’s game today',
      'Steady hand on the tiller, quick hands on the stick',
      'Sailors read the wind. Caleb reads the ice',
      'Caleb debugs every mistake and comes back faster',
      'Caleb never gives up on a puck',
    ],
    run: [
      'Chart your course, Caleb. Find the open lane',
      'Every coin is treasure, Captain Caleb',
      'Tack left, tack right, Caleb. Sail through the lanes',
    ],
    penalty: [
      'Caleb already cracked the goalie’s code',
      'Read the goalie like the wind, Caleb, then fly by',
      'Wait for the goalie to lean, Caleb, then cut across',
    ],
    rush: ['Sail right past the defenders, Caleb!'],
    stickhandle: [
      'Run the loop, Caleb: left, right, repeat',
      'Side to side like a sailboat tacking, Caleb',
      'Quick hands, Caleb. Every crossing counts',
    ],
  },
}

const ANYONE: Lines = {
  any: [
    '{name}, this ice is yours',
    'Big effort, big smile. Let’s go, {name}!',
    '{name} never gives up on a puck',
    'Hard work beats everything, {name}',
    'Every shift makes {name} a little quicker',
  ],
  run: [
    'Head up, {name}. Find the open lane',
    'Every coin on the ice belongs to {name}',
  ],
  penalty: [
    'Wait for the goalie to lean, {name}, then cut across',
    'The goalie is nervous. {name} is not',
  ],
  rush: ['Keep them guessing, {name}. Find the gap!'],
  stickhandle: [
    'Quick hands, {name}. Every crossing counts',
    'Side to side, {name}. Beat your best',
  ],
}

type Player = Pick<PlayerProfile, 'name'> | null

/** Every line this player can be shown on that mode's starting screen. */
export function encouragementsFor(player: Player, mode: CheerMode): string[] {
  const name = player?.name.trim()
  if (!name) return []
  const key = name.toLowerCase()
  // A player may be called constructor.
  const lines = Object.hasOwn(SKATERS, key) ? SKATERS[key] : ANYONE
  return [...lines.any, ...lines[mode]].map(line => line.replaceAll('{name}', name))
}

const shown = new Map<string, Set<string>>()
let last = ''

/**
 * The next line for this player, or '' for a guest. A player sees every line
 * a mode has before any of them comes round again.
 */
export function encourage(player: Player, mode: CheerMode, random: () => number = Math.random): string {
  const pool = encouragementsFor(player, mode)
  if (!player || !pool.length) return ''
  const key = player.name.trim().toLowerCase()
  const seen = shown.get(key) ?? new Set<string>()
  shown.set(key, seen)
  let fresh = pool.filter(line => !seen.has(line))
  if (!fresh.length) {
    for (const line of pool) seen.delete(line)
    fresh = pool.length > 1 ? pool.filter(line => line !== last) : pool
  }
  last = fresh[Math.min(fresh.length - 1, Math.floor(random() * fresh.length))]
  seen.add(last)
  return last
}
