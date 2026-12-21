import Foundation

/// Turns ball positions into what the game plays with: a lane, a deke, the
/// stickhandling rhythm, and running totals of in-lane touches and zone crossings.
/// Plain state with no UI or threading, so it runs on the camera's processing
/// queue and in the Mac tests.
struct ClassifierCore {

    enum Constants {
        // Stickhandling detection (peak/trough based)
        static let minOscillationFrequency: Double = 1.0   // Hz — below this is just movement
        static let maxOscillationFrequency: Double = 8.0    // Hz — above this is noise
        static let peakHistorySize: Int = 12                // max recent peaks/troughs to keep
        static let minAmplitude = TouchCounter.minAmplitude
        /// The ball has turned once it comes this far back from the furthest point it
        /// reached. Camera jitter is smaller (the smoothing filter treats steps under
        /// 0.004 as noise) and the smallest touch is four times larger.
        static let reversalDistance: CGFloat = 0.006
        /// A stick blade or a shadow hides the ball for a frame or two. That many
        /// frames, within this many seconds, do not count as losing the ball.
        static let blinkFrames = 2
        static let blinkSeconds: TimeInterval = 0.05
        static let cameraGap: TimeInterval = 0.2
        static let maxHalfPeriod = 0.5 / minOscillationFrequency
        static let maxHistoryAge: TimeInterval = 2.5        // seconds of extrema history to retain
        static let cooldown: TimeInterval = 0.4             // brief grace period after conditions drop
    }

    /// Lane edges and deke thresholds in player coordinates. Lane calibration replaces the defaults.
    struct Calibration: Equatable {
        var leftBoundary = SharedTrackerConfig.LaneBoundaries.leftMax
        var deadZoneLeftBoundary = SharedTrackerConfig.LaneBoundaries.deadZoneLeft
        var deadZoneRightBoundary = SharedTrackerConfig.LaneBoundaries.deadZoneRight
        var rightBoundary = SharedTrackerConfig.LaneBoundaries.rightMin
        var dekeEnterThreshold = SharedTrackerConfig.DekeThresholds.enter
        var dekeExitThreshold = SharedTrackerConfig.DekeThresholds.exit
    }

    var calibration = Calibration() {
        didSet { if calibration != oldValue { reset() } }
    }

    private(set) var currentLane: Lane = .center
    private(set) var isDekeActive = false
    private(set) var stickhandlingActive = false
    private(set) var stickhandlingCoolingDown = false
    private(set) var stickhandlingFrequency = 0.0
    private(set) var stickhandlingAmplitude = 0.0
    var touches: Int { touchCounter.total }
    var zoneCrossings: Int { crossingCounter.total }

    /// Everything one sample tells the game.
    struct Output: Equatable {
        var lane: Lane = .center
        var deke = false
        var stickhandlingActive = false
        var stickhandlingCoolingDown = false
        var stickhandlingFrequency = 0.0
        var stickhandlingAmplitude = 0.0
        var touches = 0
        var zoneCrossings = 0
    }
    var output: Output {
        Output(lane: currentLane, deke: isDekeActive, stickhandlingActive: stickhandlingActive,
               stickhandlingCoolingDown: stickhandlingCoolingDown, stickhandlingFrequency: stickhandlingFrequency,
               stickhandlingAmplitude: stickhandlingAmplitude, touches: touches, zoneCrossings: zoneCrossings)
    }

    private struct Extremum {
        let value: CGFloat
        let time: TimeInterval
        let isPeak: Bool
    }
    private var extrema: [Extremum] = []
    private var direction = 0  // +1 rising, -1 falling, 0 not yet known
    /// The furthest point reached in the current direction: the next turn, once the ball comes back.
    private var turnX: CGFloat = 0.5
    private var turnTime: TimeInterval = 0
    private var turnLane: Lane = .center
    private var hasFirstSample = false
    private var lastSeen: TimeInterval = -.infinity
    private var hiddenFrames = 0
    private var stickhandlingActiveUntil: TimeInterval = -.infinity
    private var touchCounter = TouchCounter()
    private var crossingCounter = ZoneCrossingCounter()

