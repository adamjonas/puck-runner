import Foundation
#if canImport(CoreGraphics)
import CoreGraphics
#endif

var checks = 0
func check(_ condition: @autoclosure () -> Bool, _ message: String) {
    checks += 1
    if !condition() { fatalError("FAIL: \(message)") }
}
func acquired(_ image: Image, mode: BallTrackingCore.Mode = .brightBall) -> BallTrackingCore.Detection? {
    var core = BallTrackingCore(); core.mode = mode
    check(image.detect(&core, 1) == nil, "acquisition requires confirmation")
    return image.detect(&core, 1 + 1.0 / 60)
}

var small = Image(); small.ellipse(162, 90, 4, 4)
let smallResult = acquired(small)
check(smallResult != nil, "small ball detected")
check(smallResult!.confidence > 0.6, "small-ball confidence independent of frame coverage")
check(abs(smallResult!.position.x - 162.0 / 320) < 0.01, "centroid accurate across cell boundaries")
var dim = Image(); dim.ellipse(100, 90, 9, 9, (60, 72, 15))
check(acquired(dim) != nil, "dim ball survives without old RGB floor")
var clutter = Image(); clutter.ellipse(100, 90, 8, 8); clutter.ellipse(250, 90, 8, 70)
check(abs(acquired(clutter)!.position.x - 100.0 / 320) < 0.02, "long colored background rejected")
var blur = Image(); blur.ellipse(120, 80, 17, 6)
check(acquired(blur) != nil, "moderate motion blur accepted")
var edge = Image(); edge.ellipse(2, 90, 7, 7)
check(acquired(edge) != nil, "partially clipped ball accepted")
var puck = Image(); puck.ellipse(120, 80, 17, 10, (30, 30, 30))
check(acquired(puck, mode: .darkPuck) != nil, "large dark puck accepted beyond old 140-sample limit")
var dark = Image(); dark.pixels = dark.pixels.map { _ in 40 }
check(acquired(dark, mode: .darkPuck) == nil, "dark background rejected")
var ambiguous = Image(); ambiguous.ellipse(70, 90, 9, 9); ambiguous.ellipse(250, 90, 9, 9)
check(acquired(ambiguous) == nil, "ambiguous acquisition withheld")
var selected = BallTrackingCore()
ambiguous.select(&selected, 70.0 / 320, 0.5)
_ = ambiguous.detect(&selected, 1)
check(ambiguous.detect(&selected, 1.02)!.position.x < 0.3, "tap resolves ambiguous objects")
var orange = Image(); orange.ellipse(120, 80, 9, 9, (240, 85, 25))
check(acquired(orange) == nil, "orange needs explicit color selection")
orange.select(&selected, 120.0 / 320, 80.0 / 180)
_ = orange.detect(&selected, 2)
check(orange.detect(&selected, 2.02) != nil, "selected orange ball detected")
var red = Image(); red.ellipse(120, 80, 9, 9, (240, 25, 35))
red.select(&selected, 120.0 / 320, 80.0 / 180)
_ = red.detect(&selected, 3)
check(red.detect(&selected, 3.02) != nil, "red hue wraps around zero")

var moving = BallTrackingCore()
var detections = 0
let start = Date()
for i in 0..<120 {
    var frame = Image()
    let x = 160 + Int(80 * sin(Double(i) * .pi / 20))
    frame.ellipse(x, 90, 8, 8)
    // A separate, equally colored distractor must not pull the centroid away.
    if i > 2 { frame.ellipse(300, 150, 10, 10) }
    if let result = frame.detect(&moving, 10 + Double(i) / 60) {
        detections += 1
        check(abs(result.position.x - Double(x) / 320) < 0.015, "fast reversal preserves identity at frame \(i)")
    }
}
check(detections >= 118, "tracks rapid stickhandling without dropouts")
let blank = Image()
check(blank.detect(&moving, 12.01) == nil, "occlusion never fabricates confident input")
var reappear = Image(); reappear.ellipse(40, 80, 8, 8)
check(reappear.detect(&moving, 12.5) == nil, "reacquisition confirms first frame")
check(reappear.detect(&moving, 12.52) != nil, "full-frame reacquisition after prolonged occlusion")
var filter = OneEuroFilterState(value: 0.5, timestamp: 0)
let response = filter.filter(value: 0.7, timestamp: 1.0 / 60)
check(response > 0.68, "first detected frame follows a fast cut")
let reversed = filter.filter(value: 0.48, timestamp: 2.0 / 60)
check(abs(reversed - 0.48) < 0.02, "reversals have less than 2% trailing error on the first frame")
var stillFilter = OneEuroFilterState(value: 0.5, timestamp: 0)
check(abs(stillFilter.filter(value: 0.503, timestamp: 1.0 / 60) - 0.5) < 0.001, "stationary noise stays smoothed")
check(filter.filter(value: 0.1, timestamp: 1) == 0.1, "smoothing resets across long gaps")
print("PASS: \(checks) tracking checks; moving sequence \(detections)/120 detections; \(String(format: "%.3f", Date().timeIntervalSince(start)))s including fixture generation")

var cameraFrame = Image(width: 720, height: 1280)
cameraFrame.ellipse(360, 640, 16, 16)
var cameraCore = BallTrackingCore()
_ = cameraFrame.detect(&cameraCore, 20)
check(cameraFrame.detect(&cameraCore, 20.02) != nil, "portrait 720p camera frame")
let benchmarkStart = Date()
for i in 0..<180 { check(cameraFrame.detect(&cameraCore, 21 + Double(i) / 60) != nil || i == 0, "720p sustained tracking") }
print("PASS: \(checks) total checks; 720p detector mean \(String(format: "%.2f", Date().timeIntervalSince(benchmarkStart) * 1000 / 180)) ms/frame on this Mac (not an iPhone benchmark)")

/// A core that has found `image`'s ball and is following it.
func following(_ image: Image, mode: BallTrackingCore.Mode = .brightBall) -> BallTrackingCore {
    var core = BallTrackingCore(); core.mode = mode
    _ = image.detect(&core, 1)
    check(image.detect(&core, 1 + 1.0 / 60) != nil, "the fixture ball is found")
    return core
}
let tick = 1.0 / 60

// Once the ball is found, each frame reads only the window it can have reached.
var follower = following(cameraFrame)
check(follower.cellsScanned == follower.gridCells, "finding the ball reads the whole grid")
check(cameraFrame.detect(&follower, 1 + 2 * tick) != nil, "the ball is followed")
check(follower.cellsScanned * 4 < follower.gridCells,
      "following reads a window: \(follower.cellsScanned) of \(follower.gridCells) cells")
