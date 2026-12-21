import AVFoundation
import UIKit
import CoreMotion

func currentUptimeMs() -> Double {
    ProcessInfo.processInfo.systemUptime * 1000
}

struct CapturedFrame {
    let pixelBuffer: CVPixelBuffer
    let frameId: Int64
    let captureTs: Double
}

/// What the camera is really delivering, for the on-screen diagnostics.
struct CaptureStats: Equatable {
    /// Frames delivered in the last second.
    var framesPerSecond = 0
    /// Frames the camera has discarded since it started because the app had not taken the one before.
    var dropped = 0
}

/// Manages AVFoundation camera capture at 60fps (120 on request), delivering CVPixelBuffer frames via callback.
final class CameraManager: NSObject, ObservableObject {
    /// Settings, read each time the camera is tuned.
    static let highFrameRateKey = "highFrameRate"
    static let holdSceneKey = "holdSceneWhileTracking"
    let session = AVCaptureSession()

    @Published var permissionStatus: AVAuthorizationStatus = AVCaptureDevice.authorizationStatus(for: .video)
    @Published var isRunning = false
    @Published var isCameraMoving = false
    @Published private(set) var stats = CaptureStats()
    private let motion = CMMotionManager()

    /// Called on each captured frame with the pixel buffer. Set by ContentView to wire into BallDetector.
    private let callbackLock = NSLock()
    private var frameCallback: ((CapturedFrame) -> Void)?
    var onFrame: ((CapturedFrame) -> Void)? {
        get { callbackLock.lock(); defer { callbackLock.unlock() }; return frameCallback }
        set { callbackLock.lock(); frameCallback = newValue; callbackLock.unlock() }
    }

    private let sessionQueue = DispatchQueue(label: "com.pucktracker.camera", qos: .userInitiated)
    // Owned by sessionQueue.
    private var isConfigured = false
    private var nextFrameId: Int64 = 0
    private var framesSinceStats = 0
    private var droppedFrames = 0
    private var statsSince = 0.0
    private var shutter = ShutterPolicy()
    private var sceneHeld = false
    /// True while the camera is on a format chosen for 120 frames a second.
    private var usingHighSpeedFormat = false

    private var camera: AVCaptureDevice? {
        (session.inputs.first as? AVCaptureDeviceInput)?.device
    }

    // MARK: - Permission

    func requestPermission() {
        let status = AVCaptureDevice.authorizationStatus(for: .video)
        permissionStatus = status

        switch status {
        case .authorized:
            configureAndStart()
        case .notDetermined:
            AVCaptureDevice.requestAccess(for: .video) { [weak self] granted in
                DispatchQueue.main.async {
                    self?.permissionStatus = granted ? .authorized : .denied
                    if granted {
                        self?.configureAndStart()
                    }
                }
            }
        case .denied, .restricted:
            break
        @unknown default:
            break
        }
    }

    // MARK: - Session Configuration

    private func configureAndStart() {
        sessionQueue.async { [weak self] in
            guard let self else { return }
            if !self.isConfigured { self.configureSession() }
            self.startSession()
        }
    }

    private func configureSession() {
        guard !isConfigured else { return }
        session.beginConfiguration()
        defer { session.commitConfiguration() }

        session.sessionPreset = .hd1280x720

        // Camera input — prefer wide-angle back camera
        guard let camera = AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: .back) else {
            print("[CameraManager] No back camera available")
            return
        }

        do {
            let input = try AVCaptureDeviceInput(device: camera)
            guard session.canAddInput(input) else { return }
            session.addInput(input)
        } catch {
            print("[CameraManager] Failed to configure camera: \(error)")
            return
        }

        // Video output
        let output = AVCaptureVideoDataOutput()
        output.alwaysDiscardsLateVideoFrames = true
        output.setSampleBufferDelegate(self, queue: sessionQueue)

        guard session.canAddOutput(output) else {
            for input in session.inputs { session.removeInput(input) }
            return
        }
        session.addOutput(output)

        // Ask for the camera's own YCbCr layout. BGRA makes the phone convert every
        // frame and doubles the bytes the detector reads. The detector takes either.
        let layouts = [kCVPixelFormatType_420YpCbCr8BiPlanarFullRange,
                       kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange,
                       kCVPixelFormatType_32BGRA]
        let layout = layouts.first { output.availableVideoPixelFormatTypes.contains($0) } ?? kCVPixelFormatType_32BGRA
        output.videoSettings = [kCVPixelBufferPixelFormatTypeKey as String: layout]

