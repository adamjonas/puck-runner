import SwiftUI
import AVFoundation

enum TrackerPalette {
    static let ink = Color(red: 0.012, green: 0.067, blue: 0.153)
    static let ice = Color(red: 0.27, green: 0.91, blue: 1)
    static let amber = Color(red: 1, green: 0.73, blue: 0.24)
    static let fire = Color(red: 1, green: 0.35, blue: 0.12)
}

// MARK: - Main Content View


struct ContentView: View {
    @EnvironmentObject var cameraManager: CameraManager
    @EnvironmentObject var ballDetector: BallDetector
    @EnvironmentObject var positionClassifier: PositionClassifier
    @EnvironmentObject var webSocketManager: WebSocketManager

    @State private var showSettings = false
    @State private var showCalibration = false
    @State private var markingSurface = false
    @State private var draft = PlayingAreaDraft()
    @State private var areaNeedsReview = false
    @AppStorage(CameraManager.highFrameRateKey) private var highFrameRate = false

    private var moving: Bool { cameraManager.isCameraMoving }
    private var ready: Bool { ballDetector.quality.ready && !areaNeedsReview && !moving }

    var body: some View {
        ZStack {
            TrackerPalette.ink.ignoresSafeArea()
            HStack(spacing: 0) {
                camera
                    .padding(markingSurface ? 15 : 0)
                if markingSurface {
                    AreaControls(draft: $draft, moving: moving, cancel: {
                        markingSurface = false
                    }, apply: { surface in
                        applyArea(surface)
                        markingSurface = false
                    })
                    .frame(width: 186)
                }
            }
            if !markingSurface {
                VStack(spacing: 7) {
                    controls
                    Spacer()
                    setupStatus
                    DebugInfoBar(
                        confidence: ballDetector.confidence,
                        lane: positionClassifier.currentLane,
                        deke: positionClassifier.isDekeActive,
                        stickhandling: positionClassifier.stickhandlingActive,
                        frequency: positionClassifier.stickhandlingFrequency,
                        rawPosition: ballDetector.smoothedPosition,
                        capture: cameraManager.stats,
                        skipped: ballDetector.skippedFrames
                    )
                    .allowsHitTesting(false)
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 7)
            }

            if cameraManager.permissionStatus != .authorized {
                CameraPermissionOverlay(status: cameraManager.permissionStatus)
            }
        }
        .sheet(isPresented: $showSettings) {
            SettingsView()
                .environmentObject(webSocketManager)
                .environmentObject(ballDetector)
                .environmentObject(positionClassifier)
                .environmentObject(cameraManager)
        }
        .sheet(isPresented: $showCalibration) {
            CalibrationView()
                .environmentObject(ballDetector)
                .environmentObject(positionClassifier)
        }
        .onChange(of: highFrameRate) { _ in
            // Another camera format can show a wider or narrower picture. The outline may no longer fit.
            if ballDetector.surface != nil { areaNeedsReview = true }
        }
        .onChange(of: areaNeedsReview) { ballDetector.awaitingSurface = $0 }
        .onChange(of: markingSurface) { ballDetector.configuringSurface = $0 }
        .onChange(of: moving) { isMoving in
            ballDetector.cameraMoving = isMoving
            // Keep the last outline visible for review. Moving the camera
            // must not silently clear the area or the player's orientation.
            if isMoving && ballDetector.surface != nil {
                areaNeedsReview = true
                showCalibration = false
            }
        }
        .onAppear {
            TrackingPipeline.start(
                cameraManager: cameraManager,
                ballDetector: ballDetector,
                positionClassifier: positionClassifier,
                webSocketManager: webSocketManager
            )
        }
        .onDisappear {
            TrackingPipeline.stop(
                cameraManager: cameraManager,
                ballDetector: ballDetector,
                webSocketManager: webSocketManager
            )
        }
    }

