import SwiftUI

/// 4-step calibration: center, left edge, right edge, pull-back.
/// Captures ball positions at each step to set lane thresholds and deke boundaries.
struct CalibrationView: View {
    @EnvironmentObject var ballDetector: BallDetector
    @EnvironmentObject var positionClassifier: PositionClassifier
    @Environment(\.dismiss) private var dismiss

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var currentStep: CalibrationStep = .center
    @State private var centerX: CGFloat?
    @State private var centerY: CGFloat?
    @State private var captureError: String?
    @State private var lastFrameId: Int64 = -1
    @State private var captureStarted = Date()
    @State private var leftX: CGFloat?
    @State private var rightX: CGFloat?
    @State private var pullBackY: CGFloat?
    @State private var isCapturing = false
    @State private var capturedSamples: [CGPoint] = []
    @State private var captureTimer: Timer?
    @State private var showCompleted = false

    private let samplesNeeded = 15  // ~0.5s at 30fps

    enum CalibrationStep: Int, CaseIterable {
        case center = 0
        case leftEdge = 1
        case rightEdge = 2
        case pullBack = 3

        var title: String {
            switch self {
            case .center: return "1 / 4  ·  Center"
            case .leftEdge: return "2 / 4  ·  Left Edge"
            case .rightEdge: return "3 / 4  ·  Right Edge"
            case .pullBack: return "4 / 4  ·  Pull Back"
            }
        }

        var instruction: String {
            switch self {
            case .center:
                return "Place the ball in the CENTER of the playing area and hold it still."
            case .leftEdge:
                return "Move the ball to YOUR LEFT and hold it still."
            case .rightEdge:
                return "Move the ball to YOUR RIGHT and hold it still."
            case .pullBack:
                return "Pull the ball toward your feet into the orange zone. Hold it still."
            }
        }