var halfLit = cameraFrame
halfLit.rect(0, 900, 720, 1280, (40, 40, 40))
check(halfLit.detect(&follower, 1 + 3 * tick) != nil, "still followed")
check(abs(follower.sceneBrightness - (900 * 220 + 380 * 40) / 1280.0 / 255) < 0.03,
      "light is measured over the whole playing area, not the window: \(follower.sceneBrightness)")
var twin = cameraFrame
twin.ellipse(360, 200, 16, 16)
check(abs(twin.detect(&follower, 1 + 4 * tick)!.position.y - 0.5) < 0.01, "a second ball elsewhere does not distract")
check(Image(width: 720, height: 1280).detect(&follower, 1 + 5 * tick) == nil, "a hidden ball is not invented")
check(follower.cellsScanned * 4 < follower.gridCells, "and nothing outside the window could be it, so it is not read")
var jumped = Image(width: 720, height: 1280); jumped.ellipse(360, 1000, 16, 16)
check(jumped.detect(&follower, 1 + 6 * tick) == nil, "a ball too far away to be the same one is not accepted")
var returned = Image(width: 720, height: 1280); returned.ellipse(380, 650, 16, 16)
check(returned.detect(&follower, 1 + 7 * tick) != nil, "two hidden frames need no second look")

// The grid reads one pixel in four at 720p. The reported centre must not move in grid steps.
// A small, distant ball is only three or four cells across.
var distant = Image(width: 720, height: 1280); distant.ellipse(360, 640, 6, 6)
var glide = following(distant)
for i in 1...12 {
    var frame = Image(width: 720, height: 1280)
    frame.ellipse(360 + i, 640 + i / 2, 6, 6)
    let found = frame.detect(&glide, 1 + Double(i + 1) * tick)!.position
    let offX = found.x * 720 - Double(360 + i), offY = found.y * 1280 - Double(640 + i / 2)
    check(abs(offX) < 0.5 && abs(offY) < 0.5, "a slow ball is placed to within half a pixel, off by \(offX), \(offY)")
}

// The search is centred on where the ball's speed says it will be. Through a
// turn the old speed must not be averaged in, or the centre lags a frame behind.
var turner = BallTrackingCore()
for i in 0..<8 {
    var frame = Image(width: 180, height: 320); frame.ellipse(90, 60 + 16 * i, 6, 6)
    _ = frame.detect(&turner, 1 + Double(i) * tick)
}
check(turner.velocity.y > 2.5, "speed is learned while the ball runs one way: \(turner.velocity.y)")
// A fast reversal behind a stick invalidates the forward prediction.
var occludedTurn = turner
let emptyIce = Image(width: 180, height: 320)
for i in 8...9 {
    check(emptyIce.detect(&occludedTurn, 1 + Double(i) * tick) == nil, "the hidden ball is never invented")
}
var reversedBall = emptyIce
reversedBall.ellipse(90, 124, 6, 6)
let foundTurn = reversedBall.detect(&occludedTurn, 1 + 10 * tick)
check(abs((foundTurn?.position.y ?? 0) - 124.0 / 320) < 0.01, "find the reversal on the first visible frame")
var turned = Image(width: 180, height: 320); turned.ellipse(90, 60 + 16 * 6, 6, 6)
check(turned.detect(&turner, 1 + 8 * tick) != nil, "the ball is followed through the turn")
check(turner.velocity.y < -1, "after a turn the speed estimate already points the new way: \(turner.velocity.y)")

// A wide object that only partly fits the window is judged whole.
var bar = cameraFrame
bar.rect(0, 700, 720, 716, (180, 210, 30))
var beside = following(cameraFrame)
check(abs(bar.detect(&beside, 1 + 2 * tick)!.position.y - 0.5) < 0.005, "a long line nearby is not taken for the ball")
check(beside.cellsScanned >= beside.gridCells, "the whole grid was read to see how long it is")

// Motion blur: a followed ball may smear into a pale streak. Nothing is acquired from one.
var round = Image(); round.ellipse(120, 80, 8, 8)
var streak = Image(); streak.ellipse(120, 80, 24, 6)
check(acquired(streak) == nil, "a long streak is not taken for a ball while searching")
var chaser = following(round)
check(streak.detect(&chaser, 1 + 2 * tick)?.stretched == true, "a followed ball may smear into a streak")
var pale = Image(); pale.ellipse(120, 80, 20, 7, (208, 217, 163))
check(acquired(pale) == nil, "a washed-out smear is not taken for a ball while searching")
chaser = following(round)
check(pale.detect(&chaser, 1 + 2 * tick) != nil, "a followed ball may wash out as it smears")
var shaded = Image(); shaded.ellipse(120, 80, 8, 8, (31, 36, 5))
check(acquired(shaded) == nil, "a ball in deep shadow is not acquired")
chaser = following(round)
check(shaded.detect(&chaser, 1 + 2 * tick) != nil, "a followed ball may pass through deep shadow")

// A stick blade across the ball leaves two pieces. They are one ball.
var bladed = Image(); bladed.ellipse(120, 80, 9, 9); bladed.rect(118, 60, 123, 100, (40, 40, 40))
chaser = following({ var whole = Image(); whole.ellipse(120, 80, 9, 9); return whole }())
let behindBlade = bladed.detect(&chaser, 1 + 2 * tick)
check(behindBlade != nil && abs(behindBlade!.position.x - 120.0 / 320) < 0.006,
      "a ball split by the stick is still centred on the ball: \(String(describing: behindBlade?.position.x))")
var sliver = Image(); sliver.ellipse(120, 80, 9, 9); sliver.rect(113, 60, 132, 100, (40, 40, 40))
check(sliver.detect(&chaser, 1 + 3 * tick) == nil, "a sliver of the ball is not reported as the ball")
var specked = Image(); specked.ellipse(120, 80, 9, 9); specked.rect(133, 78, 137, 82, (180, 210, 30))
chaser = following({ var whole = Image(); whole.ellipse(120, 80, 9, 9); return whole }())
for i in 2...5 {
    let beside = specked.detect(&chaser, 1 + Double(i) * tick)
    check(beside != nil && abs(beside!.position.x - 120.0 / 320) < 0.0015,
          "a speck of the same colour beside the ball is not taken for part of it: \(String(describing: beside?.position.x))")
}
var neighbours = Image(); neighbours.ellipse(120, 80, 9, 9); neighbours.ellipse(143, 80, 9, 9)
chaser = following({ var whole = Image(); whole.ellipse(120, 80, 9, 9); return whole }())
check(abs(neighbours.detect(&chaser, 1 + 2 * tick)!.position.x - 120.0 / 320) < 0.006,
      "a second ball rolling up beside the first is not joined to it")

