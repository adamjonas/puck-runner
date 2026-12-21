import { trackTitle, type Track } from './music'

// Songs are the family's own files in game/music/. They are not part of the repo.
const files = import.meta.glob('../music/*.{mp3,m4a,aac,ogg,wav,flac}', { eager: true, query: '?url', import: 'default' })

// Tests must not depend on which songs happen to be on this computer.
export const musicLibrary: Track[] = import.meta.env.MODE === 'test' ? [] : Object.entries(files)
  .map(([path, url]) => ({ title: trackTitle(path), url: url as string }))

// A different running order each time the game is opened.
for (let i = musicLibrary.length - 1; i > 0; i--) {
  const j = Math.floor(Math.random() * (i + 1))
  ;[musicLibrary[i], musicLibrary[j]] = [musicLibrary[j], musicLibrary[i]]
}
