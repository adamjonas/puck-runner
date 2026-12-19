import CoreImage
import UIKit
import Combine

struct DetectionTiming {
    let frameId: Int64
    let captureTs: Double
    let detectDoneTs: Double
}

/// Serial, bounded camera pipeline: drop busy frames instead of building latency.
final class BallDetector: ObservableObject {
    enum DetectionMode: String, CaseIterable { case brightBall, darkPuck }
    @Published var mode: DetectionMode = .brightBall {
        didSet { if mode != oldValue { resetSmoothing() } }
    }
    @Published var smoothedPosition = CGPoint(x: 0.5, y: 0.5)
    @Published var previewPosition = CGPoint(x: 0.5, y: 0.5)
    @Published private(set) var surface: PlayingSurface?
    @Published var quality = TrackingQuality()
    var cameraMoving = false
    var configuringSurface = false
    var awaitingSurface = false
    @Published var confidence: Double = 0
    @Published var frameId: Int64 = -1
    @Published var imageAspectRatio: CGFloat = 16.0 / 9.0
    @Published var hasSelectedTarget = false
    var pause: TrackingPause? {
        TrackingPause.current(marking: configuringSurface, moving: cameraMoving, review: awaitingSurface)
    }
    var onPositionUpdate: ((CGPoint, Double, TrackingPause?, DetectionTiming) -> Void)?

    private let processingQueue = DispatchQueue(label: "com.pucktracker.balldetector", qos: .userInitiated)
    private let frameLock = NSLock()
    private var isProcessing = false
    private var revision = 0
    // Owned exclusively by processingQueue.
    private var core = BallTrackingCore()
    private var filterX: OneEuroFilterState?
    private var filterY: OneEuroFilterState?
    private var lastDetectionTime: Double = 0
    private var selection: CGPoint?

    func processFrame(_ frame: CapturedFrame) {
        frameLock.lock()
        guard !isProcessing else { frameLock.unlock(); return }
        isProcessing = true
        let frameRevision = revision
        processingQueue.async { [weak self] in
            guard let self else { return }
            defer {
                self.frameLock.lock()
                self.isProcessing = false
                self.frameLock.unlock()
            }
            self.detect(frame, revision: frameRevision)
        }
        frameLock.unlock()
    }

    /// Called on the UI thread with normalized landscape preview coordinates.
    func selectTarget(at point: CGPoint) {
        guard (0...1).contains(point.x), (0...1).contains(point.y) else { return }
        resetSmoothing()
        hasSelectedTarget = true
        processingQueue.async { [weak self] in
            self?.selection = CGPoint(x: 1 - point.y, y: point.x)
        }
    }

    func setSurface(_ value: PlayingSurface?) {
        surface = value
        resetSmoothing(keepSelection: true)
    }

    func resetSmoothing(keepSelection: Bool = false) {
        confidence = 0
        quality = TrackingQuality()
        if !keepSelection { hasSelectedTarget = false }
        let selectedMode = mode
        let selectedSurface = surface
        frameLock.lock()
        revision += 1
        processingQueue.async { [weak self] in
            guard let self else { return }
            // A new projection invalidates motion history, but the ball's
            // selected color and a pending tap are still in camera space.
            if keepSelection {
                self.core.reset()
            } else {
                self.core = BallTrackingCore()
                self.selection = nil
            }
            self.core.surface = selectedSurface
            self.core.mode = selectedMode == .brightBall ? .brightBall : .darkPuck
            self.filterX = nil
            self.filterY = nil
            self.lastDetectionTime = 0
        }
        frameLock.unlock()
    }

    private func detect(_ frame: CapturedFrame, revision frameRevision: Int) {
        let buffer = frame.pixelBuffer
        guard CVPixelBufferGetPixelFormatType(buffer) == kCVPixelFormatType_32BGRA,
              CVPixelBufferLockBaseAddress(buffer, .readOnly) == kCVReturnSuccess else {
            publish(frame, position: nil, confidence: 0, aspect: nil, revision: frameRevision)
            return
        }
        defer { CVPixelBufferUnlockBaseAddress(buffer, .readOnly) }
        guard let base = CVPixelBufferGetBaseAddress(buffer) else {
            publish(frame, position: nil, confidence: 0, aspect: nil, revision: frameRevision)
            return
        }
        let pixels = base.assumingMemoryBound(to: UInt8.self)
        let width = CVPixelBufferGetWidth(buffer), height = CVPixelBufferGetHeight(buffer)
        let stride = CVPixelBufferGetBytesPerRow(buffer)
        let time = frame.captureTs / 1000
        if let selection = selection {
            core.select(at: selection, pixels: pixels, width: width, height: height, bytesPerRow: stride)
            self.selection = nil
        }
        let aspect = CGFloat(height) / CGFloat(max(1, width))
        guard let result = core.detect(pixels: pixels, width: width, height: height,
                                       bytesPerRow: stride, timestamp: time) else {
            publish(frame, position: nil, confidence: 0, aspect: aspect, revision: frameRevision)
            return
        }
        let preview = CGPoint(x: result.position.y, y: 1 - result.position.x)
        let mapped = (core.surface ?? .facingPlayer).normalized(preview)
        let x = min(1, max(0, mapped.x)), y = min(1, max(0, mapped.y))
        if filterX == nil || filterY == nil || time - lastDetectionTime > 0.15 {
            filterX = OneEuroFilterState(value: x, timestamp: time)
            filterY = OneEuroFilterState(value: y, timestamp: time)
        }
        let position = CGPoint(x: filterX!.filter(value: x, timestamp: time),
                               y: filterY!.filter(value: y, timestamp: time))
        lastDetectionTime = time
        publish(frame, position: position, confidence: result.confidence, aspect: aspect, revision: frameRevision,
                diameter: result.diameterPixels, stretched: result.stretched)
    }

    private func publish(_ frame: CapturedFrame, position: CGPoint?, confidence: Double,
                         aspect: CGFloat?, revision frameRevision: Int, diameter: Double? = nil, stretched: Bool = false) {
        let brightness = core.sceneBrightness
        let timing = DetectionTiming(frameId: frame.frameId, captureTs: frame.captureTs, detectDoneTs: currentUptimeMs())
        DispatchQueue.main.async { [weak self] in
            guard let self else { return }
            self.frameLock.lock()
            let currentRevision = self.revision
            self.frameLock.unlock()
            guard currentRevision == frameRevision else { return }
            if let position {
                self.smoothedPosition = position
                self.previewPosition = (self.surface ?? .facingPlayer).preview(position)
            }
            self.quality.update(time: frame.captureTs / 1000, confidence: confidence,
                                brightness: brightness, diameter: diameter, stretched: stretched,
                                cameraMoving: self.cameraMoving)
            if let aspect { self.imageAspectRatio = aspect }
            self.confidence = confidence
            self.frameId = frame.frameId
            self.onPositionUpdate?(self.smoothedPosition, confidence, self.pause, timing)
        }
    }
}
