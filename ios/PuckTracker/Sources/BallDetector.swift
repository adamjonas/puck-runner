import CoreVideo
import CoreGraphics
import Combine
import Foundation

struct DetectionTiming {
    let frameId: Int64
    let captureTs: Double
    let detectDoneTs: Double
}

/// Serial, bounded camera pipeline: drop busy frames instead of building latency.
///
/// A frame is detected, classified and handed to the socket on `processingQueue`.
/// Nothing on that path waits for the main thread. The screen gets a copy of the
/// newest result about thirty times a second.
final class BallDetector: ObservableObject {
    enum DetectionMode: String, CaseIterable { case brightBall, darkPuck }

    /// What the setup screens show. One value, so one frame is one SwiftUI update.
    struct Display {
        var smoothedPosition = CGPoint(x: 0.5, y: 0.5)
        var previewPosition = CGPoint(x: 0.5, y: 0.5)
        var confidence = 0.0
        var frameId: Int64 = -1
        var imageAspectRatio: CGFloat = 16.0 / 9.0
        var quality = TrackingQuality()
    }

    @Published var mode: DetectionMode = .brightBall {
        didSet { if mode != oldValue { resetSmoothing() } }
    }
    @Published private(set) var surface: PlayingSurface?
    @Published var hasSelectedTarget = false
    @Published private(set) var display = Display()
    var smoothedPosition: CGPoint { display.smoothedPosition }
    var previewPosition: CGPoint { display.previewPosition }
    var confidence: Double { display.confidence }
    var frameId: Int64 { display.frameId }
    var imageAspectRatio: CGFloat { display.imageAspectRatio }
    var quality: TrackingQuality { display.quality }

    // Set by the screen, read with every frame.
    var cameraMoving: Bool {
        get { locked { pauseFlags.moving } }
        set { locked { pauseFlags.moving = newValue } }
    }
    var configuringSurface: Bool {
        get { locked { pauseFlags.marking } }
        set { locked { pauseFlags.marking = newValue } }
    }
    var awaitingSurface: Bool {
        get { locked { pauseFlags.review } }
        set { locked { pauseFlags.review = newValue } }
    }
    var pause: TrackingPause? {
        locked { TrackingPause.current(marking: pauseFlags.marking, moving: pauseFlags.moving, review: pauseFlags.review) }
    }

    /// Called on the detector's own queue, straight after each frame is read.
    var onPositionUpdate: ((CGPoint, Double, TrackingPause?, DetectionTiming) -> Void)? {
        get { locked { positionCallback } }
        set { locked { positionCallback = newValue } }
    }
    /// Called on the detector's own queue when the camera should start or stop holding focus and white balance.
    var onSceneLock: ((Bool) -> Void)? {
        get { locked { sceneCallback } }
        set { locked { sceneCallback = newValue } }
    }
    /// Camera frames that arrived while the previous one was still being read.
    var skippedFrames: Int { locked { skipped } }

    /// The least time between two screen updates, in seconds.
    private static let displayInterval = 0.03

    private let processingQueue = DispatchQueue(label: "com.pucktracker.balldetector", qos: .userInitiated)
    /// Held while a result is checked against `revision` and handed on, and while a
    /// reset changes `revision`, so no result from before a reset is delivered after it.
    /// Always taken before `frameLock`.
    private let deliveryLock = NSLock()
    // Guarded by frameLock.
    private let frameLock = NSLock()
    private var isProcessing = false
    private var revision = 0
    private var skipped = 0
    private var pauseFlags = (marking: false, moving: false, review: false)
    private var positionCallback: ((CGPoint, Double, TrackingPause?, DetectionTiming) -> Void)?
    private var sceneCallback: ((Bool) -> Void)?
    private var pendingDisplay: (display: Display, revision: Int)?
    private var displayScheduled = false
    private var lastDisplayTime = 0.0
    // Owned exclusively by processingQueue.
    private var core = BallTrackingCore()
    private var filterX: OneEuroFilterState?
    private var filterY: OneEuroFilterState?
    private var lastDetectionTime: Double = 0
    private var selection: CGPoint?
    private var setupQuality = TrackingQuality()
    private var sceneLock = SceneLock()
    private var position = CGPoint(x: 0.5, y: 0.5)
    private var preview = CGPoint(x: 0.5, y: 0.5)
    private var aspect: CGFloat = 16.0 / 9.0

    init() {
        // The object chosen in Settings is kept between launches.
        if let saved = UserDefaults.standard.string(forKey: CalibrationStore.detectionModeKey).flatMap(DetectionMode.init(rawValue:)) {
            mode = saved
            core.mode = saved == .brightBall ? .brightBall : .darkPuck
        }
    }

