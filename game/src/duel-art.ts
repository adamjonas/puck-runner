import type { DuelName } from './penalty-duel'

// The player page cutouts include the full helmets. Give the goalie just
// that part of each texture, measured in the original image from the top left.
export const DUEL_ART = {
  Colby: { src: '/players/colby.webp', width: 770, height: 1500, centerX: 418, helmetHeight: 520 },
  Cora: { src: '/players/cora.png', width: 540, height: 1400, centerX: 332, helmetHeight: 303 },
} as const satisfies Record<DuelName, object>
