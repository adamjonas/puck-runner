import { playerPicture } from './player-page'
import type { PlayerProfile } from './profiles'

/**
 * The skater's own hockey card, for the end screen of every game. It stays
 * hidden until `showStarCard` finds a picture for whoever played.
 */
export const starCardMarkup = `
  <figure class="star-card" hidden aria-hidden="true">
    <div class="star-card-photo"><img alt=""></div>
    <figcaption><b></b><small></small></figcaption>
  </figure>`

/**
 * Put the skater who just played on the card inside `screen`, using the
 * picture from their page. A guest, or a player with no picture, gets no card.
 * `gold` is for a win or a new best.
 */
export function showStarCard(screen: HTMLElement, profile: PlayerProfile | null, gold: boolean): void {
  const card = screen.querySelector<HTMLElement>('.star-card')!
  const picture = playerPicture(profile)
  card.hidden = !picture
  if (!picture || !profile) return
  card.dataset.theme = picture.theme
  card.classList.toggle('cutout', picture.cutout)
  card.classList.toggle('gold', gold)
  const image = card.querySelector('img')!
  if (image.getAttribute('src') !== picture.src) image.src = picture.src
  card.querySelector('b')!.textContent = profile.name
  const number = card.querySelector('small')!
  number.hidden = profile.jerseyNumber === undefined
  number.textContent = '#' + profile.jerseyNumber
}
