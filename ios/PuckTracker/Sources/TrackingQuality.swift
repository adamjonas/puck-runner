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
        if confidence >= SharedTrackerConfig.Confidence.solid { lastSeen = time; status = .tracking }
        else { status = lastSeen.map { time - $0 >= 0.4 ? .lost : .searching } ?? .searching }
        let issue: String
        if cameraMoving { issue = "Keep the phone still. Re-mark the area if the camera moved." }
        else if brightness < 0.18 { issue = "Add light to the playing area." }
        else if let diameter, diameter < 14 { issue = "Ball looks small. Move the camera closer." }
        else if stretched { issue = "Possible motion blur. Add light or slow down to check." }
        else if confidence < SharedTrackerConfig.Confidence.solid { issue = "Keep the ball visible; tap it again if needed." }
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

/// Decides when the camera may stop adapting its focus and white balance.
///
/// While the ball is being followed, a stick or a skater crossing the picture
/// should not pull focus or shift the ball's colour. Moving the phone, marking
/// the playing area, or losing the ball for a few seconds lets the camera adapt again.
struct SceneLock {
    static let releaseAfterLost = 3.0
    private(set) var held = false
    private var lostSince: Double?

    mutating func update(time: Double, ready: Bool, status: TrackingQuality.Status,
                         cameraMoving: Bool, settingUp: Bool) -> Bool {
        if status != .lost { lostSince = nil }
        if cameraMoving || settingUp {
            held = false
        } else if ready {
            held = true
        } else if status == .lost {
            let since = lostSince ?? time
            lostSince = since
            if time - since >= Self.releaseAfterLost { held = false }
        }
        return held
    }
}

/// Chooses the longest shutter time automatic exposure may use.
///
/// A short shutter keeps a fast ball round instead of smeared, and the camera
/// makes up the light with gain. In a dim room that leaves a dark, noisy picture
/// in which the ball is lost outright, which is worse than blur, so the long
/// shutter takes over until there is light to spare.
struct ShutterPolicy {
    /// Seconds. 1/100 s spans a whole flicker of 50 Hz lighting, and leaves
    /// exposure free to pick 1/120 s under 60 Hz lighting. Shorter would band under one of them.
    static let short = 1.0 / 100
    static let long = 1.0 / 60

    private(set) var usesShort = true
    /// The gain at which the short shutter was last given up.
    private var ceiling = 1.0
    private var darkReviews = 0

    /// Call about once a second. `gain` is the camera's ISO as a share of the
    /// most its format allows; `offset` is how far the picture is from the
    /// exposure it was aiming for, in stops, negative when too dark.
    /// Returns true while the short shutter should be used.
    mutating func review(gain: Double, offset: Double) -> Bool {
        if usesShort {
            // Some cameras stop raising gain well before the format's limit. A
            // picture that stays too dark says the same thing as gain at its limit.
            darkReviews = offset < -0.7 ? darkReviews + 1 : 0
            if gain >= 0.85 || darkReviews >= 2 {
                usesShort = false
                ceiling = gain
                darkReviews = 0
            }
        } else if gain * (Self.long / Self.short) < 0.6 * ceiling {
            // The short shutter needs this much more gain. Go back only when that
            // is well under the level that fell short, or the two would alternate.
            usesShort = true
        }
        return usesShort
    }
}