// Back from behind a skate where it vanished: no second look. Anything else waits a frame.
var hiding = following(round)
check(Image().detect(&hiding, 1.1) == nil, "hidden")
check(round.detect(&hiding, 1.6) != nil, "a ball back where it vanished is trusted at once")
check(Image().detect(&hiding, 1.7) == nil, "hidden again")
var bigger = Image(); bigger.ellipse(120, 80, 16, 16)
check(bigger.detect(&hiding, 2.2) == nil, "something larger in the same place is confirmed first")
check(bigger.detect(&hiding, 2.2 + tick) != nil, "and accepted on its second frame")
check(Image().detect(&hiding, 2.3) == nil, "hidden a third time")
check(bigger.detect(&hiding, 3.5) == nil, "a return after a long absence is confirmed first")

// A tap on the edge of an orange ball also covers floor. The floor must not tint the colour.
var rink = Image(floor: (40, 80, 200)); rink.ellipse(120, 80, 9, 9, (240, 85, 25))
var tapped = BallTrackingCore()
rink.select(&tapped, 127.0 / 319, 80.0 / 179)
check(abs((tapped.targetHue ?? -100) - 17) < 4, "an off-centre tap reads the ball's hue, got \(String(describing: tapped.targetHue))")
_ = rink.detect(&tapped, 1)
check(rink.detect(&tapped, 1 + tick) != nil, "and the ball is found from it")

// The camera's own YCbCr layout gives the same answers as BGRA.
for (matrix, videoRange) in [(PixelFrame.Matrix.bt601, false), (.bt601, true), (.bt709, true), (.bt709, false)] {
    let name = "\(matrix) \(videoRange ? "video" : "full") range"
    var swatches = Image(width: 16, height: 2)
    let colours: [(UInt8, UInt8, UInt8)] = [(180, 210, 30), (240, 85, 25), (240, 25, 35), (30, 30, 30),
                                             (220, 220, 220), (40, 80, 200), (60, 72, 15), (255, 255, 255)]
    for (i, colour) in colours.enumerated() { swatches.rect(i * 2, 0, i * 2 + 2, 2, colour) }
    PlanarImage(swatches, matrix: matrix, videoRange: videoRange).frame { frame in
        for (i, colour) in colours.enumerated() {
            let got = frame.rgb(i * 2, 0)
            check(abs(got.r - Int(colour.0)) <= 3 && abs(got.g - Int(colour.1)) <= 3 && abs(got.b - Int(colour.2)) <= 3,
                  "\(name): \(colour) reads back as \(got)")
        }
        check(abs(frame.light(8, 0) - 220) <= 2 && abs(frame.light(6, 0) - 30) <= 2, "\(name): grey levels read the same")
        check(abs(frame.light(10, 0) - 200) <= 3, "\(name): a colour is as light as its brightest channel, got \(frame.light(10, 0))")
    }

    var odd = Image(width: 181, height: 321); odd.ellipse(90, 160, 7, 7)
    var bgraCore = BallTrackingCore(), planarCore = BallTrackingCore()
    let planar = PlanarImage(odd, matrix: matrix, videoRange: videoRange)
    _ = odd.detect(&bgraCore, 1); _ = planar.detect(&planarCore, 1)
    let a = odd.detect(&bgraCore, 1 + tick), b = planar.detect(&planarCore, 1 + tick)
    check(a != nil && b != nil && hypot(a!.position.x - b!.position.x, a!.position.y - b!.position.y) < 0.004,
          "\(name): the ball is found in the same place")
    check(abs(bgraCore.sceneBrightness - planarCore.sceneBrightness) < 0.02, "\(name): the same light level")

    var orangeCore = BallTrackingCore()
    let planarRink = PlanarImage(rink, matrix: matrix, videoRange: videoRange)
    planarRink.select(&orangeCore, 122.0 / 319, 80.0 / 179)
    check(abs((orangeCore.targetHue ?? -100) - 17) < 5, "\(name): a tapped colour reads the same hue")
    _ = planarRink.detect(&orangeCore, 1)
    check(planarRink.detect(&orangeCore, 1 + tick) != nil, "\(name): a selected colour is found")

    var puckCore = BallTrackingCore(); puckCore.mode = .darkPuck
    let planarPuck = PlanarImage(puck, matrix: matrix, videoRange: videoRange)
    _ = planarPuck.detect(&puckCore, 1)
    check(planarPuck.detect(&puckCore, 1 + tick) != nil, "\(name): a dark puck is found")
    // A dark blue face-off dot is dim to the eye but it is not black. It is no puck in BGRA, so not here either.
    var dot = Image(); dot.ellipse(120, 80, 12, 12, (20, 30, 120))
    check(acquired(dot, mode: .darkPuck) == nil, "a dark blue dot is not a puck")
    var dotCore = BallTrackingCore(); dotCore.mode = .darkPuck
    let planarDot = PlanarImage(dot, matrix: matrix, videoRange: videoRange)
    _ = planarDot.detect(&dotCore, 1)
    check(planarDot.detect(&dotCore, 1 + tick) == nil, "\(name): a dark blue dot is not a puck")
    var floor = Image(floor: (150, 100, 60))
    floor.ellipse(40, 40, 6, 6)
    var floorCore = BallTrackingCore(), planarFloorCore = BallTrackingCore()
    _ = floor.detect(&floorCore, 1)
    _ = PlanarImage(floor, matrix: matrix, videoRange: videoRange).detect(&planarFloorCore, 1)
    check(abs(floorCore.sceneBrightness - planarFloorCore.sceneBrightness) < 0.02,
          "\(name): a wooden floor reads as light as it does in BGRA: \(floorCore.sceneBrightness) and \(planarFloorCore.sceneBrightness)")
}
check(PixelFrame(bgra: [UInt8](repeating: 0, count: 16), width: 4, height: 1, bytesPerRow: 12) == nil, "a row too short for its pixels is refused")

// What following costs next to finding, on the camera's layout.
let planarCamera = PlanarImage(cameraFrame, matrix: .bt709, videoRange: true)
var timed = BallTrackingCore()
let findStart = Date()
for i in 0..<60 { timed.reset(); _ = planarCamera.detect(&timed, 50 + Double(i)) }
let findMs = Date().timeIntervalSince(findStart) * 1000 / 60
_ = planarCamera.detect(&timed, 200); _ = planarCamera.detect(&timed, 200 + tick)
let followStart = Date()
for i in 0..<600 { check(planarCamera.detect(&timed, 200 + Double(i + 2) * tick) != nil, "followed throughout") }
let followMs = Date().timeIntervalSince(followStart) * 1000 / 600
print("PASS: \(checks) total checks; 720p YCbCr: finding \(String(format: "%.3f", findMs)) ms/frame, following \(String(format: "%.3f", followMs)) ms/frame on this Mac")

