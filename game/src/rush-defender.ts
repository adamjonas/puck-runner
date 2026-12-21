import * as THREE from 'three'
import { faceTextures } from './face-library'
import { faceOutline, FacePlate, type FaceShape } from './face-plate'
import { HockeyModel } from './hockey-model'
import { groundPlane, shadowTexture } from './rink-art'

const RED = 0xe91931, DARK = 0x860e2b, NAVY = 0x0c1c38, BLACK = 0x030914
const WHITE = 0xf5faff, SILVER = 0x92afcb, ICE = 0x35dffd

/** With photos in game/faces/ the visor and cage come off and a face goes in their place. */
const FACES = faceTextures.length > 0
const FACE: FaceShape = { width: 1, height: 1.1, bulge: .36, y: -.26, z: .3 }
/** A bigger head, so the face can be told from the couch. */
const HEAD = FACES ? 1.35 : 1

function helmet(open: boolean) {
  const model = new HockeyModel()
    .oval(open ? NAVY : 0xb76135, 1.02, 1.21, .965, 0, -.05, .09)
    .oval(NAVY, 1.25, 1.08, 1.29, 0, .238, -.05)
    .block(NAVY, 1.213, .301, 1.19, 0, .318, .073, .132)
    .block(RED, .52, .095, .103, 0, .354, .63, .03)
    .block(WHITE, .354, .046, .103, 0, .346, .641)
  if (open) model.bend(SILVER, .04, ...faceOutline(FACE))
  else {
    model.block(0x582737, .77, .56, .55, 0, -.325, .236, .19)
      .block(0xd78250, .56, .194, .24, 0, -.28, .387, .08)
      .block(BLACK, .37, .081, .07, 0, -.286, .517, .021)
      .block(BLACK, 1.085, .387, .372, 0, .041, .397, .148)
      .block(0x065380, 1.034, .274, .212, 0, .032, .501, .095)
  }
  for (const s of [-1, 1]) {
    model.block(0x234060, .13, .225, .682, s * .157, .666, -.036, .065)
      .block(NAVY, .222, .526, .47, s * .495, -.065, -.035, .092)
    if (open) continue
    model.rod(ICE, .028, [s * .039, -.04, .609], [s * .44, .071, .59])
      .block(WHITE, .176, .039, .03, s * .205, .012, .622, .01, s * .29)
      .rod(SILVER, .027, [s * .517, .129, .452], [s * .299, -.533, .483])
      .rod(NAVY, .055, [s * .55, -.09, .22], [s * .245, -.551, .385])
      .oval(SILVER, .088, .088, .066, s * .506, .143, .481)
  }
  if (!open) {
    for (const y of [-.18, -.321, -.469]) {
      const width = .42 + (y + .2) * .413
      model.bend(SILVER, .018, [-width, y, .472], [0, y - .026, .637], [width, y, .472])
    }
  }
  return model
}

function sweater() {
  const model = new HockeyModel()
    .block(NAVY, 1.81, .962, 1.09, 0, .035, -.1, .25)
    .block(RED, 1.97, 1.69, 1.106, 0, 1.03, 0, .27)
    .block(DARK, 2.06, .495, 1.114, 0, .276, -.021, .105)
    .block(NAVY, 2.083, .229, 1.154, 0, .352, -.016, .073)
    .block(WHITE, 2.028, .092, 1.155, 0, .525, -.016, .033)
    .block(RED, 2.359, .766, 1.19, 0, 1.606, -.015, .286)
    .oval(NAVY, 1.22, .676, 1.04, 0, 1.934, .04)
    .patch(WHITE, .604, [-.54, 1.935], [0, 1.518], [.54, 1.935])
    .patch(NAVY, .61, [-.405, 1.948], [0, 1.613], [.405, 1.948])
    .patch(WHITE, .616, [-.545, 1.441], [0, 1.563], [.545, 1.441], [.49, .935], [0, .614], [-.49, .935])
    .patch(NAVY, .621, [-.473, 1.382], [0, 1.484], [.473, 1.382], [.41, .977], [0, .701], [-.41, .977])
  for (const s of [-1, 1]) {
    model.oval(NAVY, .99, .51, 1.104, .844 * s, 1.847, -.024, -.27 * s)
      .patch(DARK, .557, [.91 * s, 1.236], [.803 * s, .647], [.545 * s, .905])
      .patch(WHITE, .627, [-.334 * s, 1.351], [-.121 * s, 1.351], [.315 * s, .943], [.107 * s, .914])
      .rod(WHITE, .018, [s * .155, 1.81, .627], [-s * .128, 1.68, .627], 6)
  }
  return model
}

function skate() {
  return new HockeyModel()
    .block(NAVY, .602, .54, .91, 0, .407, -.053, .124)
    .block(BLACK, .655, .349, 1.166, 0, .344, .118, .103)
    .block(WHITE, .576, .115, 1.093, 0, .174, .094, .052)
    .block(SILVER, .088, .141, 1.21, 0, .078, .096, .037)
    .block(RED, .51, .08, .087, 0, .348, .686, .027)
    .block(WHITE, .322, .062, .102, 0, .558, .401)
    .block(WHITE, .314, .052, .112, 0, .474, .494)
}

// All joint segments point along local Y. Solve the hands on the shaft first,
// then span the elbows and shoulders so the gloves never drift off the stick.
const up = new THREE.Vector3(0, 1, 0)
const axis = new THREE.Vector3()
function span(mesh: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3) {
  mesh.position.copy(a)
  mesh.scale.y = axis.subVectors(b, a).length()
  mesh.quaternion.setFromUnitVectors(up, axis.normalize())
}

