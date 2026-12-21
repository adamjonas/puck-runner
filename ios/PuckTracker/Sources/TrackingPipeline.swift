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

        // Runs on the detector's queue for every frame: camera, detector,
        // classifier and socket, with no stop on the main thread.
        ballDetector.onPositionUpdate = { [weak positionClassifier, weak webSocketManager] position, confidence, pause, timing in
            guard let classifier = positionClassifier,
                  let ws = webSocketManager else { return }

            let state = classifier.update(position: position, confidence: confidence,
                                          at: timing.captureTs / 1000, setupPaused: pause != nil)
            ws.send(makeTrackingMessage(
                position: position,
                confidence: confidence,
                pause: pause,
                state: state,
                timing: timing
            ))
        }
        ballDetector.onSceneLock = { [weak cameraManager] held in
            cameraManager?.holdScene(held)
        }

        cameraManager.requestPermission()

        webSocketManager.connect(host: CalibrationStore().host)
    }

    static func stop(
        cameraManager: CameraManager,
        ballDetector: BallDetector,
        webSocketManager: WebSocketManager
    ) {
        cameraManager.onFrame = nil
        ballDetector.onPositionUpdate = nil
        ballDetector.onSceneLock = nil
        cameraManager.stopSession()
        webSocketManager.disconnect()
    }

    private static func makeTrackingMessage(
        position: CGPoint,
        confidence: Double,
        pause: TrackingPause?,
        state: ClassifierCore.Output,
        timing: DetectionTiming
    ) -> TrackingMessage {
        TrackingMessage(
            ts: Int64(Date().timeIntervalSince1970 * 1000),
            raw: .init(x: position.x, y: position.y),
            lane: state.lane,
            deke: state.deke,
            // Older clients also stop gameplay while a new area is being set up.
            confidence: pause == nil ? confidence : 0,
            trackingPause: pause,
            cameraConfidence: pause == nil ? nil : confidence,
            playerView: true,
            stickhandling: .init(
                active: state.stickhandlingActive,
                cooldown: state.stickhandlingCoolingDown,
                frequency: state.stickhandlingFrequency,
                amplitude: state.stickhandlingAmplitude,
                touches: state.touches,
                zoneCrossings: state.zoneCrossings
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
