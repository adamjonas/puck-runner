import Foundation

/// A visible ball can still be unsafe for play, e.g. while editing its coordinate system.
enum TrackingPause: String, Codable {
    case marking, moving, moved

    static func current(marking: Bool, moving: Bool, review: Bool) -> TrackingPause? {
        if marking { return .marking }
        if moving { return .moving }
        return review ? .moved : nil
    }
}

/// Heuristic setup advice, not a claim of measured tracking accuracy.
struct TrackingQuality {
    enum Status: String { case searching = "Searching", tracking = "Tracking", lost = "Lost" }
    private(set) var status: Status = .searching
    private(set) var advice = "Tap the ball, then define the playing area."
    private(set) var ready = false
    private var lastSeen: Double?
    private var goodSince: Double?
    private var issueSince: Double?
    private var pendingIssue = ""

    mutating func update(time: Double, confidence: Double, brightness: Double,
                         diameter: Double?, stretched: Bool, cameraMoving: Bool) {
        if confidence >= 0.5 { lastSeen = time; status = .tracking }
        else { status = lastSeen.map { time - $0 >= 0.4 ? .lost : .searching } ?? .searching }
        let issue: String
        if cameraMoving { issue = "Keep the phone still. Re-mark the area if the camera moved." }
        else if brightness < 0.18 { issue = "Add light to the playing area." }
        else if let diameter, diameter < 14 { issue = "Ball looks small. Move the camera closer." }
        else if stretched { issue = "Possible motion blur. Add light or slow down to check." }
        else if confidence < 0.5 { issue = "Keep the ball visible; tap it again if needed." }
        else { issue = "" }
        if issue.isEmpty {
            issueSince = nil; pendingIssue = ""
            goodSince = goodSince ?? time
            ready = time - goodSince! >= 0.6
            advice = ready ? "Ready. Try Check tracking in the browser." : "Hold the ball visible for a moment."
        } else {
            goodSince = nil; ready = false
            if issue != pendingIssue { pendingIssue = issue; issueSince = time }
            if time - (issueSince ?? time) >= 0.25 { advice = issue }
        }
    }
}
