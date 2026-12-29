import * as THREE from 'three'
import { DUEL_ART } from './duel-art'
import type { DuelName } from './penalty-duel'
import { faceTextures, goalieHead } from './face-library'
import { faceOutline, FacePlate, type FaceShape } from './face-plate'
import { HockeyModel } from './hockey-model'
import { saveKick } from './penalty-motion'
import { NET, smoothStep, type PenaltySeries } from './penalty-series'
import { groundPlane, shadowTexture } from './rink-art'

const WHITE = 0xf3f8ff, SILVER = 0xaabed2, ICE = 0x58ddff
const RED = 0xf33b0a, RUST = 0xa51a0c, NAVY = 0x091e3c, BLACK = 0x030b16

/** With photos in game/faces/ the cage comes off the mask and a face goes in its place. */
const FACES = faceTextures.length > 0
const FACE: FaceShape = { width: .86, height: .96, bulge: .3, y: -.1, z: .46 }
/**
 * A picture called goalie is a whole head, mask and all. It covers the front of
 * a plain shell. The picture is square, and the head with the room left round
 * it takes up this much of the width.
 */
const HEAD_STRIP = .686
const OWN_HEAD: FaceShape = { width: 2.16 * HEAD_STRIP, height: 2.16, bulge: .7, y: -.05, z: .05 }
// Sample each helmet straight from the player-page cutout. FacePlate uses
// the middle strip of a square, so the source rectangle must be square too.
function playerHelmet(name: DuelName): THREE.Texture {
  const art = DUEL_ART[name]
  const texture = new THREE.TextureLoader().load(art.src)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.repeat.set(art.helmetHeight / art.width, art.helmetHeight / art.height)
  texture.offset.set((art.centerX - art.helmetHeight / 2) / art.width, 1 - texture.repeat.y)
  return texture
}

let helmets: Record<DuelName, THREE.Texture> | undefined

/** Start the texture loads on the menu so the first frame already has a face. */
export function loadDuelHelmets(): Record<DuelName, THREE.Texture> {
  return helmets ??= { Colby: playerHelmet('Colby'), Cora: playerHelmet('Cora') }
}

const uniforms = {
  Colby: { main: 0x098cea, shade: 0x004795, trim: 0x5ee3ff },
  Cora: { main: 0x0eb35d, shade: 0x015d39, trim: 0xffd331 },
  solo: { main: RED, shade: RUST, trim: 0xff6117 },
}
type Uniform = typeof uniforms.solo

function shell(): HockeyModel {
  return new HockeyModel().oval(WHITE, 1.16, 1.26, 1.14, 0, 0, 0).oval(WHITE, 1.19, 1.06, 1.22, 0, .135, .015)
}

function mask(open: boolean): HockeyModel {
  const helmet = new HockeyModel()
    .oval(NAVY, 1.16, 1.26, 1.14, 0, 0, 0)
    .oval(WHITE, 1.19, 1.06, 1.22, 0, .135, .015)
    .block(WHITE, .71, .44, .6, 0, -.46, .27, .15)
    .block(WHITE, .58, .25, .23, 0, -.5, .53, .09)
  if (open) helmet.bend(SILVER, .045, ...faceOutline(FACE))
  else {
    helmet.oval(NAVY, 1.09, .79, .77, 0, -.065, .295)
      .block(NAVY, .11, .6, .1, 0, .392, .57, .04)
      .block(RED, .047, .56, .13, 0, .385, .572, .02)
      .block(BLACK, .87, .33, .22, 0, .022, .587, .1)
  }
  for (const sign of [-1, 1]) {
    helmet
      .block(RED, .117, .393, .12, sign * .358, .39, .45, .04, -sign * .42)
      .oval(NAVY, .084, .13, .065, sign * .204, .42, .525, -sign * .45)
      .oval(BLACK, .056, .099, .04, sign * .064, -.516, .646)
      .block(RED, .086, .185, .068, sign * .182, -.517, .639, .014, -sign * .45)
      .block(WHITE, .18, .7, .29, sign * .476, -.073, .35, .08, -sign * .29)
    if (open) continue
    helmet
      .rod(NAVY, .022, [sign * .112, .222, .608], [sign * .196, .54, .415], 6)
      .oval(NAVY, .063, .082, .04, sign * .30, .30, .54)
      .block(WHITE, .274, .066, .04, sign * .205, .005, .705, .02, sign * .2)
      .oval(ICE, .104, .095, .045, sign * .167, -.002, .742)
      .rod(SILVER, .032, [sign * .5, .19, .6], [sign * .31, -.362, .665])
      .rod(WHITE, .016, [sign * .392, .17, .68], [sign * .227, -.342, .739])
      .rod(SILVER, .019, [sign * .075, .18, .77], [sign * .132, -.36, .76])
  }
  if (!open) {
    for (const [y, width] of [[.19, .52], [-.12, .42], [-.24, .37], [-.36, .31]]) {
      helmet.bend(WHITE, .021, [-width, y, .615], [0, y - .024, .8], [width, y, .615])
    }
  }
  return helmet
}