    private func applyArea(_ surface: PlayingSurface?) {
        if surface?.corners != ballDetector.surface?.corners ||
            surface?.playerEdge != ballDetector.surface?.playerEdge ||
            surface?.swapSides != ballDetector.surface?.swapSides {
            ballDetector.setSurface(surface)
            positionClassifier.resetCalibration()
        }
        areaNeedsReview = false
    }

    private var camera: some View {
        // Both hit testing and drawing use the uncropped image rectangle.
        GeometryReader { geo in
            let width = min(geo.size.width, geo.size.height * ballDetector.imageAspectRatio)
            let height = width / ballDetector.imageAspectRatio
            ZStack {
                CameraPreviewView(session: cameraManager.session)
                    .allowsHitTesting(false)
                if markingSurface {
                    AreaCanvas(draft: $draft)
                } else {
                    TrackingOverlayView(
                        ballPosition: ballDetector.previewPosition,
                        confidence: ballDetector.confidence,
                        lane: positionClassifier.currentLane,
                        deke: positionClassifier.isDekeActive,
                        leftBoundary: positionClassifier.leftBoundary,
                        leftDeadEnd: positionClassifier.deadZoneLeftBoundary,
                        rightDeadStart: positionClassifier.deadZoneRightBoundary,
                        rightBoundary: positionClassifier.rightBoundary,
                        dekeEnter: positionClassifier.dekeEnterThreshold,
                        dekeExit: positionClassifier.dekeExitThreshold,
                        surface: ballDetector.surface
                    )
                    Color.clear.contentShape(Rectangle()).gesture(SpatialTapGesture().onEnded { event in
                        guard width > 0, height > 0 else { return }
                        ballDetector.selectTarget(at: CGPoint(x: event.location.x / width, y: event.location.y / height))
                    })
                }
            }
            .frame(width: width, height: height)
            .position(x: geo.size.width / 2, y: geo.size.height / 2)
        }
    }

    private var controls: some View {
        HStack(spacing: 9) {
            Button { showSettings = true } label: {
                ConnectionStatusBadge(state: webSocketManager.connectionState)
            }
            .buttonStyle(.plain)
            .accessibilityHint("Open connection settings")
            Spacer()
            Button {
                draft = PlayingAreaDraft(ballDetector.surface)
                markingSurface = true
            } label: {
                Label(ballDetector.surface == nil ? "Playing area" : "Edit area", systemImage: "viewfinder")
            }
            .buttonStyle(.borderedProminent)
            .tint(TrackerPalette.ink)
            if ballDetector.surface != nil {
                Button("Use full frame") { applyArea(nil) }
                    .buttonStyle(.borderedProminent)
                    .tint(TrackerPalette.ink)
            }
            Button { showCalibration = true } label: {
                Image(systemName: "scope")
                    .frame(width: 44, height: 44)
                    .background(TrackerPalette.ink, in: Circle())
            }
            .accessibilityLabel("Calibrate lanes")
            .disabled(areaNeedsReview || moving)
            Button { showSettings = true } label: {
                Image(systemName: "slider.horizontal.3")
                    .frame(width: 44, height: 44)
                    .background(TrackerPalette.ink, in: Circle())
            }
            .accessibilityLabel("Tracker settings")
        }
        .font(.subheadline.weight(.semibold))
        .lineLimit(1)
        .minimumScaleFactor(0.75)
        .foregroundStyle(.white)
    }