        // Keep captured buffers in portrait camera space.
        // The detector and preview each rotate into the app's landscape coordinate space explicitly.
        if let connection = output.connection(with: .video) {
            if connection.isVideoOrientationSupported {
                connection.videoOrientation = .portrait
            }
            if connection.isVideoStabilizationSupported {
                connection.preferredVideoStabilizationMode = .off
            }
        }

        isConfigured = true
    }

    func startSession() {
        sessionQueue.async { [weak self] in
            guard let self, self.isConfigured, !self.session.isRunning else { return }
            // Configure the negotiated format after committing the session preset.
            self.tune()
            self.statsSince = currentUptimeMs()
            self.framesSinceStats = 0
            self.session.startRunning()
            DispatchQueue.main.async {
                self.isRunning = true
                if self.motion.isGyroAvailable {
                    self.motion.gyroUpdateInterval = 0.1
                    var movingSince: TimeInterval?
                    self.motion.startGyroUpdates(to: .main) { [weak self] data, _ in
                        guard let data else { return }
                        let rate = data.rotationRate
                        if sqrt(rate.x * rate.x + rate.y * rate.y + rate.z * rate.z) > 0.12 {
                            movingSince = movingSince ?? data.timestamp
                            self?.isCameraMoving = data.timestamp - movingSince! >= 0.25
                        } else {
                            movingSince = nil
                            self?.isCameraMoving = false
                        }
                    }
                }
            }
        }
    }

    func stopSession() {
        sessionQueue.async { [weak self] in
            guard let self, self.session.isRunning else { return }
            self.session.stopRunning()
            DispatchQueue.main.async {
                self.isRunning = false
                self.motion.stopGyroUpdates()
                self.isCameraMoving = false
                self.stats = CaptureStats()
            }
        }
    }

    // MARK: - Tuning

    /// The frame-rate setting changed. This can change the camera's format, and with it the picture's edges.
    func applyFrameRateSetting() {
        sessionQueue.async { [weak self] in
            guard let self, self.isConfigured else { return }
            self.tune()
            self.applySceneHold()
        }
    }

    /// The setting that allows holding focus and white balance changed.
    func applySceneHoldSetting() {
        sessionQueue.async { [weak self] in
            guard let self, self.isConfigured else { return }
            self.applySceneHold()
        }
    }

    /// Hold focus and white balance while the ball is being followed, so a stick
    /// or a skater crossing the picture cannot pull focus or shift the ball's colour.
    func holdScene(_ hold: Bool) {
        sessionQueue.async { [weak self] in
            guard let self, self.isConfigured else { return }
            self.sceneHeld = hold
            self.applySceneHold()
        }
    }

    /// Frame rate, shutter, focus and exposure for the format the session chose. Runs on `sessionQueue`.
    private func tune() {
        guard let camera else { return }
        let fast = UserDefaults.standard.bool(forKey: Self.highFrameRateKey)
        // Leaving 120 fps: go back to the camera's standard 720p format, not a slowed high-speed one.
        if !fast, usingHighSpeedFormat, session.canSetSessionPreset(.hd1280x720) {
            session.sessionPreset = .hd1280x720
            usingHighSpeedFormat = false
        }
        do {
            try camera.lockForConfiguration()
            defer { camera.unlockForConfiguration() }
            func supports(_ format: AVCaptureDevice.Format, _ fps: Double) -> Bool {
                format.videoSupportedFrameRateRanges.contains { $0.minFrameRate <= fps && fps <= $0.maxFrameRate }
            }
            for fps in fast ? [120.0, 60.0, 30.0] : [60.0, 30.0] {
                if !supports(camera.activeFormat, fps) {
                    // The 720p preset can choose a slower format on a camera
                    // with a faster one at the same resolution.
                    let choices = camera.formats.filter { format in
                        let size = CMVideoFormatDescriptionGetDimensions(format.formatDescription)
                        return size.width == 1280 && size.height == 720 && supports(format, fps)
                    }
                    let fullRange = choices.first {
                        CMFormatDescriptionGetMediaSubType($0.formatDescription) == kCVPixelFormatType_420YpCbCr8BiPlanarFullRange
                    }
                    guard let format = fullRange ?? choices.first, session.canSetSessionPreset(.inputPriority) else { continue }
                    session.sessionPreset = .inputPriority
                    camera.activeFormat = format
                    usingHighSpeedFormat = fps > 60
                }
                let duration = CMTime(value: 1, timescale: Int32(fps))
                camera.activeVideoMinFrameDuration = duration
                camera.activeVideoMaxFrameDuration = duration
                break
            }
            if !sceneHeld, camera.isFocusModeSupported(.continuousAutoFocus) {
                camera.focusMode = .continuousAutoFocus
            }
            if camera.isExposureModeSupported(.continuousAutoExposure) {
                camera.exposureMode = .continuousAutoExposure
            }
            capShutter(camera)
        } catch { print("[CameraManager] Camera tuning failed: \(error)") }
    }

    /// Limit the shutter time automatic exposure may pick. The camera makes up
    /// the light with gain. Call with the camera locked for configuration.
    private func capShutter(_ camera: AVCaptureDevice) {
        let format = camera.activeFormat
        let least = CMTimeGetSeconds(format.minExposureDuration), most = CMTimeGetSeconds(format.maxExposureDuration)
        guard least.isFinite, most.isFinite, least > 0, least < most else { return }
        let wanted = shutter.usesShort ? ShutterPolicy.short : ShutterPolicy.long
        // A value outside the format's range is an error, so the ends of the range are used as given.
        camera.activeMaxExposureDuration = wanted <= least ? format.minExposureDuration
            : wanted >= most ? format.maxExposureDuration
            : CMTime(seconds: wanted, preferredTimescale: 1_000_000)
    }

    /// Once a second: is there light enough for the short shutter?
    private func reviewShutter() {
        guard let camera, camera.activeFormat.maxISO > 0 else { return }
        var next = shutter
        let changed = next.review(gain: Double(camera.iso / camera.activeFormat.maxISO),
                                  offset: Double(camera.exposureTargetOffset)) != shutter.usesShort
        // A change takes effect only once the camera has accepted it.
        guard !changed || (try? camera.lockForConfiguration()) != nil else { return }
        shutter = next
        guard changed else { return }
        capShutter(camera)
        camera.unlockForConfiguration()
    }

    private func applySceneHold() {
        guard let camera else { return }
        let allowed = UserDefaults.standard.object(forKey: Self.holdSceneKey) as? Bool ?? true
        let hold = sceneHeld && allowed
        guard (try? camera.lockForConfiguration()) != nil else { return }
        defer { camera.unlockForConfiguration() }
        if hold {
            if camera.isFocusModeSupported(.locked) { camera.focusMode = .locked }
            if camera.isWhiteBalanceModeSupported(.locked) { camera.whiteBalanceMode = .locked }
        } else {
            if camera.isFocusModeSupported(.continuousAutoFocus) { camera.focusMode = .continuousAutoFocus }
            if camera.isWhiteBalanceModeSupported(.continuousAutoWhiteBalance) {
                camera.whiteBalanceMode = .continuousAutoWhiteBalance
            }
        }
    }
}