function jersey(kit: Uniform): HockeyModel {
  const torso = new HockeyModel()
    .block(NAVY, 1.99, 1.04, 1, 0, .08, -.11, .28)
    .block(kit.main, 2.12, 1.88, 1.136, 0, 1, 0, .285)
    .block(kit.shade, 2.11, .28, 1.13, 0, .22, .008, .075)
    .block(NAVY, 2.13, .27, 1.17, 0, .33, .015, .07)
    .block(WHITE, 2.12, .105, 1.15, 0, .5, .012, .035)
    .block(NAVY, 2.53, .64, 1.085, 0, 1.83, -.065, .28)
    .oval(NAVY, 1.19, .52, 1.04, 0, 2.03, .08)
    .patch(WHITE, .579, [-.56, 1.92], [0, 1.45], [.56, 1.92])
    .patch(NAVY, .582, [-.45, 1.93], [0, 1.535], [.45, 1.93])
    .patch(WHITE, .583, [-.53, 1.325], [0, 1.496], [.53, 1.325], [.45, .854], [0, .58], [-.45, .854])
    .patch(NAVY, .59, [-.47, 1.29], [0, 1.45], [.47, 1.29], [.4, .882], [0, .639], [-.4, .882])
  for (const y of [1.165, .958]) {
    torso.patch(y > 1 ? WHITE : ICE, .595, [-.33, y], [0, y + .13], [.33, y], [.33, y - .13], [0, y], [-.33, y - .13])
  }
  for (const side of [-1, 1]) {
    torso.rod(WHITE, .022, [side * .148, 1.77, .611], [-side * .109, 1.6, .61], 6)
      .patch(WHITE, .54, [side * .65, 1.76], [side * 1.18, 1.9], [side * 1.12, 1.777], [side * .74, 1.69])
      .oval(NAVY, .96, .555, 1.13, side * .848, 1.885, -.015, side * -.213)
      .patch(kit.shade, .575, [side * .84, 1.51], [side * .755, .78], [side * .514, 1.08])
      .patch(kit.shade, .575, [side * .84, 1], [side * .8, .565], [side * .515, .634])
      .patch(kit.trim, .573, [side * .125, 1.443], [side * .78, 1.66], [side * .66, 1.543])
  }
  return torso
}

// Long axis from shoulder/elbow to the next joint is local +Y.
function sleeve(forearm: boolean, kit: Uniform): HockeyModel {
  const sleeve = new HockeyModel()
    .block(kit.main, .77, 1.17, .79, 0, .5, 0, .255)
  if (forearm) {
    sleeve.block(WHITE, .8, .21, .81, 0, .48, 0, .07)
      .block(NAVY, .807, .23, .814, 0, .69, 0, .07)
      .block(kit.shade, .74, .28, .725, 0, .908, 0, .095)
  } else {
    sleeve.oval(NAVY, .899, .72, .935, 0, .054, -.02)
      .block(WHITE, .784, .155, .813, 0, .72, 0, .06)
  }
  return sleeve
}

