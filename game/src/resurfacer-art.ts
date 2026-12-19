import * as THREE from 'three'
import { circle, gradient, paintTexture } from './rink-art'

/** Decals in the original Zamboni model's units. Keep the source GLB unchanged. */
export function dressResurfacer(model: THREE.Group): void {
  const glass = paintTexture(384, 80, ctx => {
    ctx.fillStyle = '#071b2b'
    ctx.fillRect(0, 0, 384, 80)
    ctx.fillStyle = gradient(ctx, 0, 80, '#0d2b4a', '#2476aa', '#97eeff')
    ctx.fillRect(6, 6, 372, 68)
    ctx.save()
    ctx.transform(1, 0, -.68, 1, 0, 0)
    ctx.fillStyle = '#e7ffff58'
    for (const x of [108, 287]) {
      ctx.fillRect(x, 6, 22, 68)
      ctx.fillRect(x + 32, 6, 5, 68)
    }
    ctx.restore()
    ctx.fillStyle = '#031529'
    ctx.fillRect(188, 6, 8, 68)
  })
  const cab = new THREE.Mesh(new THREE.PlaneGeometry(3.26, .66), new THREE.MeshBasicMaterial({ map: glass }))
  cab.position.set(0, 1.9, 1.235)
  model.add(cab)
  const hood = paintTexture(512, 128, ctx => {
    ctx.fillStyle = gradient(ctx, 0, 128, '#dce7ef', '#99c4da', '#7692b3')
    ctx.fillRect(0, 0, 512, 128)
    ctx.fillStyle = '#081b34'
    ctx.fillRect(16, 26, 480, 76)
    ctx.fillStyle = '#59799d'
    for (let i = 0; i < 4; i++) ctx.fillRect(211, 36 + i * 16, 90, 9)
    for (const x of [90, 181, 331, 422]) {
      circle(ctx, x, 64, 22)
      ctx.fillStyle = '#ffe18a'
      ctx.fill()
      circle(ctx, x, 64, 16)
      ctx.fillStyle = '#fffef0'
      ctx.fill()
    }
    ctx.fillStyle = '#fe591b'
    ctx.fillRect(0, 102, 512, 26)
    ctx.transform(1, 0, -.8, 1, 0, 0)
    ctx.fillStyle = '#fff'
    for (let x = 72; x < 660; x += 48) ctx.fillRect(x, 102, 19, 26)
  })
  const grille = new THREE.Mesh(new THREE.PlaneGeometry(4.14, 1), new THREE.MeshBasicMaterial({ map: hood }))
  grille.position.set(0, 1.05, 2.75)
  model.add(grille)
  const tip = new THREE.Mesh(
    new THREE.CylinderGeometry(.16, .18, .23, 16),
    new THREE.MeshBasicMaterial({ color: 0xff7114 }),
  )
  tip.position.set(0, 2.58, -.1)
  model.add(tip)
}

export function beaconMaterial(): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    map: paintTexture(128, 128, ctx => {
      const glow = ctx.createRadialGradient(64, 64, 0, 64, 64, 64)
      glow.addColorStop(0, '#fffbd5')
      glow.addColorStop(.14, '#ffbd16')
      glow.addColorStop(.35, '#ff5d0b8a')
      glow.addColorStop(1, '#ff5d0b00')
      ctx.fillStyle = glow
      ctx.fillRect(0, 0, 128, 128)
    }),
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  })
}