// MARK: - AVCaptureVideoDataOutputSampleBufferDelegate

extension CameraManager: AVCaptureVideoDataOutputSampleBufferDelegate {
    func captureOutput(
        _ output: AVCaptureOutput,
        didOutput sampleBuffer: CMSampleBuffer,
        from connection: AVCaptureConnection
    ) {
        guard let pixelBuffer = CMSampleBufferGetImageBuffer(sampleBuffer) else { return }
        let now = currentUptimeMs()
        let presentationTime = CMTimeGetSeconds(CMSampleBufferGetPresentationTimeStamp(sampleBuffer)) * 1000
        let captureTime = presentationTime.isFinite && (0..<1000).contains(now - presentationTime) ? presentationTime : now
        let capturedFrame = CapturedFrame(
            pixelBuffer: pixelBuffer,
            frameId: nextFrameId,
            captureTs: captureTime
        )
        nextFrameId += 1
        onFrame?(capturedFrame)

        framesSinceStats += 1
        if now - statsSince >= 1000 {
            let latest = CaptureStats(framesPerSecond: Int((Double(framesSinceStats) * 1000 / (now - statsSince)).rounded()),
                                      dropped: droppedFrames)
            statsSince = now
            framesSinceStats = 0
            DispatchQueue.main.async { [weak self] in
                if self?.stats != latest { self?.stats = latest }
            }
            reviewShutter()
        }
    }

    func captureOutput(
        _ output: AVCaptureOutput,
        didDrop sampleBuffer: CMSampleBuffer,
        from connection: AVCaptureConnection
    ) {
        // The camera discards a frame when the one before is still in this queue.
        // Skipping is right, but a rising count means the phone cannot keep up.
        droppedFrames += 1
    }
}