function legPad(sign: number, kit: Uniform): HockeyModel {
  const part = new HockeyModel()
    .block(NAVY, .936, 2.28, .56, 0, 0, -.12, .13)
    .block(WHITE, .952, 2.34, .57, 0, 0, 0, .124)
    .block(SILVER, .875, .63, .105, 0, .798, .254, .045)
    .block(WHITE, .855, .54, .12, 0, .814, .27, .052)
    .block(NAVY, .89, .139, .1, 0, .495, .283, .025)
    .block(kit.main, .85, .1, .075, 0, .379, .282)
    .block(WHITE, .93, .447, .84, 0, -.977, .127, .115)
    .block(BLACK, .78, .179, .776, 0, -1.195, .042, .077)
    .block(SILVER, .585, .077, .73, 0, -1.305, .032, .025)
    .block(SILVER, .066, 1.314, .08, -.39 * sign, -.18, .264, .026)
    .patch(NAVY, .312, [-.34 * sign, .29], [.36 * sign, -.19], [.36 * sign, -.542], [-.34 * sign, -.053])
    .patch(kit.main, .314, [-.34 * sign, -.14], [.36 * sign, -.62], [.36 * sign, -.77], [-.34 * sign, -.29])
    .block(NAVY, .795, .082, .08, 0, -.988, .522, .027)
    .block(SILVER, .115, 1.968, .144, .397 * sign, .172, .256, .049)
    .block(WHITE, .098, 1.902, .13, .399 * sign, .175, .302, .044)
    .block(kit.main, .747, .052, .052, 0, -.889, .533, .014)
    .patch(NAVY, .34, [-.31, .89], [.27, .89], [.13, .72], [-.31, .72])
  for (let i = 0; i < 3; i++) {
    part.block(WHITE, .048, .131, .017, -.212 + i * .106, .805, .352, 0, -.48)
    part.block(SILVER, .099, .024, .021, .392 * sign, .3 - i * .407, .368)
  }
  return part
}

function blocker(kit: Uniform): HockeyModel {
  return new HockeyModel()
    .oval(NAVY, .72, .74, .725, 0, 0, -.16)
    .block(SILVER, 1.04, 1.36, .355, 0, -.025, .174, .108)
    .block(WHITE, .974, 1.275, .178, 0, -.01, .317, .077)
    .patch(NAVY, .41, [-.42, .23], [.41, -.307], [.41, -.561], [-.42, -.017])
    .patch(kit.main, .412, [-.42, .436], [.41, -.103], [.41, -.246], [-.42, .31])
    .block(SILVER, .061, 1.153, .077, -.438, -.019, .377, .024)
    .block(WHITE, .053, 1.142, .09, .409, -.019, .395, .021)
    .block(NAVY, .778, .09, .052, 0, .518, .394, .025)
}

function catcher(kit: Uniform): HockeyModel {
  const glove = new HockeyModel()
    .oval(NAVY, 1.44, 1.38, .693, .044, .108, -.048)
    .oval(SILVER, 1.389, 1.36, .567, .051, .164, .103)
    .oval(NAVY, .967, 1, .272, .132, .245, .297)
    .block(WHITE, 1.002, .478, .556, -.156, -.337, .213, .17)
    .block(kit.main, .86, .105, .084, -.15, -.397, .47, .026)
    .bend(WHITE, .112, [-.411, -.16, .387], [-.454, .34, .305], [-.139, .71, .278],
      [.384, .699, .247], [.69, .254, .26], [.574, -.191, .38], [.394, -.298, .39])
    .oval(WHITE, .437, .97, .38, -.411, .049, .32, .374)
  for (const i of [-1, 1]) {
    for (let j = -2; j <= 2; j++) {
      const a = j * .108, length = Math.sqrt(.42 ** 2 - 2 * a * a) * .707
      glove.rod(SILVER, .014, [.119 + i * (a - length), .249 - a - length, .437],
        [.119 + i * (a + length), .249 - a + length, .437], 5)
    }
  }
  // Cord binding along the lip of the catch pocket.
  for (let i = 0; i < 12; i++) {
    const a = i * .24 - .84
    glove.block(NAVY, .036, .188, .044, .119 + Math.cos(a) * .542, .224 + Math.sin(a) * .535, .378, .01, a - Math.PI / 2)
  }
  return glove
}