let trapezoid = PlayingSurface(corners: [CGPoint(x: 0.3, y: 0.15), CGPoint(x: 0.7, y: 0.15), CGPoint(x: 0.9, y: 0.9), CGPoint(x: 0.1, y: 0.9)])!
let front = PlayingSurface.facingPlayer
check(front.normalized(CGPoint(x: 0.2, y: 0.65)).x > 0.79, "front camera sees player right on image left")
check(abs(front.preview(CGPoint(x: 0.8, y: 0.65)).x - 0.2) < 1e-8, "reticle stays on camera image")
for x in stride(from: 0.0, through: 1.0, by: 0.1) {
    for y in stride(from: 0.0, through: 1.0, by: 0.1) {
        let p = CGPoint(x: x, y: y)
        let preview = trapezoid.preview(p)
        let restored = trapezoid.normalized(preview)
        check(abs(restored.x - x) < 1e-8 && abs(restored.y - y) < 1e-8, "perspective round trip")
        check(trapezoid.contains(preview), "mapped playing area is contained")
    }
}
check(abs(trapezoid.normalized(CGPoint(x: 0.5, y: 0.4)).x - 0.5) < 1e-8, "centerline stays centered with perspective")
check(!trapezoid.contains(CGPoint(x: 0, y: 0)), "outside surface excluded")
check(PlayingSurface(corners: [CGPoint(x: 0, y: 0), CGPoint(x: 1, y: 1), CGPoint(x: 1, y: 0), CGPoint(x: 0, y: 1)]) == nil, "crossed corners rejected")
check(PlayingSurface(corners: [CGPoint(x: 0, y: 0), CGPoint(x: 0.1, y: 0), CGPoint(x: 0.1, y: 0.1), CGPoint(x: 0, y: 0.1)]) == nil, "tiny area rejected")
check(PlayingSurface(corners: [CGPoint(x: CGFloat.nan, y: 0)]) == nil, "invalid corners rejected")

// A player's corners may be tapped by row, by column, or in either winding.
func checkTapOrders(_ taps: [CGPoint], remaining: [CGPoint]) {
    if !remaining.isEmpty {
        for i in remaining.indices {
            var rest = remaining
            let next = rest.remove(at: i)
            checkTapOrders(taps + [next], remaining: rest)
        }
        return
    }
    var draft = PlayingAreaDraft()
    taps.forEach { draft.place($0) }
    check(draft.issue == nil && draft.outline == trapezoid.corners, "all tap orders form the same outline")
    check(draft.surface == nil, "wait for the player's side")
    let size = CGSize(width: 520, height: 300)
    let p = trapezoid.preview(CGPoint(x: 0.2, y: 0.65))
    let expected = [CGPoint(x: 0.8, y: 0.65), CGPoint(x: 0.35, y: 0.8),
                    CGPoint(x: 0.2, y: 0.35), CGPoint(x: 0.65, y: 0.2)]
    for i in 0..<4 {
        let a = draft.outline[i], b = draft.outline[(i + 1) % 4]
        let tap = CGPoint(x: (a.x + b.x) * size.width / 2, y: (a.y + b.y) * size.height / 2)
        check(draft.edge(at: tap, size: size) == i, "select the edge next to the player's feet")
        draft.chooseEdge(i)
        let area = draft.surface!
        let actual = area.normalized(p)
        check(hypot(actual.x - expected[i].x, actual.y - expected[i].y) < 1e-8, "player-relative axes")
        let back = area.preview(expected[i])
        check(hypot(back.x - p.x, back.y - p.y) < 1e-8, "player guides project into the camera")
        check(abs(area.normalized(a).y) < 1e-8 && abs(area.normalized(b).y) < 1e-8, "pull back toward either foot")
        draft.flipSides()
        let flipped = draft.surface!.normalized(p)
        check(abs(flipped.x + actual.x - 1) < 1e-8 && abs(flipped.y - actual.y) < 1e-8, "swap only left and right")
        draft.flipSides()
    }
    draft.undo()
    check(draft.points == taps.dropLast() && draft.playerEdge == nil && draft.surface == nil, "undo follows tap order")
}
checkTapOrders([], remaining: trapezoid.corners)
var editing = PlayingAreaDraft(PlayingSurface(corners: trapezoid.corners, playerEdge: 2))
check(editing.handle(at: CGPoint(x: 152, y: 48), size: CGSize(width: 500, height: 300)) == 0, "corner grab radius in points")
editing.move(0, to: CGPoint(x: 0.69, y: 0.15))
check(editing.issue == .tooClose && editing.surface == nil && editing.points.count == 4, "invalid draft can be corrected in place")
editing.move(0, to: CGPoint(x: 0.5, y: 0.6))
check(editing.issue == .flat && editing.surface == nil, "concave outline cannot be applied")
editing.move(0, to: CGPoint(x: 0.28, y: 0.18))
check(editing.surface?.playerEdge == 2, "dragging an opposite corner preserves the player edge")
check(TrackingPause.current(marking: true, moving: true, review: true) == .marking, "finish editing first")
check(TrackingPause.current(marking: false, moving: true, review: true) == .moving, "wait for a steady camera")
check(TrackingPause.current(marking: false, moving: false, review: true) == .moved, "check outline after movement")
check(TrackingPause.current(marking: false, moving: false, review: false) == nil, "resume game input after confirmation")