    private var setupStatus: some View {
        HStack(spacing: 12) {
            Image(systemName: moving || areaNeedsReview ? "pause.circle.fill" : ready ? "checkmark.circle.fill" : "scope")
                .font(.title3.bold())
                .foregroundStyle(ready ? TrackerPalette.ice : TrackerPalette.amber)
            VStack(alignment: .leading, spacing: 2) {
                if moving || areaNeedsReview {
                    Text("Game input paused").font(.callout.weight(.bold))
                    Text(moving ? "Set the phone down and keep it still." :
                            "Camera moved. Keep the outline if it still fits, or tap Edit area.").font(.caption)
                } else if webSocketManager.connectionState != .connected {
                    Text("Waiting for the Mac").font(.callout.weight(.bold))
                    Text("Tap the connection badge to check the server IP and Wi-Fi.").font(.caption)
                } else {
                    Text(ballDetector.quality.status.rawValue + (ready ? " • Ready" : " • Setup check"))
                        .font(.callout.weight(.bold))
                    Text(ballDetector.quality.advice).font(.caption)
                }
            }
            if areaNeedsReview && !moving {
                Button("Keep area") { areaNeedsReview = false }
                    .font(.subheadline.bold())
                    .buttonStyle(.borderedProminent).tint(TrackerPalette.ice)
                    .foregroundStyle(TrackerPalette.ink)
            } else if ballDetector.hasSelectedTarget && !moving {
                Button("Auto detect") { ballDetector.resetSmoothing() }
                    .font(.subheadline.bold())
                    .foregroundStyle(TrackerPalette.ice)
            }
        }
        .padding(.horizontal, 15)
        .padding(.vertical, 9)
        .foregroundStyle(.white)
        .background(TrackerPalette.ink.opacity(0.94), in: RoundedRectangle(cornerRadius: 14))
        .allowsHitTesting(areaNeedsReview || ballDetector.hasSelectedTarget)
    }
}

// MARK: - Playing area editor

private struct AreaControls: View {
    @Binding var draft: PlayingAreaDraft
    let moving: Bool
    let cancel: () -> Void
    let apply: (PlayingSurface) -> Void

    private var hint: String {
        if moving { return "Set the phone down before applying the outline." }
        if let issue = draft.issue { return issue.message }
        if draft.points.count < 4 { return "Tap the four floor corners in any order. Drag to adjust." }
        if draft.surface == nil { return "Where do you stand? Tap the HERE? tag on the side of the outline nearest your feet." }
        return "Check L and R from where you stand. Tap a different edge to move YOU."
    }

    private var needsSide: Bool { draft.points.count == 4 && draft.issue == nil && draft.surface == nil }
    private var step: String {
        if draft.points.count < 4 { return "Step 1 of 2 · Corners \(draft.points.count)/4" }
        return draft.surface == nil ? "Step 2 of 2 · Your side" : "Ready"
    }
    private var applyLabel: String {
        if draft.points.count < 4 { return "Mark 4 corners first" }
        if draft.issue != nil { return "Fix the outline first" }
        return draft.surface == nil ? "Pick your side first" : "Use area"
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 10) {
                VStack(alignment: .leading, spacing: 2) {
                    Text("Playing area").font(.headline)
                    Text(step).font(.caption.monospacedDigit()).foregroundStyle(TrackerPalette.ice)
                }
                HStack(spacing: 5) {
                    ForEach(0..<4) { i in
                        Capsule().fill(i < draft.points.count ? TrackerPalette.ice : .white.opacity(0.18))
                            .frame(height: 4)
                    }
                }
                Text(hint)
                    .font(.subheadline.weight(.medium))
                    .foregroundStyle(draft.issue != nil || moving || needsSide ? TrackerPalette.amber : Color.white)
                    .fixedSize(horizontal: false, vertical: true)
                HStack {
                    Button("Undo") { draft.undo() }
                    Button("Clear") { draft = PlayingAreaDraft() }
                }
                .disabled(draft.points.isEmpty)
                if draft.surface != nil {
                    Button { draft.flipSides() } label: {
                        Label("Swap L/R", systemImage: "arrow.left.arrow.right")
                    }
                }
                Button {
                    if let chosen = draft.surface { apply(chosen) }
                } label: {
                    Text(applyLabel).lineLimit(1).minimumScaleFactor(0.7).frame(maxWidth: .infinity, minHeight: 24)
                }
                .buttonStyle(.borderedProminent)
                .tint(TrackerPalette.ice)
                .foregroundStyle(TrackerPalette.ink)
                .disabled(draft.surface == nil || moving)
                Button("Cancel", action: cancel)
                    .frame(maxWidth: .infinity, minHeight: 38)
                    .buttonStyle(.plain)
            }
            .padding(.vertical, 12)
            .padding(.horizontal, 10)
        }
        .font(.subheadline.weight(.semibold))
        .buttonStyle(.bordered)
        .foregroundStyle(.white)
        .background(TrackerPalette.ice.opacity(0.07), in: RoundedRectangle(cornerRadius: 16))
    }
}

