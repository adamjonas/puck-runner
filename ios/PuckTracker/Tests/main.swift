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

#if canImport(Combine)
let classifier = PositionClassifier()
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
        let player = PositionClassifier()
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
#endif
print("PASS: \(checks) total checks including in-lane touch counting")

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
    stickhandling: .init(active: true, cooldown: false, frequency: 2, amplitude: 0.1, touches: 16),
    debugTiming: .init(frameId: 1, captureTs: 1, detectDoneTs: 1.2, sendTs: 1.5)
))
check(input["type"] as? String == "input" && input["lane"] as? String == "left", "input message encodes a lane name")
check(input["playerView"] as? Bool == true && input["trackingPause"] == nil, "player view and missing pause fields")
check((input["stickhandling"] as? [String: Any])?["touches"] as? Int == 16, "input encodes the touch counter")
print("PASS: \(checks) total checks including tracker wire format")
