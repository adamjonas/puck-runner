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

/// Manages AVFoundation camera capture at up to 60fps, delivering CVPixelBuffer frames via callback.
final class CameraManager: NSObject, ObservableObject {
    let session = AVCaptureSession()

    @Published var permissionStatus: AVAuthorizationStatus = AVCaptureDevice.authorizationStatus(for: .video)
    @Published var isRunning = false
    @Published var isCameraMoving = false
    private let motion = CMMotionManager()

    /// Called on each captured frame with the pixel buffer. Set by ContentView to wire into BallDetector.
    private let callbackLock = NSLock()
    private var frameCallback: ((CapturedFrame) -> Void)?
    var onFrame: ((CapturedFrame) -> Void)? {
        get { callbackLock.lock(); defer { callbackLock.unlock() }; return frameCallback }
        set { callbackLock.lock(); frameCallback = newValue; callbackLock.unlock() }
    }

    private let sessionQueue = DispatchQueue(label: "com.pucktracker.camera", qos: .userInitiated)
    private var isConfigured = false
    private var nextFrameId: Int64 = 0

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
        output.videoSettings = [
            kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA
        ]
        output.alwaysDiscardsLateVideoFrames = true
        output.setSampleBufferDelegate(self, queue: sessionQueue)

        guard session.canAddOutput(output) else {
            for input in session.inputs { session.removeInput(input) }
            return
        }
        session.addOutput(output)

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
            if let camera = (self.session.inputs.first as? AVCaptureDeviceInput)?.device {
                do {
                    try camera.lockForConfiguration()
                    defer { camera.unlockForConfiguration() }
                    // The 720p preset can choose a 30 Hz format on a camera
                    // with a separate 60 Hz format at the same resolution.
                    func supports(_ format: AVCaptureDevice.Format, _ fps: Double) -> Bool {
                        format.videoSupportedFrameRateRanges.contains { $0.minFrameRate <= fps && fps <= $0.maxFrameRate }
                    }
                    if !supports(camera.activeFormat, 60),
                       self.session.canSetSessionPreset(.inputPriority),
                       let fast = camera.formats.first(where: { format in
                           let size = CMVideoFormatDescriptionGetDimensions(format.formatDescription)
                           return size.width == 1280 && size.height == 720 && supports(format, 60)
                       }) {
                        self.session.sessionPreset = .inputPriority
                        camera.activeFormat = fast
                    }
                    if let fps = [60.0, 30.0].first(where: { fps in
                        supports(camera.activeFormat, fps)
                    }) {
                        let duration = CMTime(value: 1, timescale: Int32(fps))
                        camera.activeVideoMinFrameDuration = duration
                        camera.activeVideoMaxFrameDuration = duration
                    }
                    if camera.isFocusModeSupported(.continuousAutoFocus) {
                        camera.focusMode = .continuousAutoFocus
                    }
                    if camera.isExposureModeSupported(.continuousAutoExposure) {
                        camera.exposureMode = .continuousAutoExposure
                    }
                } catch { print("[CameraManager] Camera tuning failed: \(error)") }
            }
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
        let captureTime = presentationTime.isFinite && abs(now - presentationTime) < 1000 ? presentationTime : now
        let capturedFrame = CapturedFrame(
            pixelBuffer: pixelBuffer,
            frameId: nextFrameId,
            captureTs: captureTime
        )
        nextFrameId += 1
        onFrame?(capturedFrame)
    }

    func captureOutput(
        _ output: AVCaptureOutput,
        didDrop sampleBuffer: CMSampleBuffer,
        from connection: AVCaptureConnection
    ) {
        // Frames dropped — acceptable, we just skip
    }
}
