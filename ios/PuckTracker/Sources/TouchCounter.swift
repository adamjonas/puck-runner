import Foundation

enum Lane: String, Codable {
    case left, center, right
}

/// Each qualifying adjacent pair of turns is one touch. Only the reference
/// resets on signal loss. The running total survives a replaced network frame.
struct TouchCounter {
    static let minAmplitude: CGFloat = 0.025
    static let maxInterval: TimeInterval = 1
    private(set) var total = 0
    private var previous: (x: CGFloat, time: TimeInterval, lane: Lane)?

    mutating func reversal(x: CGFloat, time: TimeInterval, lane: Lane) {
        guard x.isFinite, time.isFinite else { breakSequence(); return }
        if let previous, lane == previous.lane, (0...Self.maxInterval).contains(time - previous.time),
           abs(x - previous.x) + CGFloat.ulpOfOne >= Self.minAmplitude {
            total += 1
        }
        previous = (x, time, lane)
    }

    mutating func breakSequence() {
        previous = nil
    }
}

/// Counts each move between the left and right zones, in either direction. The
/// middle is neither side: left, middle, left is no crossing. Like `TouchCounter`,
/// only the reference resets on signal loss and the total keeps growing.
struct ZoneCrossingCounter {
    private(set) var total = 0
    private var side: Lane?

    mutating func visit(_ lane: Lane) {
        guard lane != .center else { return }
        if let side, side != lane { total += 1 }
        side = lane
    }

    mutating func breakSequence() {
        side = nil
    }
}
