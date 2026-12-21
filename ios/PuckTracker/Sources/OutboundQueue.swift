import Foundation

/// Decides what goes on the wire while an earlier message is still being sent.
///
/// The socket carries one message at a time, so samples back up during a Wi-Fi
/// stall. Normally only the newest one is worth sending when the stall ends. A
/// lane change or a deke edge is different: if the ball has since moved back, a
/// later sample would erase a move the player really made. Such a sample keeps
/// its place in the queue and is sent first, unless it has become old news.
///
/// Touch and crossing totals only ever grow, so every later sample carries them
/// and they need no place of their own. A waiting sample that raises a total is
/// still news, and is kept as long as a move would be.
struct OutboundQueue {
    /// Milliseconds a sample with nothing new may wait before it is dropped.
    static let plainMaxAge = 50.0
    /// Milliseconds a lane change, deke edge or new point may wait. The game ignores
    /// input that reaches it more than 200 ms late, and so must not get a move older than that.
    static let changeMaxAge = 150.0
    static let capacity = 4

    private enum Moves: Equatable {
        case paused(TrackingPause)
        case hidden
        case visible(Lane, deke: Bool, solid: Bool)

        init(_ message: TrackingMessage) {
            if let pause = message.trackingPause { self = .paused(pause) }
            else if message.confidence < SharedTrackerConfig.Confidence.control { self = .hidden }
            else {
                self = .visible(message.lane, deke: message.deke,
                                solid: message.confidence >= SharedTrackerConfig.Confidence.solid)
            }
        }
    }
    private struct Waiting {
        let message: TrackingMessage
        let since: Double
    }

    private var waiting: [Waiting] = []
    private var busy = false
    private var sent: Moves?
    private var sentTouches = 0
    private var sentCrossings = 0

    /// A new sample at `now` milliseconds. Returns it when it should be sent immediately.
    mutating func offer(_ message: TrackingMessage, at now: Double) -> TrackingMessage? {
        let captured = message.debugTiming?.captureTs ?? now
        guard now - captured < Self.changeMaxAge else { return nil }
        guard busy else { return start(message) }
        let entry = Waiting(message: message, since: captured)
        guard let last = waiting.last else {
            waiting.append(entry)
            return nil
        }
        let before = waiting.count > 1 ? Moves(waiting[waiting.count - 2].message) : sent
        let lastMoved = Moves(last.message) != before
        if lastMoved && Moves(message) != Moves(last.message) {
            // The ball has moved on again. Keep the earlier move ahead of this sample.
            waiting.append(entry)
            if waiting.count > Self.capacity { waiting.removeFirst() }
        } else {
            // Same lane and deke as the sample waiting: this one is simply newer.
            waiting[waiting.count - 1] = entry
        }
        return nil
    }

    /// The send in progress completed. Returns the next message still worth sending.
    mutating func finished(at now: Double) -> TrackingMessage? {
        busy = false
        while !waiting.isEmpty {
            let next = waiting.removeFirst()
            let scored = next.message.stickhandling.touches > sentTouches
                || next.message.stickhandling.zoneCrossings > sentCrossings
            let limit = scored || Moves(next.message) != sent ? Self.changeMaxAge : Self.plainMaxAge
            if now - next.since < limit { return start(next.message) }
        }
        return nil
    }

    /// The connection closed or was replaced.
    mutating func reset() {
        waiting.removeAll()
        busy = false
        sent = nil
        // The totals stay: they belong to the app launch, not to one connection.
    }

    private mutating func start(_ message: TrackingMessage) -> TrackingMessage {
        busy = true
        sent = Moves(message)
        sentTouches = message.stickhandling.touches
        sentCrossings = message.stickhandling.zoneCrossings
        return message
    }
}