    private func locked<T>(_ body: () -> T) -> T {
        frameLock.lock()
        defer { frameLock.unlock() }
        return body()
    }

    func processFrame(_ frame: CapturedFrame) {
        frameLock.lock()
        guard !isProcessing else {
            skipped += 1
            frameLock.unlock()
            return
        }
        isProcessing = true
        let frameRevision = revision
        processingQueue.async { [weak self] in
            guard let self else { return }
            defer { self.locked { self.isProcessing = false } }
            self.detect(frame, revision: frameRevision)
        }
        frameLock.unlock()
    }

    /// Called on the UI thread with normalized landscape preview coordinates.
    func selectTarget(at point: CGPoint) {
        guard (0...1).contains(point.x), (0...1).contains(point.y) else { return }
        // Queue the tap and reset together so the next camera frame cannot
        // slip in between and seed the detector with another object.
        resetSmoothing(target: CGPoint(x: 1 - point.y, y: point.x))
    }

    func setSurface(_ value: PlayingSurface?) {
        surface = value
        resetSmoothing(keepSelection: true)
    }

    /// Called on the UI thread.
    func resetSmoothing(keepSelection: Bool = false, target: CGPoint? = nil) {
        display.confidence = 0
        display.quality = TrackingQuality()
        if !keepSelection { hasSelectedTarget = target != nil }
        let selectedMode = mode
        let selectedSurface = surface
        deliveryLock.lock()
        defer { deliveryLock.unlock() }
        frameLock.lock()
        // Frames already being read describe the old setup. Their results are discarded.
        revision += 1
        pendingDisplay = nil
        processingQueue.async { [weak self] in
            guard let self else { return }
            // A new projection invalidates motion history, but the ball's
            // selected color and a pending tap are still in camera space.
            if keepSelection {
                self.core.reset()
            } else {
                self.core = BallTrackingCore()
                self.selection = target
            }
            self.core.surface = selectedSurface
            self.core.mode = selectedMode == .brightBall ? .brightBall : .darkPuck
            self.filterX = nil
            self.filterY = nil
            self.lastDetectionTime = 0
            self.setupQuality = TrackingQuality()
            // A new ball or area is a new scene: let the camera adapt to it.
            if self.sceneLock.held { self.onSceneLock?(false) }
            self.sceneLock = SceneLock()
        }
        frameLock.unlock()
    }

    // MARK: - Processing queue

    private func detect(_ frame: CapturedFrame, revision frameRevision: Int) {
        let time = frame.captureTs / 1000
        let found = Self.withPixels(frame.pixelBuffer) { pixels -> BallTrackingCore.Detection? in
            aspect = CGFloat(pixels.height) / CGFloat(max(1, pixels.width))
            if let selection {
                core.select(at: selection, in: pixels)
                self.selection = nil
            }
            return core.detect(pixels, timestamp: time)
        }
        if let result = found ?? nil {
            let surface = core.surface ?? .facingPlayer
            let mapped = surface.normalized(CGPoint(x: result.position.y, y: 1 - result.position.x))
            let x = min(1, max(0, mapped.x)), y = min(1, max(0, mapped.y))
            if filterX == nil || filterY == nil || time - lastDetectionTime > 0.15 {
                filterX = OneEuroFilterState(value: x, timestamp: time)
                filterY = OneEuroFilterState(value: y, timestamp: time)
            }
            position = CGPoint(x: filterX!.filter(value: x, timestamp: time),
                               y: filterY!.filter(value: y, timestamp: time))
            preview = surface.preview(position)
            lastDetectionTime = time
            publish(frame, confidence: result.confidence, revision: frameRevision,
                    diameter: result.diameterPixels, stretched: result.stretched)
        } else {
            publish(frame, confidence: 0, revision: frameRevision)
        }
    }