var areaTracker = BallTrackingCore()
areaTracker.surface = PlayingSurface(corners: [CGPoint(x: 0.1, y: 0.65), CGPoint(x: 0.9, y: 0.65), CGPoint(x: 0.9, y: 0.95), CGPoint(x: 0.1, y: 0.95)])
_ = ambiguous.detect(&areaTracker, 30)
let confined = ambiguous.detect(&areaTracker, 30.02)
check(confined != nil && confined!.position.x < 0.3, "playing area excludes equal-colored background distractor")
areaTracker.surface = trapezoid
_ = cameraFrame.detect(&areaTracker, 31)
check(cameraFrame.detect(&areaTracker, 31.02) != nil, "rebuild mask after changing area and resolution")
_ = small.detect(&areaTracker, 32)
check(small.detect(&areaTracker, 32.02) != nil, "rebuild mask on resolution change alone")
areaTracker.surface = nil
_ = edge.detect(&areaTracker, 33)
check(edge.detect(&areaTracker, 33.02) != nil, "clearing outline removes the cached mask")
var quality = TrackingQuality()
quality.update(time: 1, confidence: 0.9, brightness: 0.6, diameter: 25, stretched: false, cameraMoving: false)
check(!quality.ready, "setup requires sustained visibility")
quality.update(time: 1.7, confidence: 0.9, brightness: 0.6, diameter: 25, stretched: false, cameraMoving: false)
check(quality.ready, "good setup becomes ready")
quality.update(time: 2, confidence: 0.9, brightness: 0.6, diameter: 8, stretched: false, cameraMoving: false)
quality.update(time: 2.3, confidence: 0.9, brightness: 0.6, diameter: 8, stretched: false, cameraMoving: false)
check(!quality.ready && quality.advice.contains("closer"), "small-ball guidance")
quality.update(time: 3, confidence: 0, brightness: 0.6, diameter: nil, stretched: false, cameraMoving: false)
check(quality.status == .lost, "lost differs from searching")
quality.update(time: 4, confidence: 0.9, brightness: 0.1, diameter: 20, stretched: false, cameraMoving: false)
quality.update(time: 4.3, confidence: 0.9, brightness: 0.1, diameter: 20, stretched: false, cameraMoving: false)
check(quality.advice.contains("light"), "dim-light guidance")
quality.update(time: 5, confidence: 0.9, brightness: 0.6, diameter: 20, stretched: true, cameraMoving: false)
quality.update(time: 5.3, confidence: 0.9, brightness: 0.6, diameter: 20, stretched: true, cameraMoving: false)
check(quality.advice.contains("Possible motion blur"), "blur guidance remains qualified")
quality.update(time: 6, confidence: 0.9, brightness: 0.6, diameter: 20, stretched: false, cameraMoving: true)
quality.update(time: 6.3, confidence: 0.9, brightness: 0.6, diameter: 20, stretched: false, cameraMoving: true)
check(quality.advice.contains("phone still"), "camera motion guidance")

// Focus and white balance are held while the ball is followed, so a stick or a
// skater crossing the picture cannot pull focus or shift the ball's colour.
var hold = SceneLock()
func held(_ time: Double, ready: Bool = false, _ status: TrackingQuality.Status = .tracking,
          moving: Bool = false, settingUp: Bool = false) -> Bool {
    hold.update(time: time, ready: ready, status: status, cameraMoving: moving, settingUp: settingUp)
}
check(!held(0, .searching), "the camera adapts freely until tracking is ready")
check(held(1, ready: true), "focus and colour are held once tracking is ready")
check(held(1.1), "a momentary setup issue does not release them")
check(held(2, .lost) && held(4.9, .lost), "nor does a ball that is lost for a moment")
check(!held(5.1, .lost), "a ball lost for three seconds lets the camera adapt again")
check(!held(5.2) && !held(5.3, .searching), "and it keeps adapting until tracking is ready again")
check(held(6, ready: true), "ready again")
check(held(7, .lost) && held(8) && held(9, .lost) && held(11.5, .lost), "each loss is timed from its own start")
check(!held(12.1, .lost), "and released after its own three seconds")
check(held(13, ready: true) && !held(13.1, ready: true, moving: true), "moving the phone releases at once")
check(held(14, ready: true) && !held(14.1, ready: true, settingUp: true), "so does marking the playing area")

// A short shutter keeps a fast ball sharp. A dim room gets the longer one, and keeps it until there is light to spare.
var shutter = ShutterPolicy()
check(shutter.review(gain: 0.2, offset: 0) && shutter.review(gain: 0.7, offset: -0.3), "a lit room keeps the short shutter")
check(!shutter.review(gain: 0.9, offset: -0.2), "gain near its limit switches to the long shutter")
check(!shutter.review(gain: 0.5, offset: 0), "the lower gain the long shutter allows is not a reason to switch back")
check(!shutter.review(gain: 0.35, offset: 0), "nor is a little more light")
check(shutter.review(gain: 0.25, offset: 0), "light to spare brings the short shutter back")
// A camera whose automatic exposure stops well short of the format's highest gain.
check(shutter.review(gain: 0.4, offset: -1.2), "one dark reading may be the exposure still settling")
check(shutter.review(gain: 0.4, offset: 0), "and a normal reading clears it")
check(shutter.review(gain: 0.4, offset: -1.2) && !shutter.review(gain: 0.4, offset: -1.2),
      "a picture that stays too dark switches to the long shutter at any gain")
check(!shutter.review(gain: 0.24, offset: 0) && !shutter.review(gain: 0.2, offset: 0),
      "and stays there while the short one would need that gain again")
check(shutter.review(gain: 0.1, offset: 0), "until the room is clearly brighter")
check(ShutterPolicy.short >= 1.0 / 100 && ShutterPolicy.short < ShutterPolicy.long,
      "the short shutter still spans a whole flicker of 50 Hz lighting")
func testSavedCalibration() {
    let suite = "puck-tests-\(UUID().uuidString)"
    let defaults = UserDefaults(suiteName: suite)!
    defer { defaults.removePersistentDomain(forName: suite) }
    let store = CalibrationStore(defaults: defaults)
    let standard = ClassifierCore.Calibration()
    defaults.set(0.2, forKey: "cal_leftBoundary")
    check(store.load() == standard, "partial calibration cannot zero the missing thresholds")
    defaults.set(0.25, forKey: "cal_deadZoneLeft")
    defaults.set(0.55, forKey: "cal_deadZoneRight")
    defaults.set(0.6, forKey: "cal_rightBoundary")
    defaults.set(0.15, forKey: "cal_dekeEnter")
    defaults.set(0.3, forKey: "cal_dekeExit")
    let migrated = store.load()
    check(abs(migrated.leftBoundary - 0.4) < 1e-8 && abs(migrated.rightBoundary - 0.8) < 1e-8,
          "legacy camera coordinates are flipped into the player's view")
    check(abs(migrated.deadZoneLeftBoundary - 0.45) < 1e-8 && migrated.deadZoneRightBoundary == 0.75,
          "legacy hysteresis is flipped with the lanes")
    store.save(migrated)
    check(store.load() == migrated, "saving a migrated calibration does not mirror it again")
    defaults.set(0.1, forKey: "cal_dekeExit")
    check(store.load() == standard, "reversed deke thresholds fall back to defaults")
    store.save(migrated)
    defaults.set(0.9, forKey: "cal_deadZoneLeft")
    check(store.load() == standard, "overlapping lanes fall back to defaults")
    store.clear()
    check(store.load() == standard && defaults.object(forKey: "cal_playerView") == nil, "reset clears the orientation too")
    var feed = ClassifierCore()
    feed.update(position: CGPoint(x: 0.1, y: 0.5), confidence: 1, at: 1)
    feed.calibration = migrated
    feed.update(position: CGPoint(x: 0.9, y: 0.5), confidence: 1, at: 1.01)
    check(feed.zoneCrossings == 0, "recalibration starts a new sequence")
}
testSavedCalibration()
print("PASS: \(checks) total checks including surface calibration and setup guidance")