private struct AreaCanvas: View {
    @Binding var draft: PlayingAreaDraft
    @State private var dragging: Int?

    var body: some View {
        GeometryReader { geo in
            let size = geo.size
            let canvas = { (p: CGPoint) in CGPoint(x: p.x * size.width, y: p.y * size.height) }
            let outline = draft.outline.map(canvas)
            let tint = draft.issue == nil ? TrackerPalette.ice : TrackerPalette.amber
            ZStack(alignment: .topLeading) {
                Rectangle().fill(.black.opacity(0.14))
                if outline.count == 4 {
                    let polygon = Path { path in
                        path.addLines(outline)
                        path.closeSubpath()
                    }
                    polygon.fill(tint.opacity(0.12))
                    polygon.stroke(tint, style: StrokeStyle(lineWidth: 3, lineJoin: .round))
                    if draft.issue == nil {
                        ForEach(0..<4) { i in
                            let a = outline[i], b = outline[(i + 1) % 4]
                            let selected = draft.playerEdge == i
                            if selected {
                                Path { path in path.move(to: a); path.addLine(to: b) }
                                    .stroke(TrackerPalette.amber, lineWidth: 6)
                            }
                            Button { draft.chooseEdge(i) } label: {
                                Group {
                                    if selected {
                                        Text("YOU").font(.caption.bold()).padding(.horizontal, 7)
                                    } else if draft.playerEdge == nil {
                                        // Until a side is chosen, every edge asks the question.
                                        Label("HERE?", systemImage: "person.fill")
                                            .font(.caption.bold()).padding(.horizontal, 8)
                                    } else {
                                        Image(systemName: "person.fill").font(.caption)
                                    }
                                }
                                .frame(minWidth: 28, minHeight: 28)
                                .foregroundStyle(selected ? TrackerPalette.ink : .white)
                                .background(selected ? TrackerPalette.amber : TrackerPalette.ink, in: Capsule())
                                .overlay(Capsule().stroke(selected || draft.playerEdge == nil ? TrackerPalette.amber : TrackerPalette.ice, lineWidth: 1.5))
                                .frame(minWidth: 44, minHeight: 44)
                                .contentShape(Rectangle())
                            }
                            .buttonStyle(.plain)
                            .accessibilityLabel("Stand at edge \(i + 1)")
                            .position(x: (a.x + b.x) * 0.5, y: (a.y + b.y) * 0.5)
                        }
                    }
                    if let surface = draft.surface {
                        PlayerGuides(surface: surface, size: size)
                            .allowsHitTesting(false)
                    }
                }
                ForEach(draft.points.indices, id: \.self) { index in
                    Circle().fill(TrackerPalette.ink)
                        .overlay(Circle().strokeBorder(tint, lineWidth: 3))
                        .overlay(Text("\(index + 1)").font(.caption.bold()).foregroundStyle(.white))
                        .frame(width: 28, height: 28)
                        .position(canvas(draft.points[index]))
                        .allowsHitTesting(false)
                }
            }
            .contentShape(Rectangle())
            .simultaneousGesture(DragGesture(minimumDistance: 0).onChanged { value in
                if dragging == nil {
                    dragging = draft.handle(at: value.startLocation, size: size)
                }
                if let i = dragging, size.width > 0, size.height > 0 {
                    let p = CGPoint(x: value.location.x / size.width, y: value.location.y / size.height)
                    draft.move(i, to: p)
                }
            }.onEnded { value in
                defer { dragging = nil }
                guard dragging == nil, size.width > 0, size.height > 0 else { return }
                let p = CGPoint(x: value.location.x / size.width, y: value.location.y / size.height)
                if draft.points.count < 4 {
                    draft.place(CGPoint(x: min(1, max(0, p.x)), y: min(1, max(0, p.y))))
                } else if let i = draft.edge(at: value.location, size: size) {
                    draft.chooseEdge(i)
                }
            })
        }
    }
}

