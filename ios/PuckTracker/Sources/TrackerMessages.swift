import Foundation

/// Tracker-to-game message. The wire name cannot be overridden by callers.
struct TrackingMessage: Encodable {
    let type = SharedTrackerConfig.MessageTypes.input
    let ts: Int64
    let raw: RawPosition
    let lane: Lane
    let deke: Bool
    let confidence: Double
    let trackingPause: TrackingPause?
    let cameraConfidence: Double?
    let playerView: Bool
    let stickhandling: Stickhandling
    var debugTiming: DebugTiming?

    struct RawPosition: Encodable {
        let x: Double
        let y: Double
    }

    struct Stickhandling: Encodable {
        let active: Bool
        let cooldown: Bool
        let frequency: Double
        let amplitude: Double
        /// Running totals for this app launch. They never go down, so a dropped or
        /// replaced message loses nothing: the next one carries the same counts.
        let touches: Int
        let zoneCrossings: Int
    }

    struct DebugTiming: Encodable {
        let frameId: Int64
        let captureTs: Double
        let detectDoneTs: Double
        var sendTs: Double
    }
}

struct ClockSyncRequestMessage: Decodable {
    let type: String
    let t1: Double

    static func parse(_ text: String) -> ClockSyncRequestMessage? {
        guard let request = try? JSONDecoder().decode(Self.self, from: Data(text.utf8)),
              request.type == SharedTrackerConfig.MessageTypes.clockSyncRequest,
              request.t1.isFinite, request.t1 >= 0 else { return nil }
        return request
    }
}

struct ClockSyncResponseMessage: Encodable {
    let type = SharedTrackerConfig.MessageTypes.clockSyncResponse
    let t1: Double
    let t2: Double
}
