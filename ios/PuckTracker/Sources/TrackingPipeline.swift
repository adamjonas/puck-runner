import Foundation
import CoreGraphics

enum TrackingPipeline {
    static func start(
        cameraManager: CameraManager,
        ballDetector: BallDetector,
        positionClassifier: PositionClassifier,
        webSocketManager: WebSocketManager
    ) {
        cameraManager.onFrame = { [weak ballDetector] frame in
            ballDetector?.processFrame(frame)
        }

        ballDetector.onPositionUpdate = { [weak positionClassifier, weak webSocketManager] position, confidence, pause, timing in
            guard let classifier = positionClassifier,
                  let ws = webSocketManager else { return }

            classifier.update(position: position, confidence: pause == nil ? confidence : 0,
                              at: timing.captureTs / 1000)
            ws.send(makeTrackingMessage(
                position: position,
                confidence: confidence,
                pause: pause,
                classifier: classifier,
                timing: timing
            ))
        }

        cameraManager.requestPermission()

        let host = UserDefaults.standard.string(forKey: "serverHost") ?? "192.168.1.100"
        webSocketManager.connect(host: host)
    }

    static func stop(
        cameraManager: CameraManager,
        ballDetector: BallDetector,
        webSocketManager: WebSocketManager
    ) {
        cameraManager.onFrame = nil
        ballDetector.onPositionUpdate = nil
        cameraManager.stopSession()
        webSocketManager.disconnect()
    }

    private static func makeTrackingMessage(
        position: CGPoint,
        confidence: Double,
        pause: TrackingPause?,
        classifier: PositionClassifier,
        timing: DetectionTiming
    ) -> TrackingMessage {
        TrackingMessage(
            type: SharedTrackerConfig.MessageTypes.input,
            ts: Int64(Date().timeIntervalSince1970 * 1000),
            raw: .init(x: position.x, y: position.y),
            lane: classifier.currentLane.rawValue,
            deke: classifier.isDekeActive,
            // Older clients also stop gameplay while a new area is being set up.
            confidence: pause == nil ? confidence : 0,
            trackingPause: pause,
            cameraConfidence: pause == nil ? nil : confidence,
            playerView: true,
            stickhandling: .init(
                active: classifier.stickhandlingActive,
                cooldown: classifier.stickhandlingCoolingDown,
                frequency: classifier.stickhandlingFrequency,
                amplitude: classifier.stickhandlingAmplitude,
                touches: classifier.touches
            ),
            debugTiming: .init(
                frameId: timing.frameId,
                captureTs: timing.captureTs,
                detectDoneTs: timing.detectDoneTs,
                sendTs: 0
            )
        )
    }
}