export class RushDefender {
  readonly root = new THREE.Group()
  private readonly material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .62 })
  private readonly jersey = sweater().build(this.root, this.material)
  private readonly head = helmet(FACES).build(this.root, this.material)
  private readonly face = FACES ? new FacePlate(this.head, FACE) : null
  private readonly shadow = groundPlane(6, 4.1, shadowTexture(), .033)
  private readonly shaft = new HockeyModel()
    .block(BLACK, .142, 1.16, .154, 0, .42, 0, .021)
    .block(0xd42c33, .156, .163, .161, 0, .678, 0)
    .block(WHITE, .161, .086, .173, 0, -.087, 0)
    .block(WHITE, .161, .032, .173, 0, .802, 0)
    .build(this.root, this.material)
  private readonly blade = new HockeyModel()
    .block(BLACK, 1.857, .245, .14, -.81, 0, .018, .061)
    .block(WHITE, 1.26, .254, .163, -1.182, 0, .036, .077)
    .block(SILVER, .069, .249, .176, -.727, 0, .036, 0, -.21)
    .block(SILVER, .069, .249, .176, -1.516, 0, .036, 0, -.21)
    .build(this.root, this.material)
  private readonly limbs = [-1, 1].map(side => {
    const part = (model: HockeyModel) => model.build(this.root, this.material)
    return {
      side, shoulder: new THREE.Vector3(), elbow: new THREE.Vector3(), hip: new THREE.Vector3(),
      knee: new THREE.Vector3(), ankle: new THREE.Vector3(),
      upper: part(new HockeyModel().block(RED, .752, 1.18, .763, 0, .49, 0, .213)
        .block(WHITE, .776, .154, .783, 0, .41, 0, .046)
        .block(NAVY, .78, .218, .792, 0, .579, 0, .056)),
      forearm: part(new HockeyModel().block(RED, .633, 1.19, .646, 0, .5, 0, .168)
        .block(DARK, .668, .177, .671, 0, .77, 0, .05)),
      glove: part(new HockeyModel().block(NAVY, .636, .608, .642, 0, 0, 0, .127)
        .block(RED, .628, .117, .664, 0, .156, 0, .034)
        .block(WHITE, .463, .047, .12, 0, .166, .288)
        .block(0x1c3553, .497, .18, .193, 0, -.103, .27, .061)),
      thigh: part(new HockeyModel().block(NAVY, .84, 1.336, .861, 0, .515, 0, .226)
        .block(0x192e51, .86, .151, .874, 0, .807, 0, .043)),
      shin: part(new HockeyModel().block(RED, .626, 1.218, .704, 0, .535, 0, .15)
        .block(WHITE, .644, .302, .717, 0, .456, 0, .062)
        .block(NAVY, .661, .146, .731, 0, .461, 0, .037)),
      skate: part(skate()),
    }
  })
  private readonly grip = new THREE.Vector3()

  constructor(parent: THREE.Group) {
    this.root.add(this.shadow)
    parent.add(this.root)
  }

  /** The photo this skater has for a face, if there are photos. */
  get wearing(): THREE.Texture | null { return this.face?.face ?? null }

  wear(face: THREE.Texture | null): void {
    this.face?.show(face)
  }

  pose(time: number, progress: number, retreat: number, reduced: boolean): void {
    // The rink mirrors the whole skater to swap the stick hand.
    this.face?.faceForward(this.root.scale.x < 0)
    const stride = reduced ? 0 : Math.sin(time / 133) * (1 - progress ** 5)
    const check = THREE.MathUtils.smoothstep(progress, .72, 1) * (1 - retreat)
    const weight = .21 * stride
    const belt = 2.36 + .085 * stride ** 2 - .29 * check
    this.jersey.position.set(weight, belt, -.213)
    this.jersey.rotation.set(.307 + .147 * check, -.137 + .11 * stride, -.11 * stride)
    this.head.position.set(1.75 * weight, belt + 2.346 - .154 * check + .5 * (HEAD - 1), .56 + .286 * check)
    this.head.scale.setScalar(HEAD)
    this.head.rotation.set(.094 + .097 * check, -.21 * this.root.rotation.y, -.14 * stride)
    this.grip.set(-1.16 + weight, belt + .605, 1.054 + .45 * check)
    this.blade.position.set(1.42 + .28 * stride - .52 * check, .14 + .14 * retreat, 2.18 + .692 * check)
    span(this.shaft, this.grip, this.blade.position)
    for (const limb of this.limbs) {
      const { side, hip, knee, ankle, shoulder, elbow, glove } = limb
      const push = Math.max(0, stride * side)
      hip.set(weight + .48 * side, belt, -.11)
      knee.set(weight + side * (.788 + .313 * push), belt - .885, .44 - .475 * push)
      limb.skate.position.set(side * (1.037 + .674 * push), .16 * push, -.14 - .579 * push)
      limb.skate.rotation.y = side * (.204 + .61 * push)
      ankle.copy(limb.skate.position)
      ankle.y += .57
      span(limb.thigh, hip, knee)
      span(limb.shin, knee, ankle)
      shoulder.set(1.45 * weight + side * 1.015, belt + 1.564 - side * weight, .253)
      elbow.set(weight + side * (1.45 - .19 * check), belt + .516 - side * .265, .631 + .356 * check)
      glove.position.copy(this.grip).lerp(this.blade.position, side > 0 ? .388 : 0)
      glove.rotation.z = side * .431
      span(limb.upper, shoulder, elbow)
      span(limb.forearm, elbow, glove.position)
    }
  }
}