var touches = TouchCounter()
touches.reversal(x: 0.4, time: 1, lane: .center)
check(touches.total == 0, "a first reversal only sets the reference")
touches.reversal(x: 0.424, time: 1.1, lane: .center)
check(touches.total == 0, "jitter below the amplitude threshold earns nothing")
touches.reversal(x: 0.399, time: 2.1, lane: .center)
check(touches.total == 1, "the exact amplitude and time boundaries both qualify")
touches.reversal(x: 0.55, time: 3.101, lane: .center)
check(touches.total == 1, "long gaps break a sequence")
touches.reversal(x: 0.44, time: 3.2, lane: .center)
check(touches.total == 2, "a late reversal is the new reference")
touches.reversal(x: 0.18, time: 3.3, lane: .left)
check(touches.total == 2, "lane switches never earn points")
touches.reversal(x: 0.25, time: 3.4, lane: .left)
check(touches.total == 3, "a second left-lane reversal counts")
touches.breakSequence()
touches.breakSequence()
touches.reversal(x: 0.15, time: 3.5, lane: .left)
check(touches.total == 3, "breaking a sequence preserves the total but discards the reference")
touches.reversal(x: 0.25, time: 3.6, lane: .left)
check(touches.total == 4, "counting resumes after a break")

var classifier = ClassifierCore()
var clock = 100.0
func sampleX(_ x: CGFloat, _ confidence: Double = 0.9) {
    classifier.update(position: CGPoint(x: x, y: 0.5), confidence: confidence, at: clock)
    clock += 0.1
}
sampleX(0.5)
for i in 0..<12 { sampleX(i.isMultiple(of: 2) ? 0.57 : 0.43) }
check(classifier.touches == 10, "twelve alternating positions yield eleven reversals and ten touches")
check(classifier.stickhandlingActive, "the existing frequency detector still sees the same run")
for i in 0..<12 { sampleX(i.isMultiple(of: 2) ? 0.1 : 0.9) }
check(classifier.touches == 10, "fast cross-lane swings do not generate in-lane touches")
classifier.reset()
for x: CGFloat in [0.5, 0.58, 0.49] { sampleX(x) }
check(classifier.touches == 10, "a classifier reset keeps the total and forgets the prior reversal")
sampleX(0.5, 0.1)
for x: CGFloat in [0.49, 0.6, 0.48] { sampleX(x) }
check(classifier.touches == 10, "lost signal cannot supply a reference on reacquisition")
sampleX(0.6)
check(classifier.touches == 11, "a fresh in-lane pair after reacquisition counts")
sampleX(0.5, 0)
for x: CGFloat in [0.5, 0.56, 0.45] { sampleX(x) }
check(classifier.touches == 11, "a phone setup pause also breaks the sequence")
classifier.reset()
for x: CGFloat in [0.5, 0.55, 0.52, 0.15, 0.48, 0.46] { sampleX(x) }
check(classifier.touches == 11, "leaving and returning to the same lane breaks the reference")

// A 2 Hz path has 21 turns in 5.25 seconds. Feed pixels through detection,
// orientation and smoothing so the first turn is a reference and 20 can score.
for fps in [30, 60, 120] {
    for travel in [0.08, 0.32] {
        var core = BallTrackingCore()
        let surface = PlayingSurface.facingPlayer
        var player = ClassifierCore()
        var smoothing = OneEuroFilterState(value: 0.5, timestamp: 1)
        for frame in 0...Int(5.25 * Double(fps)) {
            let t = Double(frame) / Double(fps)
            let x = 0.5 + travel * sin(4 * Double.pi * t)
            let preview = surface.preview(CGPoint(x: x, y: 0.5))
            var image = Image(width: 180, height: 320)
            image.ellipse(90, Int((preview.x * 320).rounded()), 6, 6)
            let ball = image.detect(&core, 1 + t)
            let measured = ball.map { surface.normalized(CGPoint(x: $0.position.y, y: 1 - $0.position.x)).x } ?? 0.5
            let filtered = smoothing.filter(value: measured, timestamp: 1 + t)
            player.update(position: CGPoint(x: filtered, y: 0.5), confidence: ball?.confidence ?? 0, at: 1 + t)
        }
        let expected = travel < 0.1 ? 20 : 0
        check(player.touches == expected,
              "\(fps) Hz, travel \(travel): expected \(expected) touches, got \(player.touches)")
    }
}
print("PASS: \(checks) total checks including in-lane touch counting")

var crossings = ZoneCrossingCounter()
for lane: Lane in [.center, .left, .center, .left] { crossings.visit(lane) }
check(crossings.total == 0, "the first side is a reference and the middle is neither side")
crossings.visit(.right); crossings.visit(.right)
check(crossings.total == 1, "left to right is one crossing however long the ball stays")
crossings.visit(.center); crossings.visit(.left)
check(crossings.total == 2, "a crossing may pause in the middle")
crossings.breakSequence(); crossings.breakSequence(); crossings.visit(.right)
check(crossings.total == 2, "after a break the next side is only a reference")
crossings.visit(.left)
check(crossings.total == 3, "counting resumes from the new reference")

/// One camera frame at 60 fps, or at `fps`.
struct Feed {
    var core = ClassifierCore()
    var time = 500.0
    var fps = 60.0
    mutating func see(_ x: CGFloat) { core.update(position: CGPoint(x: x, y: 0.5), confidence: 0.9, at: time); time += 1 / fps }
    mutating func miss(_ frames: Int = 1) {
        // The detector repeats the last position with no confidence. It must never be read.
        for _ in 0..<frames { core.update(position: CGPoint(x: 0.99, y: 0.01), confidence: 0, at: time); time += 1 / fps }
    }
    mutating func travel(_ from: CGFloat, _ to: CGFloat, steps: Int = 4) {
        for i in 1...steps { see(from + (to - from) * CGFloat(i) / CGFloat(steps)) }
    }
}

var zones = Feed()
for x: CGFloat in [0.5, 0.2, 0.2, 0.5, 0.8, 0.8, 0.5, 0.2] { zones.see(x) }
check(zones.core.zoneCrossings == 2, "the classifier counts each move between the left and right zones")
check(zones.core.touches == 0, "zone crossings are not in-lane touches")
zones.miss(2); zones.see(0.8)
check(zones.core.zoneCrossings == 3, "two hidden frames keep the side")
check(zones.core.currentLane == .right && !zones.core.isDekeActive, "a hidden frame's position is never classified")
zones.miss(3); zones.see(0.2)
check(zones.core.zoneCrossings == 3, "three hidden frames forget the side")
zones.see(0.8)
check(zones.core.zoneCrossings == 4, "crossings resume from the next side seen")
zones.fps = 30
zones.miss(2); zones.see(0.2)
check(zones.core.zoneCrossings == 4, "two frames at 30 fps outlast the 50 ms grace")
zones.core.reset(); zones.see(0.8)
check(zones.core.zoneCrossings == 4, "a reset keeps the total and forgets the side")

