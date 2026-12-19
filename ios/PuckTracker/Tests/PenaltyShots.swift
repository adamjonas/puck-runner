import Foundation

/// Generate camera-free inputs for the TypeScript shootout. Each path starts
/// at center, draws to one side, then pulls back on a cut or a straight shot.
private enum Play: String, Codable, CaseIterable { case deke, straight, early, late }

private struct Sample: Encodable {
    let lane: Lane
    let deke: Bool
    let confidence: Double
}

private struct SequenceInput: Encodable {
    let fps: Int
    let play: Play
    let label: String
    let samples: [Sample]
}

private let corners = [
    CGPoint(x: 0.23, y: 0.12), CGPoint(x: 0.77, y: 0.12),
    CGPoint(x: 0.91, y: 0.91), CGPoint(x: 0.09, y: 0.91)
]

private func ramp(_ t: Double) -> Double {
    let x = min(1, max(0, t))
    return x * x * (3 - 2 * x)
}

/// A stationary ball in a dead zone must never alternate between lanes.
private func checkLaneBoundaries() {
    let classifier = PositionClassifier()
    let leftEdge = (classifier.leftBoundary + classifier.deadZoneLeftBoundary) / 2
    let rightEdge = (classifier.rightBoundary + classifier.deadZoneRightBoundary) / 2
    let center = (classifier.deadZoneLeftBoundary + classifier.deadZoneRightBoundary) / 2
    let steps: [(CGFloat, Lane)] = [
        (leftEdge, .center), (0, .left), (leftEdge, .left), (center, .center),
        (rightEdge, .center), (1, .right), (rightEdge, .right), (center, .center),
        (0, .left), (rightEdge, .center), (1, .right), (leftEdge, .center)
    ]
    for (x, expected) in steps {
        for _ in 0..<4 {
            classifier.update(position: CGPoint(x: x, y: 0.5), confidence: 0.95)
            precondition(classifier.currentLane == expected, "Unstable lane at x = \(x)")
        }
    }
}

private func simulate(_ fps: Int, _ dark: Bool, _ side: Double, _ duration: Double, _ play: Play) -> SequenceInput {
    // Exercise all four player positions through image detection, lane changes and shot release.
    let playerEdge = (dark ? 2 : 0) + (side < 0 ? 0 : 1)
    let surface = PlayingSurface(corners: corners, playerEdge: playerEdge)!
    var tracker = BallTrackingCore()
    tracker.mode = dark ? .darkPuck : .brightBall
    tracker.surface = surface
    let classifier = PositionClassifier()
    var filterX = OneEuroFilterState(value: 0.5, timestamp: 1)
    var filterY = filterX
    let cutAt = play == .early ? 0.49 : 1.3
    let pullAt = cutAt + duration + (play == .late ? 1.14 : 0.1)
    var samples = [Sample]()
    for frame in 0..<Int((pullAt + 0.36) * Double(fps)) {
        let t = Double(frame) / Double(fps)
        let draw = ramp((t - 0.28) / 0.25)
        let cut = play == .straight ? 0 : ramp((t - cutAt) / duration)
        let pull = ramp((t - pullAt) / 0.19)
        let position = CGPoint(x: 0.5 + side * 0.325 * (draw - 2 * cut), y: 0.55 - pull * 0.41)
        let preview = surface.preview(position)
        var image = Image(width: 360, height: 640)
        let rgb: (UInt8, UInt8, UInt8) = dark ? (16, 21, 25) : (189, 211, 33)
        let rx = dark ? 7 : 8
        let ry = dark ? 12 : ((cut > 0 && cut < 1) ? 11 : 8)
        image.ellipse(Int((1 - preview.y) * Double(image.width)), Int(preview.x * Double(image.height)), rx, ry, rgb)
        image.ellipse(16, 26, 10, 10, rgb) // Same-color distractor outside the playing area.
        let result = image.detect(&tracker, 1 + t)
        var filtered = CGPoint(x: 0.5, y: 0.5)
        if let detection = result {
            let point = CGPoint(x: detection.position.y, y: 1 - detection.position.x)
            let mapped = surface.normalized(point)
            filtered.x = filterX.filter(value: mapped.x, timestamp: 1 + t)
            filtered.y = filterY.filter(value: mapped.y, timestamp: 1 + t)
        }
        let confidence = result?.confidence ?? 0
        classifier.update(position: filtered, confidence: confidence)
        samples.append(Sample(lane: classifier.currentLane, deke: classifier.isDekeActive, confidence: confidence))
    }
    let label = "\(fps) Hz \(dark ? "puck" : "ball") \(side < 0 ? "left" : "right") \(duration)s \(play)"
    return SequenceInput(fps: fps, play: play, label: label, samples: samples)
}

@main
enum PenaltyShots {
    static func main() throws {
        checkLaneBoundaries()
        let encoder = JSONEncoder()
        for fps in [30, 60, 120] {
            for dark in [true, false] {
                for side in [-1.0, 1.0] {
                    for duration in [0.14, 0.25, 0.35] {
                        for play in Play.allCases {
                            let sequence = simulate(fps, dark, side, duration, play)
                            print(String(decoding: try encoder.encode(sequence), as: UTF8.self))
                        }
                    }
                }
            }
        }
    }
}
