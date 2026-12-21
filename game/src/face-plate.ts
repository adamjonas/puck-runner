import * as THREE from 'three'

/** How far round the head the photo reaches, in radians from the nose. */
const REACH = 1.15
const EDGE = Math.sin(REACH)

export interface FaceShape {
  /** Size of the opening, seen from the front. */
  width: number
  height: number
  /** How far the nose stands out from the opening. */
  bulge: number
  /** Centre of the opening in the head's own coordinates. */
  y: number
  z: number
}

/** Points round the edge of the opening, for a helmet to frame it with. */
export function faceOutline(shape: FaceShape, grow = 1, steps = 20): [number, number, number][] {
  return Array.from({ length: steps + 1 }, (_, i) => {
    const a = i / steps * Math.PI * 2
    return [Math.cos(a) * shape.width / 2 * grow, shape.y + Math.sin(a) * shape.height / 2 * grow, shape.z]
  })
}

/**
 * A photo of a face, domed over the opening of a helmet. The photo is laid on
 * flat, as the camera took it, so it reads true from the front and wraps round
 * the head from the side. It is not lit: a face has to be recognised at a glance.
 */
export class FacePlate {
  // Clear parts of a cutout are left out, not blended, so nothing needs sorting.
  private readonly material = new THREE.MeshBasicMaterial({ alphaTest: .5 })
  readonly mesh: THREE.Mesh

  constructor(parent: THREE.Object3D, shape: FaceShape) {
    const dome = new THREE.SphereGeometry(1, 28, 10, 0, Math.PI * 2, 0, REACH).rotateX(Math.PI / 2)
    // The photos are square. Use the middle strip that matches the opening.
    const across = Math.min(1, shape.width / shape.height), up = Math.min(1, shape.height / shape.width)
    const { position, uv } = dome.attributes
    for (let i = 0; i < position.count; i++) {
      uv.setXY(i, .5 + position.getX(i) / EDGE * across / 2, .5 + position.getY(i) / EDGE * up / 2)
    }
    this.mesh = new THREE.Mesh(dome, this.material)
    this.mesh.scale.set(shape.width / 2 / EDGE, shape.height / 2 / EDGE, shape.bulge / (1 - Math.cos(REACH)))
    this.mesh.position.set(0, shape.y, shape.z - Math.cos(REACH) * this.mesh.scale.z)
    this.mesh.visible = false
    parent.add(this.mesh)
  }

  get face(): THREE.Texture | null { return this.material.map }

  show(face: THREE.Texture | null): void {
    if (this.material.map === face) return
    // A material compiled without a picture has to be rebuilt to take one.
    if (!this.material.map !== !face) this.material.needsUpdate = true
    this.material.map = face
    this.mesh.visible = !!face
  }

  /** Undo a mirrored body, so nobody's face is back to front. */
  faceForward(mirrored: boolean): void {
    this.mesh.scale.x = Math.abs(this.mesh.scale.x) * (mirrored ? -1 : 1)
  }
}