    // MARK: - Update

    mutating func update(position: CGPoint, confidence: Double, at now: TimeInterval, setupPaused: Bool = false) {
        guard !setupPaused, now.isFinite else { reset(); return }
        let elapsed = now - lastSeen
        // Allow for roundoff when three 60 Hz intervals land exactly at 50 ms.
        let withinBlink = (0...(Constants.blinkSeconds + 1e-6)).contains(elapsed)
        guard confidence >= SharedTrackerConfig.Confidence.control else {
            // A hidden frame scores nothing and its position is never read. A frame
            // or two changes nothing at all; only a ball that stays hidden loses its
            // turn and side references and lets the stickhandling state lapse.
            hiddenFrames += 1
            guard hiddenFrames > Constants.blinkFrames || !withinBlink else { return }
            loseBall()
            applyStickhandlingResult(isDetected: false, didMeasure: false, frequency: 0, amplitude: 0, now: now)
            return
        }
        // A camera stall can end directly on a visible frame, with no final miss.
        if (hiddenFrames > 0 && !withinBlink) || (lastSeen.isFinite && !(0..<Constants.cameraGap).contains(elapsed)) {
            reset()
        }
        hiddenFrames = 0
        lastSeen = now

        classifyLane(x: position.x)
        classifyDeke(y: position.y)
        detectStickhandling(x: position.x, now: now)
    }

    private mutating func loseBall() {
        touchCounter.breakSequence()
        crossingCounter.breakSequence()
        extrema.removeAll(keepingCapacity: true)
        currentLane = .center
        isDekeActive = false
        hasFirstSample = false
        direction = 0
        lastSeen = -.infinity
    }

    // MARK: - Lanes

    private mutating func classifyLane(x: CGFloat) {
        let newLane: Lane
        if x < calibration.leftBoundary {
            newLane = .left
        } else if x < calibration.deadZoneLeftBoundary {
            // Hold the active side until the ball clears the dead zone.
            newLane = currentLane == .left ? .left : .center
        } else if x < calibration.deadZoneRightBoundary {
            newLane = .center
        } else if x < calibration.rightBoundary {
            newLane = currentLane == .right ? .right : .center
        } else {
            newLane = .right
        }

        if newLane != currentLane {
            touchCounter.breakSequence()
            currentLane = newLane
        }
        crossingCounter.visit(currentLane)
    }

    // MARK: - Deke (hysteresis)

    private mutating func classifyDeke(y: CGFloat) {
        if isDekeActive {
            if y > calibration.dekeExitThreshold { isDekeActive = false }
        } else if y < calibration.dekeEnterThreshold {
            isDekeActive = true
        }
    }

    // MARK: - Stickhandling (peak/trough tracking)
    //
    // Tracks actual peaks and troughs in X movement rather than counting zero-crossings:
    // it responds within about two cycles, handles non-sinusoidal motion, and takes
    // amplitude and frequency from the turns themselves.

