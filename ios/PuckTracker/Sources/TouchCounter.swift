import Foundation

enum Lane: String, Codable {
    case left, center, right
}

/// Each qualifying adjacent pair of turns is one touch. Only the reference
/// resets on signal loss. The running total survives a replaced network frame.
struct TouchCounter {
    static let minAmplitude: CGFloat = 0.025
    private(set) var total = 0
    private var previous: (x: CGFloat, time: TimeInterval, lane: Lane)?

    mutating func reversal(x: CGFloat, time: TimeInterval, lane: Lane) {
        guard x.isFinite, time.isFinite else { breakSequence(); return }
        if let previous, lane == previous.lane, (0...1).contains(time - previous.time),
           abs(x - previous.x) + CGFloat.ulpOfOne >= Self.minAmplitude {
            total += 1
        }
        previous = (x, time, lane)
    }

    mutating func breakSequence() {
        previous = nil
    }
}
