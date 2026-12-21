import * as THREE from 'three'
import wordmark from './wordmark.svg?raw'

/** Static artwork is built once. Moving the UVs costs no per-frame canvas uploads. */
export function paintTexture(width: number, height: number, paint: (ctx: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')!
  paint(context)
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  return map
}

export function circle(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  ctx.beginPath()
  ctx.arc(x, y, r, 0, Math.PI * 2)
  ctx.closePath()
}

export function gradient(ctx: CanvasRenderingContext2D, x: number, y: number, ...colors: string[]): CanvasGradient {
  const g = ctx.createLinearGradient(0, 0, x, y)
  colors.forEach((color, i) => g.addColorStop(i / (colors.length - 1), color))
  return g
}

/** Same two forward chevrons are stamped on the ice, puck and boards. */
export function chevrons(ctx: CanvasRenderingContext2D, x: number, y: number, size: number): void {
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(size, size)
  for (const dy of [-.43, .36]) {
    ctx.beginPath()
    ctx.moveTo(-1, dy + .06)
    ctx.lineTo(0, dy - .5)
    ctx.lineTo(1, dy + .06)
    ctx.lineTo(1, dy + .54)
    ctx.lineTo(0, dy)
    ctx.lineTo(-1, dy + .54)
    ctx.closePath()
    ctx.fill()
  }
  ctx.restore()
}

/** Repeatable grain avoids flicker on scene reload. */
function noiseSource(seed: number): () => number {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    return seed / 4294967296
  }
}