    private mutating func detectStickhandling(x: CGFloat, now: TimeInterval) {
        // A reversal after a long standstill starts a new sequence. Its old
        // turning point must not be credited as a touch in the previous one.
        if hasFirstSample && now - turnTime > TouchCounter.maxInterval {
            touchCounter.breakSequence()
            extrema.removeAll(keepingCapacity: true)
            hasFirstSample = false
        }
        if !hasFirstSample {
            hasFirstSample = true
            direction = 0
            markFurthest(x, now)
            applyStickhandlingResult(isDetected: false, didMeasure: false, frequency: 0, amplitude: 0, now: now)
            return
        }

        if direction == 0 {
            // Wait for real movement away from the first sample before naming a direction.
            if abs(x - turnX) >= Constants.reversalDistance {
                direction = x > turnX ? 1 : -1
                markFurthest(x, now)
            }
        } else {
            // How far the ball has come back from the furthest point of this swing.
            let retrace = CGFloat(direction) * (turnX - x)
            if retrace >= Constants.reversalDistance {
                // A turn. Anything smaller is jitter and never reaches the history
                // or the touch counter, so a wobble cannot split one swing in two.
                extrema.append(Extremum(value: turnX, time: turnTime, isPeak: direction == 1))
                if extrema.count > Constants.peakHistorySize { extrema.removeFirst() }
                // The ball may have left the lane since it turned. Such a turn is no touch.
                if turnLane == currentLane {
                    touchCounter.reversal(x: turnX, time: turnTime, lane: currentLane)
                }
                direction = -direction
                markFurthest(x, now)
            } else if retrace < 0 {
                markFurthest(x, now)
            }
        }

        // Prune stale extrema so slower stickhandling can still accumulate a full cycle.
        extrema.removeAll { now - $0.time > Constants.maxHistoryAge }

        // Need at least 3 extrema (peak-trough-peak or trough-peak-trough) for one full cycle
        guard extrema.count >= 3, let latest = extrema.last, now - latest.time <= Constants.maxHalfPeriod else {
            applyStickhandlingResult(isDetected: false, didMeasure: false, frequency: 0, amplitude: 0, now: now)
            return
        }

        var periodSum: TimeInterval = 0
        var periodCount = 0
        var amplitudeSum: CGFloat = 0
        var amplitudeCount = 0

        for i in 1..<extrema.count {
            // Period: time between consecutive same-type extrema
            if i >= 2 && extrema[i].isPeak == extrema[i - 2].isPeak {
                let period = extrema[i].time - extrema[i - 2].time
                if period > 0.05 { // reject impossibly fast
                    periodSum += period
                    periodCount += 1
                }
            }
            // Amplitude: distance between adjacent peak and trough
            if extrema[i].isPeak != extrema[i - 1].isPeak {
                amplitudeSum += abs(extrema[i].value - extrema[i - 1].value)
                amplitudeCount += 1
            }
        }

        guard periodCount > 0 && amplitudeCount > 0 else {
            applyStickhandlingResult(isDetected: false, didMeasure: false, frequency: 0, amplitude: 0, now: now)
            return
        }

        let frequency = 1.0 / (periodSum / Double(periodCount))
        let avgAmplitude = amplitudeSum / CGFloat(amplitudeCount)
        let isDetected = frequency >= Constants.minOscillationFrequency
            && frequency <= Constants.maxOscillationFrequency
            && avgAmplitude >= Constants.minAmplitude

        applyStickhandlingResult(isDetected: isDetected, didMeasure: true, frequency: frequency,
                                 amplitude: Double(avgAmplitude), now: now)
    }

    private mutating func applyStickhandlingResult(isDetected: Bool, didMeasure: Bool, frequency: Double,
                                                   amplitude: Double, now: TimeInterval) {
        if isDetected {
            stickhandlingFrequency = frequency
            stickhandlingAmplitude = amplitude
            stickhandlingActive = true
            stickhandlingCoolingDown = false
            stickhandlingActiveUntil = now + Constants.cooldown
            return
        }

        if now <= stickhandlingActiveUntil {
            stickhandlingActive = true
            stickhandlingCoolingDown = true
            return
        }

        stickhandlingActive = false
        stickhandlingCoolingDown = false
        stickhandlingFrequency = didMeasure ? frequency : 0.0
        stickhandlingAmplitude = didMeasure ? amplitude : 0.0
    }

    private mutating func markFurthest(_ x: CGFloat, _ now: TimeInterval) {
        turnX = x
        turnTime = now
        turnLane = currentLane
    }

    // MARK: - Reset

    /// Forget the motion history. Calibration and the running totals stay.
    mutating func reset() {
        loseBall()
        stickhandlingActive = false
        stickhandlingCoolingDown = false
        stickhandlingFrequency = 0.0
        stickhandlingAmplitude = 0.0
        stickhandlingActiveUntil = -.infinity
        hiddenFrames = 0
    }
}