    private func publish(_ frame: CapturedFrame, confidence: Double, revision frameRevision: Int,
                         diameter: Double? = nil, stretched: Bool = false) {
        let timing = DetectionTiming(frameId: frame.frameId, captureTs: frame.captureTs, detectDoneTs: currentUptimeMs())
        deliveryLock.lock()
        frameLock.lock()
        let current = revision == frameRevision
        let flags = pauseFlags
        let deliver = positionCallback, holdScene = sceneCallback
        frameLock.unlock()
        guard current else {
            deliveryLock.unlock()
            return
        }

        // The game's input first. Everything after this line is for the phone's own screen and camera.
        let pause = TrackingPause.current(marking: flags.marking, moving: flags.moving, review: flags.review)
        deliver?(position, confidence, pause, timing)
        deliveryLock.unlock()

        let time = frame.captureTs / 1000
        setupQuality.update(time: time, confidence: confidence, brightness: core.sceneBrightness,
                        diameter: diameter, stretched: stretched, cameraMoving: flags.moving)
        let wasHeld = sceneLock.held
        let held = sceneLock.update(time: time, ready: setupQuality.ready, status: setupQuality.status,
                                    cameraMoving: flags.moving, settingUp: flags.marking || flags.review)
        if held != wasHeld { holdScene?(held) }
        show(Display(smoothedPosition: position, previewPosition: preview, confidence: confidence,
                     frameId: frame.frameId, imageAspectRatio: aspect, quality: setupQuality),
             revision: frameRevision)
    }

    /// Hand the newest result to the screen. A result the screen has not yet
    /// taken is replaced, so a busy main thread never builds a backlog.
    private func show(_ display: Display, revision frameRevision: Int) {
        frameLock.lock()
        pendingDisplay = (display, frameRevision)
        let schedule = !displayScheduled
        displayScheduled = true
        let wait = lastDisplayTime + Self.displayInterval - ProcessInfo.processInfo.systemUptime
        frameLock.unlock()
        guard schedule else { return }
        DispatchQueue.main.asyncAfter(deadline: .now() + max(0, wait)) { [weak self] in
            guard let self else { return }
            self.frameLock.lock()
            let next = self.pendingDisplay
            self.pendingDisplay = nil
            self.displayScheduled = false
            self.lastDisplayTime = ProcessInfo.processInfo.systemUptime
            let current = self.revision
            self.frameLock.unlock()
            if let next, next.revision == current { self.display = next.display }
        }
    }

    /// Read a camera buffer in whichever layout it arrived. Nil when it cannot be read.
    private static func withPixels<T>(_ buffer: CVPixelBuffer, _ body: (PixelFrame) -> T) -> T? {
        guard CVPixelBufferLockBaseAddress(buffer, .readOnly) == kCVReturnSuccess else { return nil }
        defer { CVPixelBufferUnlockBaseAddress(buffer, .readOnly) }
        let width = CVPixelBufferGetWidth(buffer), height = CVPixelBufferGetHeight(buffer)
        let format = CVPixelBufferGetPixelFormatType(buffer)
        switch format {
        case kCVPixelFormatType_32BGRA:
            guard let base = CVPixelBufferGetBaseAddress(buffer),
                  let frame = PixelFrame(bgra: UnsafePointer(base.assumingMemoryBound(to: UInt8.self)),
                                         width: width, height: height,
                                         bytesPerRow: CVPixelBufferGetBytesPerRow(buffer)) else { return nil }
            return body(frame)
        case kCVPixelFormatType_420YpCbCr8BiPlanarFullRange, kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange:
            guard CVPixelBufferGetPlaneCount(buffer) >= 2,
                  let luma = CVPixelBufferGetBaseAddressOfPlane(buffer, 0),
                  let chroma = CVPixelBufferGetBaseAddressOfPlane(buffer, 1),
                  let frame = PixelFrame(luma: UnsafePointer(luma.assumingMemoryBound(to: UInt8.self)),
                                         lumaBytesPerRow: CVPixelBufferGetBytesPerRowOfPlane(buffer, 0),
                                         chroma: UnsafePointer(chroma.assumingMemoryBound(to: UInt8.self)),
                                         chromaBytesPerRow: CVPixelBufferGetBytesPerRowOfPlane(buffer, 1),
                                         width: width, height: height, matrix: matrix(of: buffer),
                                         videoRange: format == kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange)
            else { return nil }
            return body(frame)
        default:
            return nil
        }
    }

    private static func matrix(of buffer: CVPixelBuffer) -> PixelFrame.Matrix {
        if let tag = CVBufferCopyAttachment(buffer, kCVImageBufferYCbCrMatrixKey, nil) as? String {
            if tag == kCVImageBufferYCbCrMatrix_ITU_R_601_4 as String { return .bt601 }
            if tag == kCVImageBufferYCbCrMatrix_ITU_R_709_2 as String { return .bt709 }
        }
        // Untagged video follows the usual rule: high definition is BT.709.
        return max(CVPixelBufferGetWidth(buffer), CVPixelBufferGetHeight(buffer)) >= 1280 ? .bt709 : .bt601
    }
}