export function iceTexture(): THREE.CanvasTexture {
  const w = 768, h = 2048
  const map = paintTexture(w, h, ctx => {
    const random = noiseSource(417)
    const ice = ctx.createLinearGradient(0, 0, w, 0)
    for (const [t, color] of [
      [0, '#539fd3'], [.04, '#8ec9ec'], [.16, '#c0e4f9'], [.38, '#d8f2ff'],
      [.5, '#e7f8ff'], [.62, '#d8f2ff'], [.84, '#c0e4f9'], [.96, '#8ec9ec'], [1, '#539fd3'],
    ] as const) ice.addColorStop(t, color)
    ctx.fillStyle = ice
    ctx.fillRect(0, 0, w, h)

    // Cold reflections from the lights along either side of the rink.
    for (let side = 0; side < 2; side++) {
      ctx.save()
      if (side) { ctx.translate(w, 0); ctx.scale(-1, 1) }
      for (let n = 0; n < 8; n++) {
        ctx.save()
        ctx.translate(56, (n + .5) * 256)
        ctx.scale(1.85, .75)
        const pools = ctx.createRadialGradient(0, 0, 0, 0, 0, 160)
        pools.addColorStop(0, '#ffffffba')
        pools.addColorStop(.32, '#e6fbff6e')
        pools.addColorStop(1, '#f4ffff00')
        ctx.fillStyle = pools
        ctx.fillRect(-160, -160, 320, 320)
        ctx.restore()
      }
      for (let i = 0; i < 900; i++) {
        const x = random() ** 2 * 178, y = random() * h
        ctx.fillStyle = i % 5 ? '#dbfbff29' : '#0587cd21'
        ctx.fillRect(x, y, 1 + random() * 3, random() * 95)
      }
      ctx.fillStyle = '#184e84a6'
      ctx.fillRect(0, 0, 5, h)
      ctx.fillStyle = '#fdf7ceb0'
      ctx.fillRect(6, 0, 3, h)
      ctx.restore()
    }

    // Regulation-style face-off circles and center markings, desaturated under frost.
    const red = '#e74d6890', blue = '#1974ca86'
    ctx.fillStyle = blue
    for (const y of [h * .32, h * .68]) ctx.fillRect(0, y - 6, w, 12)
    ctx.fillStyle = red
    ctx.fillRect(0, h / 2 - 5, w, 10)
    ctx.fillStyle = '#ffffff8a'
    for (let x = 0; x < w; x += 18) ctx.fillRect(x, h / 2 - 2, 8, 4)
    ctx.fillStyle = red
    for (const y of [h * .151, h * .849]) {
      for (const x of [w * .2, w * .8]) {
        ctx.strokeStyle = red
        ctx.lineWidth = 4
        circle(ctx, x, y, 93)
        ctx.stroke()
        circle(ctx, x, y, 12)
        ctx.fill()
        for (const a of [-1, 1]) {
          for (const b of [-1, 1]) {
            ctx.fillRect(x + 15 * a, y + b * 87, 3, b * 18)
            ctx.fillRect(x + 22 * a, y + b * 13, 22 * a, b * 3)
            ctx.fillRect(x + 22 * a, y + b * 13, 3 * a, b * 14)
          }
        }
      }
    }
    circle(ctx, w/2, h/2, 118)
    ctx.fillStyle = '#c7e9fa'
    ctx.fill()
    ctx.strokeStyle = blue
    ctx.lineWidth = 6
    ctx.stroke()
    circle(ctx, w/2, h/2, 106)
    ctx.lineWidth = 2
    ctx.stroke()
    ctx.save()
    ctx.translate(w / 2, h / 2)
    ctx.strokeStyle = '#2c83b34f'
    ctx.lineWidth = 16
    circle(ctx, 0, 0, 94)
    ctx.stroke()
    ctx.fillStyle = '#ffffffc4'
    for (let n = 0; n < 36; n++) {
      ctx.rotate(Math.PI / 18)
      if (n % 3) ctx.fillRect(-1.5, 91, 3, 6)
      else star(ctx, 0, 94, 6.5)
    }
    ctx.fillStyle = '#297bb358'
    chevrons(ctx, 0, 0, 55)
    ctx.restore()

    // Cut marks from skates. Draw the two edges of each cut with opposing values.
    for (let i = 0; i < 2700; i++) {
      const x = random() * w, y = random() * h, r = 60 + random() * 530
      const angle = random() * 2 * Math.PI
      const length = (.03 + random() ** 2 * .45)
      ctx.lineWidth = .35 + random() * 1.25
      for (let edge = 0; edge < 2; edge++) {
        ctx.strokeStyle = edge ? '#ffffff55' : '#397ba91f'
        ctx.beginPath()
        ctx.arc(x, y, r + edge, angle, angle + length)
        ctx.stroke()
      }
    }
    const grain = ctx.getImageData(0, 0, w, h)
    for (let i = 0; i < grain.data.length; i += 4) {
      const shade = (random() - .5) * 19
      for (let c = i; c < i + 3; c++) grain.data[c] += shade
    }
    ctx.putImageData(grain, 0, 0)
  })
  map.wrapT = THREE.RepeatWrapping
  map.anisotropy = 4
  return map
}

function star(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number): void {
  ctx.beginPath()
  for (let n = 0; n < 10; n++) {
    const r = radius * (n % 2 ? .48 : 1)
    ctx.lineTo(x + r * Math.sin(n * Math.PI / 5), y - r * Math.cos(n * Math.PI / 5))
  }
  ctx.closePath()
  ctx.fill()
}

