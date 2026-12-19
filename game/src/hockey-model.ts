import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

type Point = [number, number, number]

/** Bake the colored pieces of each rigid body into a single mesh. Only the
 * joints need transforms at runtime. Coordinates are local to the joint. */
export class HockeyModel {
  private readonly parts: THREE.BufferGeometry[] = []

  private add(shape: THREE.BufferGeometry, color: number, x: number, y: number, z: number): this {
    const geometry = shape.index ? shape.toNonIndexed() : shape
    geometry.deleteAttribute('uv')
    geometry.translate(x, y, z)
    const tint = new THREE.Color(color)
    const colors = new Float32Array(geometry.attributes.position.count * 3)
    for (let i = 0; i < colors.length; i += 3) tint.toArray(colors, i)
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    this.parts.push(geometry)
    return this
  }

  block(color: number, w: number, h: number, d: number, x: number, y: number, z: number, radius = 0, roll = 0): this {
    const shape = radius ? new RoundedBoxGeometry(w, h, d, 1, radius) : new THREE.BoxGeometry(w, h, d)
    return this.add(shape.rotateZ(roll), color, x, y, z)
  }

  oval(color: number, w: number, h: number, d: number, x: number, y: number, z: number, roll = 0): this {
    const shape = new THREE.SphereGeometry(1, 16, 12).scale(w / 2, h / 2, d / 2)
    return this.add(shape.rotateZ(roll), color, x, y, z)
  }

  rod(color: number, radius: number, start: Point, end: Point, segments = 10): this {
    const length = new THREE.Vector3(...start).distanceTo(new THREE.Vector3(...end))
    return this.span(new THREE.CylinderGeometry(radius, radius, length, segments), color, start, end)
  }

  beam(color: number, width: number, depth: number, start: Point, end: Point): this {
    const length = new THREE.Vector3(...start).distanceTo(new THREE.Vector3(...end))
    return this.span(new RoundedBoxGeometry(width, length, depth, 1, .016), color, start, end)
  }

  private span(shape: THREE.BufferGeometry, color: number, start: Point, end: Point): this {
    const a = new THREE.Vector3(...start), b = new THREE.Vector3(...end)
    const dir = b.clone().sub(a)
    shape.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()))
    const mid = a.lerp(b, .5)
    return this.add(shape, color, mid.x, mid.y, mid.z)
  }

  bend(color: number, radius: number, ...points: Point[]): this {
    const path = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p)))
    const shape = new THREE.TubeGeometry(path, points.length * 3, radius, 8)
    return this.add(shape, color, 0, 0, 0)
  }

  /** Small flat graphics on the fronts of the pads and sweater. */
  patch(color: number, z: number, ...xy: [number, number][]): this {
    const shape = new THREE.Shape(xy.map(([x, y]) => new THREE.Vector2(x, y)))
    return this.add(new THREE.ShapeGeometry(shape), color, 0, 0, z)
  }

  build(parent: THREE.Object3D, material: THREE.Material): THREE.Mesh {
    const mesh = new THREE.Mesh(mergeGeometries(this.parts)!, material)
    this.parts.length = 0
    parent.add(mesh)
    return mesh
  }
}
