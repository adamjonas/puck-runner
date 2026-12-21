import { describe, expect, it } from 'vitest'
import { sortFaces } from './face-library'

describe('the faces folder', () => {
  it('keeps a picture called goalie for the goalie and deals the rest', () => {
    const sorted = sortFaces({
      '../faces/IMG_0020-1.jpg': '/a.jpg',
      '../faces/goalie.webp': '/g.webp',
      '../faces/IMG_0026-1.jpg': '/b.jpg',
    })
    expect(sorted.goalie).toBe('/g.webp')
    expect(sorted.faces).toEqual(['/a.jpg', '/b.jpg'])
  })

  it('does not mind how goalie is capitalised, and wants the whole name', () => {
    expect(sortFaces({ '../faces/Goalie.PNG': '/g.png' })).toEqual({ goalie: '/g.png', faces: [] })
    const others = sortFaces({ '../faces/goalie-dad.jpg': '/d.jpg', '../faces/my goalie.jpg': '/m.jpg' })
    expect(others.goalie).toBeNull()
    expect(others.faces).toEqual(['/d.jpg', '/m.jpg'])
  })

  it('has no goalie of its own without that picture, or with no pictures at all', () => {
    expect(sortFaces({ '../faces/a.jpg': '/a.jpg' })).toEqual({ goalie: null, faces: ['/a.jpg'] })
    expect(sortFaces({})).toEqual({ goalie: null, faces: [] })
  })
})