/// Two seconds of 2 Hz stickhandling inside the centre lane: eight turns, so seven touches.
func inLaneTouches(hide: (Int) -> Bool, jitter: CGFloat = 0) -> (touches: Int, frequency: Double, active: Bool) {
    var feed = Feed()
    for frame in 0...120 {
        if hide(frame) { feed.miss(); continue }
        let wobble = frame.isMultiple(of: 2) ? jitter : -jitter
        feed.see(0.5 + 0.06 * CGFloat(sin(4 * Double.pi * Double(frame) / 60)) + wobble)
    }
    return (feed.core.touches, feed.core.stickhandlingFrequency, feed.core.stickhandlingActive)
}
check(inLaneTouches(hide: { _ in false }).touches == 7, "eight clean turns are seven touches")
check(inLaneTouches(hide: { [20, 21, 50, 51, 80, 81].contains($0) }).touches == 7,
      "a two-frame blink between turns costs nothing")
check(inLaneTouches(hide: { [22, 23, 52].contains($0) }).touches == 7,
      "a blink right on a turn still finds the turn")
check(inLaneTouches(hide: { [20, 21, 22].contains($0) }).touches < 7, "three hidden frames break the touch sequence")
let noisy = inLaneTouches(hide: { _ in false }, jitter: 0.0025)
check(noisy.touches == 7, "camera jitter adds no touches, got \(noisy.touches)")
check(noisy.active && abs(noisy.frequency - 2) < 0.15,
      "jitter near a turn is not a turn: expected 2 Hz, got \(noisy.frequency)")

var steady = Feed()
for frame in 0...90 { steady.see(0.5 + 0.06 * CGFloat(sin(4 * Double.pi * Double(frame) / 60))) }
check(steady.core.stickhandlingActive && !steady.core.stickhandlingCoolingDown, "a steady rhythm is reported as stickhandling")
let rhythm = steady.core.stickhandlingFrequency
steady.miss()
check(steady.core.stickhandlingActive && !steady.core.stickhandlingCoolingDown && steady.core.stickhandlingFrequency == rhythm,
      "a one-frame blink does not interrupt the rhythm")
steady.miss(3)
check(steady.core.stickhandlingActive && steady.core.stickhandlingCoolingDown, "a ball that stays hidden starts the cooldown")

var interrupted = Feed()
interrupted.see(0.2)
interrupted.miss()
interrupted.time += 0.08
interrupted.see(0.8)
check(interrupted.core.zoneCrossings == 0, "the blink can expire between the last miss and the return")
interrupted.time += 1
interrupted.see(0.2)
check(interrupted.core.zoneCrossings == 0, "a suspended camera breaks the sequence even without hidden frames")
interrupted.core.update(position: CGPoint(x: 0.85, y: 0.1), confidence: 0.12, at: interrupted.time)
interrupted.time += tick
interrupted.see(0.2)
check(interrupted.core.zoneCrossings == 0 && !interrupted.core.isDekeActive, "a weak glimpse cannot bank points")
interrupted.core.update(position: .zero, confidence: 0.95, at: interrupted.time, setupPaused: true)
interrupted.time += tick
interrupted.see(0.8)
check(interrupted.core.zoneCrossings == 0, "even a one-frame setup pause breaks the crossing reference")
var stopped = Feed()
for frame in 0...90 { stopped.see(0.5 + 0.06 * CGFloat(sin(4 * Double.pi * Double(frame) / 60))) }
for _ in 0..<65 { stopped.see(0.5) }
check(!stopped.core.stickhandlingActive, "a stationary ball cannot keep renewing the rhythm")
var delayedTurn = Feed()
for x: CGFloat in [0.5, 0.56, 0.44] { delayedTurn.see(x) }
for _ in 0..<90 { delayedTurn.see(0.44) }
delayedTurn.see(0.53)
check(delayedTurn.core.touches == 0, "a delayed reversal cannot credit a touch after standing still")

var wobble = Feed()
wobble.see(0.5)
wobble.travel(0.5, 0.43)                                   // turn A
wobble.travel(0.43, 0.5); wobble.see(0.496); wobble.travel(0.496, 0.57)   // a 0.004 dip on the way to turn B
wobble.travel(0.57, 0.5); wobble.see(0.504); wobble.travel(0.504, 0.43)   // and a bump on the way to turn C
wobble.travel(0.43, 0.5)
check(wobble.core.touches == 2, "a wobble in the middle of a swing does not split it into two touches, got \(wobble.core.touches)")
print("PASS: \(checks) total checks including zone crossings, blink grace and jitter rejection")

func outbound(_ lane: Lane, deke: Bool = false, touches: Int = 0, confidence: Double = 0.9,
              pause: TrackingPause? = nil) -> TrackingMessage {
    TrackingMessage(ts: 0, raw: .init(x: 0.5, y: 0.5), lane: lane, deke: deke, confidence: confidence,
                    trackingPause: pause, cameraConfidence: nil, playerView: true,
                    stickhandling: .init(active: false, cooldown: false, frequency: 0, amplitude: 0,
                                         touches: touches, zoneCrossings: 0),
                    debugTiming: nil)
}
var stalled = OutboundQueue()
_ = stalled.offer(outbound(.center), at: 0)
_ = stalled.offer(outbound(.left), at: 10)
_ = stalled.offer(outbound(.left, confidence: 0), at: 20)
check(stalled.finished(at: 30)?.confidence == 0.9, "a hidden sample cannot overwrite a visible cut")
check(stalled.finished(at: 32)?.confidence == 0, "deliver the new visibility state too")
_ = stalled.offer(outbound(.left, confidence: 0, pause: .marking), at: 33)
_ = stalled.offer(outbound(.left), at: 34)
check(stalled.finished(at: 35)?.trackingPause == .marking, "a setup pause survives coalescing")
var oldMove = outbound(.right)
oldMove.debugTiming = .init(frameId: 1, captureTs: 1, detectDoneTs: 100, sendTs: 0)
var delayed = OutboundQueue()
check(delayed.offer(oldMove, at: 155) == nil, "a move already stale at enqueue is dropped")
check(delayed.offer(outbound(.left), at: 160) != nil, "dropping an old move leaves the socket idle")
oldMove.debugTiming = .init(frameId: 2, captureTs: 101, detectDoneTs: 165, sendTs: 0)
_ = delayed.offer(oldMove, at: 170)
check(delayed.finished(at: 255) == nil, "queued age includes the delay before enqueue")
var wire = OutboundQueue()
check(wire.offer(outbound(.center), at: 0)?.lane == .center, "an idle socket sends at once")
check(wire.offer(outbound(.center, touches: 1), at: 5) == nil, "one message is on the wire at a time")
check(wire.offer(outbound(.center, touches: 2), at: 21) == nil, "later samples wait too")
check(wire.finished(at: 30)?.stickhandling.touches == 2, "the newest plain sample replaces the one waiting")
check(wire.finished(at: 35) == nil, "nothing more is waiting")
check(wire.offer(outbound(.center, touches: 3), at: 40)?.stickhandling.touches == 3, "and the socket is idle again")
_ = wire.offer(outbound(.center, touches: 3), at: 45)
check(wire.finished(at: 45 + OutboundQueue.plainMaxAge) == nil, "a plain sample that waited through a stall is dropped")
check(wire.offer(outbound(.center, touches: 3), at: 100) != nil, "idle after the drop")
_ = wire.offer(outbound(.center, touches: 4), at: 105)
check(wire.finished(at: 105 + OutboundQueue.plainMaxAge + 10)?.stickhandling.touches == 4, "a waiting touch outlives the plain limit")
check(wire.finished(at: 170) == nil, "then nothing is waiting")
check(wire.offer(outbound(.center, touches: 4), at: 180) != nil, "idle")
var crossed = outbound(.center, touches: 4)
crossed = TrackingMessage(ts: 0, raw: crossed.raw, lane: .center, deke: false, confidence: 0.9, trackingPause: nil,
                          cameraConfidence: nil, playerView: true,
                          stickhandling: .init(active: false, cooldown: false, frequency: 0, amplitude: 0, touches: 4, zoneCrossings: 1),
                          debugTiming: nil)