/// Labels are projected onto the same floor plane as the game lanes.
private struct PlayerGuides: View {
    let surface: PlayingSurface
    let size: CGSize

    var body: some View {
        ForEach(0..<2) { i in
            let p = surface.preview(CGPoint(x: i == 0 ? 0.17 : 0.83, y: 0.48))
            Text(i == 0 ? "L" : "R")
                .font(.headline.bold())
                .foregroundStyle(.white)
                .frame(width: 30, height: 30)
                .background(TrackerPalette.ink.opacity(0.88), in: Circle())
                .position(x: p.x * size.width, y: p.y * size.height)
        }
    }
}

// MARK: - Camera Preview (UIViewRepresentable)

struct CameraPreviewView: UIViewRepresentable {
    let session: AVCaptureSession

    func makeUIView(context: Context) -> CameraPreviewUIView {
        let view = CameraPreviewUIView()
        view.previewLayer.session = session
        return view
    }

    func updateUIView(_ uiView: CameraPreviewUIView, context: Context) {
        uiView.previewLayer.session = session
        uiView.setNeedsLayout()
    }
}

final class CameraPreviewUIView: UIView {
    let previewLayer = AVCaptureVideoPreviewLayer()

    override init(frame: CGRect) {
        super.init(frame: frame)
        commonInit()
    }

    required init?(coder: NSCoder) {
        super.init(coder: coder)
        commonInit()
    }

    private func commonInit() {
        previewLayer.videoGravity = .resizeAspect
        layer.addSublayer(previewLayer)
    }

    override func layoutSubviews() {
        super.layoutSubviews()

        // Keep the preview in portrait capture space, then rotate it into the app's landscape UI.
        if let connection = previewLayer.connection, connection.isVideoOrientationSupported {
            connection.videoOrientation = .portrait
        }

        previewLayer.setAffineTransform(.identity)
        previewLayer.bounds = CGRect(origin: .zero, size: CGSize(width: bounds.height, height: bounds.width))
        previewLayer.position = CGPoint(x: bounds.midX, y: bounds.midY)
        previewLayer.setAffineTransform(CGAffineTransform(rotationAngle: -.pi / 2))
    }
}

// MARK: - Tracking Overlay

struct TrackingOverlayView: View {
    let ballPosition: CGPoint
    let confidence: Double
    let lane: Lane
    let deke: Bool
    let leftBoundary: CGFloat
    let leftDeadEnd: CGFloat
    let rightDeadStart: CGFloat
    let rightBoundary: CGFloat
    let dekeEnter: CGFloat
    let dekeExit: CGFloat

    let surface: PlayingSurface?

    var body: some View {
        GeometryReader { geo in
            let project: (CGFloat, CGFloat) -> CGPoint = { x, y in
                let p = (surface ?? .facingPlayer).preview(CGPoint(x: x, y: y))
                return CGPoint(x: p.x * geo.size.width, y: p.y * geo.size.height)
            }
            Path { path in
                path.move(to: project(0, 0)); path.addLine(to: project(1, 0))
                path.addLine(to: project(1, 1)); path.addLine(to: project(0, 1)); path.closeSubpath()
            }.stroke(Color.cyan.opacity(surface == nil ? 0 : 0.8), lineWidth: 2)
            ForEach([leftBoundary, leftDeadEnd, rightDeadStart, rightBoundary], id: \.self) { x in
                Path { path in path.move(to: project(x, 0)); path.addLine(to: project(x, 1)) }
                    .stroke(Color.white.opacity(0.45), style: StrokeStyle(lineWidth: 1, dash: [5, 5]))
            }
            ForEach([dekeEnter, dekeExit], id: \.self) { y in
                Path { path in path.move(to: project(0, y)); path.addLine(to: project(1, y)) }
                    .stroke(Color.orange.opacity(0.7), style: StrokeStyle(lineWidth: 1, dash: [8, 4]))
            }
            if let surface, surface.playerEdge != nil {
                Path { path in path.move(to: project(0, 0)); path.addLine(to: project(1, 0)) }
                    .stroke(TrackerPalette.amber, lineWidth: 4)
                Text("YOU")
                    .font(.caption2.bold())
                    .foregroundStyle(TrackerPalette.ink)
                    .padding(.horizontal, 7).padding(.vertical, 3)
                    .background(TrackerPalette.amber, in: Capsule())
                    .position(project(0.5, 0))
                PlayerGuides(surface: surface, size: geo.size)
            }
            if confidence > SharedTrackerConfig.Confidence.classify {
                BallReticle(confidence: confidence, color: crosshairColor)
                    .position(x: ballPosition.x * geo.size.width, y: ballPosition.y * geo.size.height)
            }
        }
        .allowsHitTesting(false)
    }

