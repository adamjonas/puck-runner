import Foundation
import Combine

/// The app's one `ClassifierCore`, shared by two threads.
///
/// Every camera frame is classified on the detector's queue, and the result goes
/// straight to the socket from there. The screen only needs to know when the
/// lane, deke or stickhandling state it shows has changed, and is told then.
final class PositionClassifier: ObservableObject {

    // MARK: - Shown on the setup screen

    @Published private(set) var currentLane: Lane = .center
    @Published private(set) var isDekeActive = false
    @Published private(set) var stickhandlingActive = false
    @Published private(set) var stickhandlingFrequency = 0.0
    /// Lane edges and deke thresholds. Set on the main thread, by calibration, and
    /// always as one value: the classifier reads them on the detector's queue.
    @Published var calibration = ClassifierCore.Calibration() {
        didSet {
            guard calibration != oldValue else { return }
            lock.lock()
            core.calibration = calibration
            lock.unlock()
        }
    }

    var leftBoundary: CGFloat { calibration.leftBoundary }
    var deadZoneLeftBoundary: CGFloat { calibration.deadZoneLeftBoundary }
    var deadZoneRightBoundary: CGFloat { calibration.deadZoneRightBoundary }
    var rightBoundary: CGFloat { calibration.rightBoundary }
    var dekeEnterThreshold: CGFloat { calibration.dekeEnterThreshold }
    var dekeExitThreshold: CGFloat { calibration.dekeExitThreshold }

    // MARK: - Shared state

    private struct Shown: Equatable {
        var lane: Lane = .center
        var deke = false
        var stickhandling = false
        var frequency = 0.0
    }

    // Guarded by lock.
    private let lock = NSLock()
    private var core = ClassifierCore()
    private var latest = Shown()
    private var mirrorScheduled = false

    private let store = CalibrationStore()

    init() {
        // Property observers need not run during initialization.
        let saved = store.load()
        calibration = saved
        core.calibration = saved
    }

    /// Back to the standard lanes and deke thresholds, now and at the next launch.
    /// A new playing surface changes the coordinate system, so it calls this too.
    func resetCalibration() {
        calibration = ClassifierCore.Calibration()
        store.clear()
        reset()
    }

    // MARK: - Update

    /// Classify one camera frame. Safe to call from any one thread at a time;
    /// the pipeline calls it on the detector's queue.
    @discardableResult
    func update(position: CGPoint, confidence: Double, at now: TimeInterval, setupPaused: Bool = false) -> ClassifierCore.Output {
        lock.lock()
        core.update(position: position, confidence: confidence, at: now, setupPaused: setupPaused)
        let output = core.output
        let schedule = note(output)
        lock.unlock()
        if schedule { DispatchQueue.main.async { [weak self] in self?.mirror() } }
        return output
    }

    /// Forget the motion history. Calibration and the running totals stay.
    func reset() {
        lock.lock()
        core.reset()
        let schedule = note(core.output)
        lock.unlock()
        if schedule { DispatchQueue.main.async { [weak self] in self?.mirror() } }
    }

    /// Record what the screen should show. True when the screen must be told and
    /// no update is already on its way. Call with the lock held.
    private func note(_ output: ClassifierCore.Output) -> Bool {
        // The screen prints one decimal. A finer change is not worth a redraw.
        let shown = Shown(lane: output.lane, deke: output.deke, stickhandling: output.stickhandlingActive,
                          frequency: (output.stickhandlingFrequency * 10).rounded() / 10)
        guard shown != latest else { return false }
        latest = shown
        guard !mirrorScheduled else { return false }
        mirrorScheduled = true
        return true
    }

    private func mirror() {
        lock.lock()
        let shown = latest
        mirrorScheduled = false
        lock.unlock()
        if currentLane != shown.lane { currentLane = shown.lane }
        if isDekeActive != shown.deke { isDekeActive = shown.deke }
        if stickhandlingActive != shown.stickhandling { stickhandlingActive = shown.stickhandling }
        if stickhandlingFrequency != shown.frequency { stickhandlingFrequency = shown.frequency }
    }
}