        var guidePoint: CGPoint {
            switch self {
            case .center: return CGPoint(x: 0.5, y: 0.57)
            case .leftEdge: return CGPoint(x: 0.17, y: 0.57)
            case .rightEdge: return CGPoint(x: 0.83, y: 0.57)
            case .pullBack: return CGPoint(x: 0.5, y: 0.18)
            }
        }
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 16) {
                    HStack(spacing: 6) {
                        ForEach(CalibrationStep.allCases, id: \.rawValue) { step in
                            Capsule().fill(stepColor(for: step)).frame(height: 5)
                        }
                    }
                    .animation(reduceMotion ? nil : .easeOut(duration: 0.22), value: currentStep)
                    .accessibilityHidden(true)

                    if showCompleted {
                        completedView
                    } else {
                        stepView
                    }
                }
                .frame(maxWidth: 760)
                .padding(.horizontal, 22)
                .padding(.vertical, 12)
                .frame(maxWidth: .infinity)
            }
            .background(TrackerPalette.ink.ignoresSafeArea())
            .navigationTitle("Lane calibration")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") {
                        captureTimer?.invalidate()
                        dismiss()
                    }
                }
            }
        }
        .preferredColorScheme(.dark)
        .tint(TrackerPalette.ice)
        .onDisappear { captureTimer?.invalidate(); captureTimer = nil }
    }

    private var stepView: some View {
        HStack(alignment: .center, spacing: 22) {
            VStack(spacing: 10) {
                guide
                HStack(spacing: 12) {
                    Label("Target", systemImage: "scope").foregroundStyle(TrackerPalette.amber)
                    Label("Ball", systemImage: "circle.fill").foregroundStyle(TrackerPalette.ice)
                }
                .font(.caption.bold())
            }
            .frame(maxWidth: 290)
            VStack(alignment: .leading, spacing: 9) {
                Text(currentStep.title)
                    .font(.title2.bold().italic())
                Text(currentStep.instruction)
                    .foregroundStyle(.white.opacity(0.84))
                    .fixedSize(horizontal: false, vertical: true)
                if ballDetector.confidence >= 0.5 {
                    Text("Ball detected  (\(String(format: "%.3f", ballDetector.smoothedPosition.x)), \(String(format: "%.3f", ballDetector.smoothedPosition.y)))")
                        .font(.caption.monospacedDigit())
                        .foregroundStyle(TrackerPalette.ice)
                } else {
                    Text("Keep the ball in view for a clear signal.")
                        .font(.caption)
                        .foregroundStyle(TrackerPalette.amber)
                }

                if let captureError {
                    Text(captureError)
                        .font(.caption)
                        .foregroundStyle(TrackerPalette.amber)
                        .fixedSize(horizontal: false, vertical: true)
                }
                Button(action: startCapture) {
                    HStack {
                        if isCapturing {
                            Text("Hold still  \(capturedSamples.count) / \(samplesNeeded)")
                        } else {
                            Label("Capture position", systemImage: "scope")
                        }
                    }
                    .font(.headline.bold().monospacedDigit())
                    .frame(maxWidth: .infinity, minHeight: 46)
                    .background {
                        ZStack(alignment: .leading) {
                            (ballDetector.confidence < 0.5 || isCapturing ? Color.white.opacity(0.13) : TrackerPalette.fire)
                            if isCapturing {
                                GeometryReader { geo in
                                    TrackerPalette.ice.opacity(0.42)
                                        .frame(width: geo.size.width * CGFloat(capturedSamples.count) / CGFloat(samplesNeeded))
                                }
                            }
                        }
                    }
                    .foregroundStyle(.white)
                    .clipShape(RoundedRectangle(cornerRadius: 10))
                }
                .disabled(isCapturing || ballDetector.confidence < 0.5)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    private var guide: some View {
        GeometryReader { geo in
            let width = geo.size.width
            let height = geo.size.height
            ZStack(alignment: .topLeading) {
                RoundedRectangle(cornerRadius: 14).fill(Color.white.opacity(0.07))
                Rectangle().fill(TrackerPalette.fire.opacity(0.18))
                    .frame(height: height * 0.30)
                    .offset(y: height * 0.70)
                Text("YOU").font(.caption2.bold()).foregroundStyle(TrackerPalette.amber)
                    .position(x: width / 2, y: height - 10)
                ForEach([0.33, 0.67], id: \.self) { fraction in
                    Rectangle().fill(.white.opacity(0.28))
                        .frame(width: 1)
                        .offset(x: width * CGFloat(fraction))
                }
                Image(systemName: "scope")
                    .font(.system(size: 32))
                    .foregroundStyle(TrackerPalette.amber)
                    .position(x: width * currentStep.guidePoint.x,
                              y: height * (1 - currentStep.guidePoint.y))
                    .animation(reduceMotion ? nil : .easeInOut(duration: 0.32), value: currentStep)

                if ballDetector.confidence >= 0.5 {
                    Circle().fill(TrackerPalette.ice)
                        .frame(width: 13, height: 13)
                        .overlay(Circle().stroke(.white, lineWidth: 2))
                        .position(x: ballDetector.smoothedPosition.x * width,
                                  y: (1 - ballDetector.smoothedPosition.y) * height)
                }
            }
            .clipShape(RoundedRectangle(cornerRadius: 14))
            .overlay(RoundedRectangle(cornerRadius: 14).stroke(.white.opacity(0.36)))
        }
        .aspectRatio(1.85, contentMode: .fit)
        .accessibilityHidden(true)
    }

    private var completedView: some View {
        HStack(spacing: 28) {
            VStack(spacing: 15) {
                Image(systemName: "checkmark.circle.fill")
                    .font(.system(size: 52))
                    .foregroundStyle(TrackerPalette.ice)
                Text("Calibration complete")
                    .font(.title3.bold().italic())
                    .multilineTextAlignment(.center)
                Button {
                    applyCalibration()
                    dismiss()
                } label: {
                    Text("Apply & close")
                        .font(.headline)
                        .frame(maxWidth: .infinity, minHeight: 46)
                        .background(TrackerPalette.fire, in: RoundedRectangle(cornerRadius: 10))
                        .foregroundStyle(.white)
                }
            }
            VStack(alignment: .leading, spacing: 10) {
                if let cx = centerX { calibrationRow("Center X", value: cx) }
                if let lx = leftX { calibrationRow("Left edge", value: lx) }
                if let rx = rightX { calibrationRow("Right edge", value: rx) }
                if let py = pullBackY { calibrationRow("Deke Y", value: py) }
            }
            .padding()
            .background(.white.opacity(0.08), in: RoundedRectangle(cornerRadius: 14))
        }
    }

    private func calibrationRow(_ label: String, value: CGFloat) -> some View {
        HStack {
            Text(label)
                .foregroundColor(.secondary)
            Spacer()
            Text(String(format: "%.3f", value))
                .font(.body.monospaced())
        }
    }

    private func stepColor(for step: CalibrationStep) -> Color {
        if showCompleted { return .green }
        if step == currentStep { return TrackerPalette.ice }
        if step.rawValue < currentStep.rawValue { return .green }
        return Color(.systemGray4)
    }

    // MARK: - Capture Logic

    private func startCapture() {
        isCapturing = true
        capturedSamples.removeAll()
        captureError = nil
        lastFrameId = ballDetector.frameId
        captureStarted = Date()

        // Sample the ball position over ~0.5s
        captureTimer = Timer.scheduledTimer(withTimeInterval: 1.0 / 30.0, repeats: true) { _ in
            guard Date().timeIntervalSince(captureStarted) < 6 else {
                captureTimer?.invalidate(); captureTimer = nil; isCapturing = false
                captureError = "Could not capture a steady ball. Check lighting, select the ball, and try again."
                return
            }
            guard ballDetector.frameId != lastFrameId else { return }
            lastFrameId = ballDetector.frameId
            guard ballDetector.confidence >= 0.5 else {
                capturedSamples.removeAll()
                return
            }
            if let first = capturedSamples.first,
               hypot(first.x - ballDetector.smoothedPosition.x, first.y - ballDetector.smoothedPosition.y) > 0.025 {
                capturedSamples.removeAll()
            }
            capturedSamples.append(ballDetector.smoothedPosition)

            if capturedSamples.count >= samplesNeeded {
                captureTimer?.invalidate()
                captureTimer = nil
                finishCapture()
            }
        }
    }

    private func finishCapture() {
        isCapturing = false

        // Average the captured samples
        let avgX = capturedSamples.map(\.x).reduce(0, +) / CGFloat(capturedSamples.count)
        let avgY = capturedSamples.map(\.y).reduce(0, +) / CGFloat(capturedSamples.count)

        switch currentStep {
        case .center:
            centerX = avgX
            centerY = avgY
            currentStep = .leftEdge
        case .leftEdge:
            guard let cx = centerX, avgX < cx - 0.08 else {
                captureError = "Move farther LEFT of the center position, then capture again."
                return
            }
            leftX = avgX
            currentStep = .rightEdge
        case .rightEdge:
            guard let cx = centerX, avgX > cx + 0.08 else {
                captureError = "Move farther RIGHT of the center position, then capture again."
                return
            }
            rightX = avgX
            currentStep = .pullBack
        case .pullBack:
            guard let cy = centerY, avgY < cy - 0.06 else {
                captureError = ballDetector.surface?.playerEdge != nil
                    ? "Pull toward the edge marked YOU. If it moves the wrong way, check Edit area."
                    : "Pull toward your feet. If the dot moves up, choose your side in Playing area."
                return
            }
            pullBackY = avgY
            showCompleted = true
        }
    }

    // MARK: - Apply Calibration

    private func applyCalibration() {
        guard let cx = centerX, let lx = leftX, let rx = rightX, let py = pullBackY else { return }

        // Calculate lane boundaries from calibrated positions
        // Left boundary = midpoint between left edge and center
        // Right boundary = midpoint between center and right edge
        // Add dead zones of ~10% of the gap width

        let leftCenter = (lx + cx) / 2.0
        let rightCenter = (cx + rx) / 2.0

        let deadZoneWidth: CGFloat = 0.03  // ~3% dead zone

        positionClassifier.leftBoundary = leftCenter
        positionClassifier.deadZoneLeftBoundary = leftCenter + deadZoneWidth
        positionClassifier.deadZoneRightBoundary = rightCenter - deadZoneWidth
        positionClassifier.rightBoundary = rightCenter

        // Deke threshold from pull-back position
        // Leave a little travel beyond entry so repeating the captured gesture
        // reliably crosses the threshold, even at the very edge of the floor.
        let pullDistance = (centerY ?? 0.5) - py
        positionClassifier.dekeEnterThreshold = py + 0.2 * pullDistance
        positionClassifier.dekeExitThreshold = py + 0.5 * pullDistance

        // A marked surface is session-only because the camera may move between launches.
        guard ballDetector.surface == nil else { return }

        // Persist calibration
        let defaults = UserDefaults.standard
        defaults.set(Double(positionClassifier.leftBoundary), forKey: "cal_leftBoundary")
        defaults.set(Double(positionClassifier.deadZoneLeftBoundary), forKey: "cal_deadZoneLeft")
        defaults.set(Double(positionClassifier.deadZoneRightBoundary), forKey: "cal_deadZoneRight")
        defaults.set(Double(positionClassifier.rightBoundary), forKey: "cal_rightBoundary")
        defaults.set(Double(positionClassifier.dekeEnterThreshold), forKey: "cal_dekeEnter")
        defaults.set(Double(positionClassifier.dekeExitThreshold), forKey: "cal_dekeExit")
        defaults.set(true, forKey: "cal_playerView")

        print("[Calibration] Applied — left: \(positionClassifier.leftBoundary), right: \(positionClassifier.rightBoundary), deke: \(positionClassifier.dekeEnterThreshold)")
    }
}