_ = wire.offer(crossed, at: 185)
check(wire.finished(at: 185 + OutboundQueue.plainMaxAge + 10)?.stickhandling.zoneCrossings == 1, "so does a waiting zone crossing")
_ = wire.finished(at: 246)

// A brief visit to the left lane during a stall: the frame after it must not erase it.
check(wire.offer(outbound(.center, touches: 5), at: 250) != nil, "idle")
_ = wire.finished(at: 251)
check(wire.offer(outbound(.center, touches: 5), at: 300) != nil, "idle")
_ = wire.offer(outbound(.left, touches: 5), at: 305)
_ = wire.offer(outbound(.left, touches: 6), at: 321)
_ = wire.offer(outbound(.center, touches: 6), at: 337)
_ = wire.offer(outbound(.center, touches: 7), at: 353)
let visit = wire.finished(at: 360)
check(visit?.lane == .left && visit?.stickhandling.touches == 6, "the lane change is sent first, in its newest form")
let after = wire.finished(at: 365)
check(after?.lane == .center && after?.stickhandling.touches == 7, "then the newest sample")
check(wire.finished(at: 370) == nil, "each waiting sample is sent once")

// A deke pulled and released inside one stall.
check(wire.offer(outbound(.center, touches: 7), at: 400) != nil, "idle")
_ = wire.offer(outbound(.center, deke: true, touches: 7), at: 416)
_ = wire.offer(outbound(.center, touches: 7), at: 432)
check(wire.finished(at: 490)?.deke == true, "a deke edge outlives the plain limit")
check(wire.finished(at: 491)?.deke == false, "and its release follows")
_ = wire.finished(at: 492)

// A move that is old news is not replayed as a fresh one.
check(wire.offer(outbound(.center, touches: 7), at: 500) != nil, "idle")
_ = wire.offer(outbound(.right, touches: 7), at: 505)
_ = wire.offer(outbound(.center, touches: 7), at: 640)
check(wire.finished(at: 505 + OutboundQueue.changeMaxAge)?.lane == .center, "a lane visit older than the limit is skipped")
_ = wire.finished(at: 660)

// The queue stays short however long the stall.
check(wire.offer(outbound(.center, touches: 7), at: 700) != nil, "idle")
for (i, lane) in [Lane.left, .center, .right, .center, .left, .center, .right].enumerated() {
    _ = wire.offer(outbound(lane, touches: 7), at: 701 + Double(i))
}
var drained: [Lane] = []
while let next = wire.finished(at: 710) { drained.append(next.lane) }
check(drained == [.center, .left, .center, .right], "only the last few changes are kept: \(drained)")

check(wire.offer(outbound(.left), at: 800) != nil, "idle")
_ = wire.offer(outbound(.right), at: 805)
wire.reset()
check(wire.offer(outbound(.center), at: 810) != nil, "a reconnect starts with an empty, idle queue")
check(wire.finished(at: 811) == nil, "and nothing left over from the old connection")
print("PASS: \(checks) total checks including send coalescing")

let clockRequest = ClockSyncRequestMessage.parse(#"{"type":"clock_sync_request","t1":301.25}"#)
check(clockRequest?.t1 == 301.25, "clock requests preserve browser precision")
for invalid in [#"{"type":"clock_sync_request","t1":-1}"#, #"{"type":"clock_sync_request","t1":true}"#,
                #"{"type":"clock_sync_response","t1":3}"#, #"{"type":"state"}"#, "bad json"] {
    check(ClockSyncRequestMessage.parse(invalid) == nil, "ignore invalid or unsupported requests")
}
func wireFields(_ message: some Encodable) throws -> [String: Any] {
    let data = try JSONEncoder().encode(message)
    return try JSONSerialization.jsonObject(with: data) as! [String: Any]
}
let reply = try wireFields(ClockSyncResponseMessage(t1: 1, t2: 3.5))
check(reply["type"] as? String == "clock_sync_response" && reply["t2"] as? Double == 3.5, "clock reply wire format")
let input = try wireFields(TrackingMessage(
    ts: 100, raw: .init(x: 0.2, y: 0.8), lane: .left, deke: false, confidence: 0.9,
    trackingPause: nil, cameraConfidence: nil, playerView: true,
    stickhandling: .init(active: true, cooldown: false, frequency: 2, amplitude: 0.1, touches: 16, zoneCrossings: 9),
    debugTiming: .init(frameId: 1, captureTs: 1, detectDoneTs: 1.2, sendTs: 1.5)
))
check(input["type"] as? String == "input" && input["lane"] as? String == "left", "input message encodes a lane name")
check(input["playerView"] as? Bool == true && input["trackingPause"] == nil, "player view and missing pause fields")
check((input["stickhandling"] as? [String: Any])?["touches"] as? Int == 16, "input encodes the touch counter")
check((input["stickhandling"] as? [String: Any])?["zoneCrossings"] as? Int == 9, "input encodes the crossing counter")
print("PASS: \(checks) total checks including tracker wire format")
