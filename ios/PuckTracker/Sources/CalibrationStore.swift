import Foundation

/// Full-frame settings only. An outline and its calibration belong to the current camera placement.
struct CalibrationStore {
    typealias Calibration = ClassifierCore.Calibration
    static let hostKey = "serverHost"
    static let defaultHost = "192.168.1.100"
    static let detectionModeKey = "detectionMode"

    private static let playerViewKey = "cal_playerView"
    private static let fields: [(String, WritableKeyPath<Calibration, CGFloat>)] = [
        ("cal_leftBoundary", \.leftBoundary),
        ("cal_deadZoneLeft", \.deadZoneLeftBoundary),
        ("cal_deadZoneRight", \.deadZoneRightBoundary),
        ("cal_rightBoundary", \.rightBoundary),
        ("cal_dekeEnter", \.dekeEnterThreshold),
        ("cal_dekeExit", \.dekeExitThreshold)
    ]

    let defaults: UserDefaults
    init(defaults: UserDefaults = .standard) { self.defaults = defaults }

    var host: String { defaults.string(forKey: Self.hostKey) ?? Self.defaultHost }

    func load() -> Calibration {
        var saved = Calibration()
        for (key, field) in Self.fields {
            guard let number = defaults.object(forKey: key) as? NSNumber,
                  number.doubleValue > 0, number.doubleValue < 1 else { return Calibration() }
            saved[keyPath: field] = CGFloat(number.doubleValue)
        }
        guard saved.leftBoundary < saved.deadZoneLeftBoundary,
              saved.deadZoneLeftBoundary < saved.deadZoneRightBoundary,
              saved.deadZoneRightBoundary < saved.rightBoundary,
              saved.dekeEnterThreshold < saved.dekeExitThreshold else { return Calibration() }
        if !defaults.bool(forKey: Self.playerViewKey) {
            // Older versions stored the boundaries from the camera's point of view.
            (saved.leftBoundary, saved.rightBoundary) = (1 - saved.rightBoundary, 1 - saved.leftBoundary)
            (saved.deadZoneLeftBoundary, saved.deadZoneRightBoundary) =
                (1 - saved.deadZoneRightBoundary, 1 - saved.deadZoneLeftBoundary)
        }
        return saved
    }

    func save(_ calibration: Calibration) {
        for (key, field) in Self.fields { defaults.set(Double(calibration[keyPath: field]), forKey: key) }
        defaults.set(true, forKey: Self.playerViewKey)
    }

    func clear() {
        for (key, _) in Self.fields { defaults.removeObject(forKey: key) }
        defaults.removeObject(forKey: Self.playerViewKey)
    }
}