    private var crosshairColor: Color {
        if deke { return TrackerPalette.fire }
        switch lane {
        case .left: return TrackerPalette.ice
        case .center: return .green
        case .right: return TrackerPalette.amber
        }
    }
}

// Animation is local to this symbol. The parent places it on the current
// preview point, outside the animation, so it never trails a fast reversal.
private struct BallReticle: View {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    let confidence: Double
    let color: Color
    @State private var appeared = false

    var body: some View {
        let locked = confidence >= SharedTrackerConfig.Confidence.solid
        ZStack {
            Circle()
                .stroke(.black.opacity(0.62), lineWidth: 5)
                .frame(width: 34, height: 34)
            Circle()
                .trim(from: 0, to: min(1, max(0, CGFloat(confidence))))
                .stroke(locked ? color : TrackerPalette.amber, style: StrokeStyle(lineWidth: 3, lineCap: .round))
                .rotationEffect(.degrees(-90))
                .frame(width: 34, height: 34)
            ForEach(0..<4, id: \.self) { i in
                Capsule()
                    .fill(.white)
                    .frame(width: 2, height: 7)
                    .offset(y: -22)
                    .rotationEffect(.degrees(Double(i) * 90))
            }
            .scaleEffect(appeared && locked ? 1 : 1.17)
            .animation(reduceMotion ? nil : .easeOut(duration: 0.18), value: appeared && locked)
        }
        .frame(width: 54, height: 54)
        .shadow(color: .black.opacity(0.8), radius: 1)
        .onAppear { appeared = true }
        .accessibilityHidden(true)
    }
}

// MARK: - Connection Status Badge

struct ConnectionStatusBadge: View {
    let state: WebSocketManager.ConnectionState

    var body: some View {
        HStack(spacing: 6) {
            Circle()
                .fill(statusColor)
                .frame(width: 8, height: 8)
            Text(statusText)
                .font(.caption)
                .foregroundColor(.white)
        }
        .padding(.horizontal, 10)
        .padding(.vertical, 6)
        .background(TrackerPalette.ink.opacity(0.93), in: Capsule())
    }

    private var statusColor: Color {
        switch state {
        case .connected: return .green
        case .connecting: return .yellow
        case .disconnected: return .red
        }
    }

    private var statusText: String {
        switch state {
        case .connected: return "Connected"
        case .connecting: return "Connecting..."
        case .disconnected: return "Disconnected"
        }
    }
}

// MARK: - Debug Info Bar

struct DebugInfoBar: View {
    let confidence: Double
    let lane: Lane
    let deke: Bool
    let stickhandling: Bool
    let frequency: Double
    let rawPosition: CGPoint
    /// What the camera delivered in the last second, and frames lost since it started.
    let capture: CaptureStats
    /// Frames that arrived while the detector was still reading the one before.
    let skipped: Int