/** Reuse the title's vector lettering in a single line on the arena display. */
export function scoreboardTexture(): THREE.CanvasTexture {
  return paintTexture(768, 256, ctx => {
    ctx.fillStyle = gradient(ctx, 768, 0, '#0350a0', '#061f3d', '#031129', '#061f3d', '#0350a0')
    ctx.fillRect(0, 0, 768, 256)
    const logo = new DOMParser().parseFromString(wordmark, 'image/svg+xml')
    ctx.save()
    ctx.transform(.728, 0, -.18, 1.1, 55, 64)
    ctx.lineWidth = 5
    ctx.lineJoin = 'round'
    for (const row of ['top', 'bottom']) {
      ctx.fillStyle = row === 'top' ? '#ffffff' : '#37eeff'
      ctx.strokeStyle = ctx.fillStyle
      for (const letter of logo.querySelectorAll('#' + row + ' use')) {
        const letterPath = logo.querySelector(letter.getAttribute('href')!)!
        const glyph = new Path2D(letterPath.getAttribute('d')!)
        ctx.save()
        ctx.translate(Number(letter.getAttribute('x')), 0)
        ctx.stroke(glyph)
        ctx.fill(glyph, 'evenodd')
        ctx.restore()
      }
      ctx.translate(406, 0)
    }
    ctx.restore()
    ctx.fillStyle = '#05132733'
    for (let y = 0; y < 256; y += 6) ctx.fillRect(0, y, 768, 1)
    for (const y of [28, 228]) {
      ctx.fillStyle = '#ff782e'
      for (const x of [344, 384, 424]) star(ctx, x, y, 15)
      ctx.fillStyle = '#23dfef'
      ctx.fillRect(0, y - 3, 310, 6)
      ctx.fillRect(458, y - 3, 310, 6)
    }
  })
}

export function dasherTexture(): THREE.CanvasTexture {
  const map = paintTexture(1536, 128, ctx => {
    ctx.fillStyle = gradient(ctx, 0, 128, '#4f7daa', '#eefbff', '#accde7')
    ctx.fillRect(0, 0, 1536, 128)
    ctx.fillStyle = '#061f44'
    ctx.fillRect(0, 0, 1536, 13)
    ctx.fillStyle = '#ffb42c'
    ctx.fillRect(0, 110, 1536, 18)
    ctx.fillStyle = '#fff3af'
    ctx.fillRect(0, 110, 1536, 2)
    for (let x = 0; x < 1536; x += 192) {
      ctx.fillStyle = '#194e806e'
      ctx.fillRect(x, 13, 2, 97)
      ctx.fillRect(x + 10, 18, 4, 4)
      ctx.fillRect(x + 10, 101, 4, 4)
      ctx.fillStyle = '#ffffff9c'
      ctx.fillRect(x + 2, 13, 2, 97)
    }
    for (let x = 0; x < 1536; x += 384) {
      ctx.fillStyle = x === 0 ? '#fa4528' : '#1262ac'
      ctx.fillRect(x, 13, 16, 97)
      if (x % 768) {
        ctx.save()
        ctx.translate(x + 194, 61)
        for (const sign of [-1, 1]) {
          for (let n = 0; n < 3; n++) {
            ctx.fillStyle = n ? '#03477e' : '#fa5615'
            ctx.fillRect(53 * sign, -22 + n * 18, sign * (102 - n * 24), 12)
          }
        }
        ctx.fillStyle = '#042b5d'
        circle(ctx, 0, 0, 42)
        ctx.fill()
        ctx.fillStyle = '#ff6a26'
        circle(ctx, 0, 0, 34)
        ctx.fill()
        ctx.fillStyle = '#fff'
        star(ctx, 0, 0, 33)
        ctx.restore()
        continue
      }
      ctx.fillStyle = '#042b5d'
      ctx.beginPath()
      ctx.moveTo(x + 47, 28)
      ctx.lineTo(x + 343, 28)
      ctx.lineTo(x + 315, 94)
      ctx.lineTo(x + 19, 94)
      ctx.fill()
      ctx.fillStyle = gradient(ctx, 0, 100, '#0390ca', '#6affff', '#07aff0')
      ctx.save()
      ctx.translate(x + 176, 60)
      ctx.rotate(-Math.PI / 2)
      for (let i = -2; i <= 2; i++) chevrons(ctx, 0, i * 47, 24)
      ctx.restore()
    }
  })
  map.wrapS = THREE.RepeatWrapping
  map.anisotropy = 4
  return map
}

