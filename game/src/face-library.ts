import * as THREE from 'three'

// Faces are the family's own photos in game/faces/. They are not part of the repo.
const files = import.meta.glob('../faces/*.{jpg,jpeg,png,webp}', { eager: true, query: '?url', import: 'default' })

/**
 * A picture called goalie is the goalie's own head. Every other picture is a
 * face, to be handed out at random.
 */
export function sortFaces(found: Record<string, string>): { goalie: string | null; faces: string[] } {
  let goalie: string | null = null
  const faces: string[] = []
  for (const [path, url] of Object.entries(found)) {
    if (/(^|\/)goalie\.[a-z]+$/i.test(path)) goalie = url
    else faces.push(url)
  }
  return { goalie, faces }
}

// Tests must not depend on which photos happen to be on this computer.
const sorted = sortFaces(import.meta.env.MODE === 'test' ? {} : files as Record<string, string>)

/** Loading starts the moment the game opens, so no face pops in late. */
function load(url: string): THREE.Texture {
  const face = new THREE.TextureLoader().load(url)
  face.colorSpace = THREE.SRGBColorSpace
  return face
}

/** One texture per face. */
export const faceTextures: THREE.Texture[] = sorted.faces.map(load)

/** A head in a goalie mask, cut out on a clear square, or null if the folder has none. */
export const goalieHead: THREE.Texture | null = sorted.goalie ? load(sorted.goalie) : null