const vertical = new THREE.Vector3(0, 1, 0)
const direction = new THREE.Vector3()

function joint(part: THREE.Mesh, from: THREE.Vector3, to: THREE.Vector3): void {
  direction.subVectors(to, from)
  part.position.copy(from)
  part.scale.y = direction.length()
  part.quaternion.setFromUnitVectors(vertical, direction.normalize())
}

export class PenaltyGoalie {
  readonly root = new THREE.Group()
  private readonly cloth = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .8 })
  private readonly gear = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .44, metalness: .1 })
  private readonly chest: THREE.Mesh
  private readonly head: THREE.Mesh
  private readonly portrait: THREE.Texture | null
  private readonly headScale: number
  private readonly face: FacePlate | null
  private readonly sides
  private readonly stick = new HockeyModel()
    .block(WHITE, .29, 1, .1, 0, .5, 0, .033)
    .block(NAVY, .118, 1.82, .146, 0, .91, 0, .02)
    .block(RED, .189, .145, .164, 0, .25, 0)
    .block(WHITE, .163, .12, .168, 0, 1.77, 0, .025)
    .build(this.root, this.gear)
  private readonly blade = new HockeyModel()
    .block(WHITE, 1.84, .29, .165, .858, 0, 0, .082)
    .block(NAVY, .61, .293, .177, 1.5, 0, 0, .08)
    .block(BLACK, .078, .302, .182, 1, 0, 0)
    .build(this.root, this.gear)
  private readonly shadow = groundPlane(7.9, 4.25, shadowTexture(), .032)

  constructor(parent: THREE.Group, opponent?: DuelName) {
    const kit = uniforms[opponent ?? 'solo']
    const portrait = opponent ? loadDuelHelmets()[opponent] : goalieHead
    this.portrait = portrait
    this.chest = jersey(kit).build(this.root, this.cloth)
    this.head = (portrait ? shell() : mask(FACES)).build(this.root, this.gear)
    this.headScale = portrait ? 1.25 : FACES ? 1.35 : 1
    this.face = portrait ? new FacePlate(this.head, OWN_HEAD) : FACES ? new FacePlate(this.head, FACE) : null
    if (portrait) this.face!.show(portrait)
    this.sides = [-1, 1].map(sign => ({
      sign,
      shoulder: new THREE.Vector3(), elbow: new THREE.Vector3(), wrist: new THREE.Vector3(),
      upper: sleeve(false, kit).build(this.root, this.cloth),
      lower: sleeve(true, kit).build(this.root, this.cloth),
      hand: (sign === -1 ? blocker(kit) : catcher(kit)).build(this.root, this.gear),
      pad: legPad(sign, kit).build(this.root, this.gear),
      shadow: groundPlane(2.38, 1.93, shadowTexture(), .038),
      pants: new HockeyModel().block(NAVY, .95, 1.23, .88, 0, 0, 0, .24).build(this.root, this.cloth),
    }))
    this.shadow.material.opacity = .8
    this.root.add(this.shadow)
    for (const side of this.sides) this.root.add(side.shadow)
    parent.add(this.root)
  }

  /** The photo this goalie has for a face, if there are photos. */
  get wearing(): THREE.Texture | null { return this.face?.face ?? null }

  /** A new face for a new series. A goalie with a head of their own keeps it. */
  wear(face: THREE.Texture | null): void {
    this.face?.show(this.portrait ?? face)
  }

  update(series: PenaltySeries, reduced: boolean, puckX: number): void {
    const down = series.crouch
    const reset = series.resetProgress
    const shot = series.shot
    const reaching = shot ? (series.phase === 'flight' ? smoothStep(series.phaseMs / shot.contactMs) : 1 - reset) : 0
    const plant = series.committed * .52 * (1 - reaching - reset)
    const lean = THREE.MathUtils.clamp(series.goalieLean * (reduced ? .35 : 1) + plant, -1, 1)
    const save = series.phase === 'result' && shot && !shot.goal
    const beaten = series.phase === 'result' && shot?.goal
    const t = reduced ? 0 : series.time
    const kick = save && !reduced ? saveKick(series.phaseMs) : 0
    const glance = beaten ? smoothStep((series.phaseMs - 80) / 340) : 0
    const breath = .056 * Math.sin(t * .0046) * (1 - down)
    const shift = .115 * Math.sin(t * .0035) * (1 - down)
    const hips = 1.91 - .985 * down + breath
    const follow = shot ? Math.sign(shot.targetX) * reaching : 0

    this.root.position.set(series.goalieX, 0, NET.goalieZ)
    this.chest.position.set(.18 * lean + shift, hips, -.028 - .092 * kick)
    this.chest.rotation.y = .06 * lean + .14 * follow * glance
    this.chest.rotation.z = -.108 * lean - follow * .052
    this.chest.rotation.x = .065 + .12 * down - .065 * kick
    this.head.position.set(lean * .375 + .11 * follow + shift, hips + 2.79 - .107 * down + .45 * (this.headScale - 1),
      .335 + .244 * down - .161 * kick)
    this.head.scale.setScalar(this.headScale)
    const gaze = (puckX * (1 - reset) - series.goalieX) * .096
    // A whole helmet is a flat cutout. Never let it turn edge on.
    this.head.rotation.y = (this.portrait ? .45 : 1) * THREE.MathUtils.lerp(gaze, 1.04 * follow, glance)
    this.head.rotation.z = -.15 * lean
    this.head.rotation.x = .089 + .18 * (1 - reset) * (save ? smoothStep(series.phaseMs / 148) : glance) - .08 * kick
    this.shadow.scale.x = 1 + .16 * down

    for (const side of this.sides) {
      const { sign, pad, pants, hand, upper, lower, shoulder, elbow, wrist } = side
      // Swing the pads out from the knees. Keep the lower corners in
      // contact with the ice as their projected height changes.
      const angle = .25 + 1.163 * down + .058 * sign * lean
      const slide = .649 - .224 * down + Math.sin(angle) * 1.13
      const step = Math.max(0, Math.sin(.023 * t) * sign * series.goalieLean) * .122 * (1 - down)
      pad.position.set(sign * slide, 1.336 * Math.cos(angle) + .464 * Math.sin(angle) + step, .418)
      pad.rotation.z = sign * angle
      side.shadow.position.set(sign * (slide + .323 * (1 - down)), .038, .523)
      side.shadow.scale.x = 1 + down * .66
      side.shadow.material.opacity = .8 - step * 2
      pants.position.set(sign * (.601 + .144 * down), hips - .162, -.08)
      pants.rotation.z = sign * (.287 + .58 * down)

      const catching = sign > 0
      const extend = Math.max(0, follow * sign) * (1 - .45 * glance)
      const ready = reduced ? 0 : Math.sin(t * .0052 + sign) * (1 - down)
      shoulder.set(sign * 1.014 + .33 * lean + shift, hips + 1.76 - .12 * sign * lean, .062)
      elbow.set(sign * (1.462 + .222 * extend) + .254 * lean + shift, hips + 1.018, .24 - .14 * kick)
      wrist.set(sign * (1.747 + .355 * extend) + .21 * lean + shift,
        hips + (catching ? 1.005 : .579) + breath + .106 * ready, .773 - .055 * kick)
      if (shot) {
        const delta = shot.contactX - shot.finalGoalieX
        if (sign * delta > .52 && shot.goal === false) {
          wrist.x += (delta - wrist.x) * reaching
          wrist.y += (NET.targetY - wrist.y) * reaching
          wrist.z -= .31 * kick
        }
      }
      joint(upper, shoulder, elbow)
      joint(lower, elbow, wrist)
      hand.position.copy(wrist)
      hand.rotation.z = catching ? -.37 + .18 * extend : -.26 - .12 * down
      hand.rotation.y = -.17 * sign + .105 * ready - .23 * sign * kick
      hand.rotation.x = .14 * extend - .25 * kick
      if (!catching) {
        this.blade.position.set(-.855 + lean * .18, .165, 1.15)
        joint(this.stick, this.blade.position, wrist)
      }
    }
  }
}