export function glassTexture(): THREE.CanvasTexture {
  const map = paintTexture(256, 256, ctx => {
    ctx.fillStyle = gradient(ctx, 0, 256, '#68caff1f', '#1f91c321', '#8ecbff74')
    ctx.fillRect(0, 0, 256, 256)
    ctx.fillStyle = '#aeebff82'
    ctx.fillRect(0, 0, 256, 3)
    ctx.fillRect(0, 0, 3, 256)
    ctx.fillStyle = '#012758a6'
    ctx.fillRect(3, 0, 5, 256)
    ctx.transform(1, 0, -.6, 1, 0, 0)
    ctx.fillStyle = '#d4fbff1c'
    ctx.fillRect(174, 0, 32, 256)
    ctx.fillRect(213, 0, 7, 256)
  })
  map.wrapS = THREE.RepeatWrapping
  return map
}
export function groundPlane(width: number, depth: number, map: THREE.Texture, height = .04) {
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(width, depth), new THREE.MeshBasicMaterial({
    map, transparent: true, depthWrite: false,
  }))
  plane.rotation.x = -Math.PI / 2
  plane.position.y = height
  return plane
}

export function shadowTexture(): THREE.CanvasTexture {
  return paintTexture(128, 128, ctx => {
    const shadow = ctx.createRadialGradient(64, 64, 0, 64, 64, 64)
    shadow.addColorStop(0, '#021435ec')
    shadow.addColorStop(.44, '#022357a6')
    shadow.addColorStop(1, '#04417e00')
    ctx.fillStyle = shadow
    ctx.fillRect(0, 0, 128, 128)
  })
}
/** Haze over the six rear lighting banks, clear of the playable surface. */
export function floodlightsTexture(): THREE.CanvasTexture {
  return paintTexture(1152, 320, ctx => {
    for (const x of [65, 269, 471, 681, 883, 1087]) {
      ctx.save()
      ctx.translate(x, 80)
      ctx.transform(1, 0, (576 - x) * .00047, 1, 0, 0)
      ctx.fillStyle = gradient(ctx, 0, 204, '#78ecffc2', '#149bff30', '#016ee900')
      ctx.beginPath()
      ctx.moveTo(-29, 0)
      ctx.lineTo(29, 0)
      ctx.lineTo(107, 204)
      ctx.lineTo(-107, 204)
      ctx.fill()
      ctx.scale(1.8, 1)
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 68)
      g.addColorStop(0, '#f9fffffa')
      g.addColorStop(.18, '#68e4ff9c')
      g.addColorStop(.55, '#0085ff38')
      g.addColorStop(1, '#003cff00')
      ctx.fillStyle = g
      ctx.fillRect(-68, -68, 136, 136)
      ctx.restore()
    }
  })
}

export function reflectionTexture(): THREE.CanvasTexture {
  const random = noiseSource(773)
  const texture = paintTexture(512, 512, ctx => {
    for (const side of [-1, 1]) {
      ctx.save()
      ctx.translate(side === 1 ? 512 : 0, 0)
      ctx.scale(-side, 1)
      for (const y of [128, 384]) {
        ctx.save()
        ctx.translate(42, y)
        ctx.scale(1, .7)
        const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, 167)
        glow.addColorStop(0, '#ffffffa3')
        glow.addColorStop(.15, '#b4f6ff87')
        glow.addColorStop(.56, '#1bc9eb31')
        glow.addColorStop(1, '#4bbdff00')
        ctx.fillStyle = glow
        ctx.fillRect(-50, -170, 220, 340)
        ctx.restore()
        for (let i = 0; i < 160; i++) {
          const x = random() ** 2 * 108
          ctx.fillStyle = x < 22 && y === 384 ? '#fc571d42' : '#dfffff58'
          ctx.fillRect(x, y - random() ** 2 * 115, .6 + random() * 1.8, random() ** 2 * 101)
        }
      }
      ctx.restore()
    }
  })
  texture.wrapT = THREE.RepeatWrapping
  return texture
}