    var body: some View {
        HStack(spacing: 12) {
            HStack(alignment: .bottom, spacing: 2) {
                ForEach(0..<5, id: \.self) { index in
                    RoundedRectangle(cornerRadius: 1)
                        .fill(confidence > Double(index) / 5 ? TrackerPalette.ice : .white.opacity(0.22))
                        .frame(width: 4, height: CGFloat(index * 2 + 5))
                }
            }
            .accessibilityHidden(true)
            Text("Conf. \(String(format: "%.0f%%", confidence * 100))")
            Divider().frame(height: 14)
            Text("Lane " + lane.rawValue.capitalized)
                .foregroundStyle(TrackerPalette.ice)
            if deke {
                Text("DEKE").foregroundStyle(TrackerPalette.amber)
            }
            if stickhandling {
                Text("Stickhandling \(String(format: "%.1f Hz", frequency))")
                    .foregroundStyle(TrackerPalette.ice)
            }
            Spacer(minLength: 0)
            Text("\(capture.framesPerSecond) fps")
            if capture.dropped + skipped > 0 {
                Text("\(capture.dropped + skipped) missed")
                    .foregroundStyle(TrackerPalette.amber)
                    .accessibilityLabel("\(capture.dropped) frames dropped by the camera, \(skipped) skipped by the detector")
            }
            Text("(\(String(format: "%.2f", rawPosition.x)), \(String(format: "%.2f", rawPosition.y)))")
                .monospaced()
        }
        .font(.caption.weight(.semibold).monospacedDigit())
        .lineLimit(1)
        .minimumScaleFactor(0.75)
        .foregroundStyle(.white)
        .padding(.horizontal, 14)
        .padding(.vertical, 7)
        .background(TrackerPalette.ink.opacity(0.9), in: RoundedRectangle(cornerRadius: 10))
    }
}

// MARK: - Camera Permission Overlay

struct CameraPermissionOverlay: View {
    let status: AVAuthorizationStatus

    var body: some View {
        ZStack {
            LinearGradient(
                colors: [Color(red: 0.03, green: 0.16, blue: 0.29), TrackerPalette.ink],
                startPoint: .topLeading, endPoint: .bottomTrailing
            )
            .ignoresSafeArea()
            ScrollView {
                HStack(spacing: 26) {
                    Image("TrackerMark")
                        .resizable()
                        .frame(width: 106, height: 106)
                        .clipShape(RoundedRectangle(cornerRadius: 23, style: .continuous))
                        .overlay(RoundedRectangle(cornerRadius: 23).stroke(.white.opacity(0.18)))
                        .accessibilityHidden(true)
                    VStack(alignment: .leading, spacing: 10) {
                        Text("PUCK TRACKER")
                            .font(.caption.weight(.bold))
                            .tracking(2)
                            .foregroundStyle(TrackerPalette.ice)
                        Text(titleText)
                            .font(.title.bold().italic())
                            .foregroundStyle(.white)
                        Text(bodyText)
                            .font(.body)
                            .foregroundStyle(.white.opacity(0.84))

                        if status == .denied || status == .restricted {
                            Button("Open Settings") {
                                if let url = URL(string: UIApplication.openSettingsURLString) {
                                    UIApplication.shared.open(url)
                                }
                            }
                            .buttonStyle(.borderedProminent)
                            .tint(TrackerPalette.fire)
                        }
                    }
                }
                .frame(maxWidth: 580)
                .padding(26)
                .frame(maxWidth: .infinity)
            }
            .fixedSize(horizontal: false, vertical: true)
        }
    }

    private var titleText: String {
        switch status {
        case .notDetermined: return "Camera Access Required"
        case .denied: return "Camera Access Denied"
        case .restricted: return "Camera Restricted"
        default: return "Camera Unavailable"
        }
    }

    private var bodyText: String {
        switch status {
        case .notDetermined:
            return "PuckTracker needs camera access to track the ball position. Please grant access when prompted."
        case .denied:
            return "Camera access was denied. Please enable it in Settings to use PuckTracker."
        case .restricted:
            return "Camera access is restricted on this device. PuckTracker cannot function without camera access."
        default:
            return "An unexpected camera state occurred."
        }
    }
}
