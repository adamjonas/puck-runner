import SwiftUI

/// Settings view for entering the Mac's IP address for WebSocket connection.
struct SettingsView: View {
    @EnvironmentObject var webSocketManager: WebSocketManager
    @EnvironmentObject var ballDetector: BallDetector
    @EnvironmentObject var positionClassifier: PositionClassifier
    @EnvironmentObject var cameraManager: CameraManager
    @Environment(\.dismiss) private var dismiss

    @AppStorage(CalibrationStore.hostKey) private var serverHost = CalibrationStore.defaultHost
    @AppStorage(CalibrationStore.detectionModeKey) private var detectionModeRaw = BallDetector.DetectionMode.brightBall.rawValue
    @AppStorage(CameraManager.highFrameRateKey) private var highFrameRate = false
    @AppStorage(CameraManager.holdSceneKey) private var holdScene = true
    @State private var editingHost: String = ""
    @State private var showResetConfirmation = false

    var body: some View {
        NavigationView {
            Form {
                Section {
                    Picker("Tracking Object", selection: $detectionModeRaw) {
                        Text("Tennis Ball").tag(BallDetector.DetectionMode.brightBall.rawValue)
                        Text("Dark Puck").tag(BallDetector.DetectionMode.darkPuck.rawValue)
                    }
                    .pickerStyle(.segmented)
                    .onChange(of: detectionModeRaw) { newValue in
                        if let newMode = BallDetector.DetectionMode(rawValue: newValue) {
                            ballDetector.mode = newMode
                        }
                    }
                } header: {
                    Text("Detection Mode")
                } footer: {
                    Text(detectionModeRaw == BallDetector.DetectionMode.darkPuck.rawValue
                        ? "Tracks a dark puck on a light surface by finding the darkest cluster."
                        : "Tracks a yellow-green tennis ball using color detection.")
                }

                Section {
                    Toggle("Hold focus and colour while tracking", isOn: $holdScene)
                    Toggle("120 frames a second", isOn: $highFrameRate)
                } header: {
                    Text("Camera")
                } footer: {
                    Text("Holding focus and colour stops a stick or skater crossing the picture from changing how the ball looks. 120 frames a second is used only when this iPhone's camera offers it at 720p, and it needs bright light. It can change what the camera sees, so check the playing area and calibration after switching it.")
                }
                .onChange(of: holdScene) { _ in cameraManager.applySceneHoldSetting() }
                .onChange(of: highFrameRate) { _ in cameraManager.applyFrameRateSetting() }

                Section {
                    VStack(alignment: .leading, spacing: 8) {
                        Text("Server IP Address")
                            .font(.caption)
                            .foregroundColor(.secondary)
                        TextField("e.g. 192.168.1.100", text: $editingHost)
                            .keyboardType(.decimalPad)
                            .autocorrectionDisabled()
                            .textInputAutocapitalization(.never)
                            .font(.body.monospaced())
                            .padding(8)
                            .background(Color(.systemGray6))
                            .cornerRadius(8)
                    }

                    HStack {
                        Text("Port")
                            .foregroundColor(.secondary)
                        Spacer()
                        Text(String(SharedTrackerConfig.WebSocket.port))
                            .font(.body.monospaced())
                            .foregroundColor(.secondary)
                    }

                    HStack {
                        Text("Endpoint")
                            .foregroundColor(.secondary)
                        Spacer()
                        Text(SharedTrackerConfig.WebSocket.trackerPath)
                            .font(.body.monospaced())
                            .foregroundColor(.secondary)
                    }
                } header: {
                    Text("WebSocket Connection")
                } footer: {
                    Text("Enter the IP address of the Mac running the game. The port and endpoint are fixed.")
                }

                Section {
                    HStack {
                        Text("Status")
                        Spacer()
                        HStack(spacing: 6) {
                            Circle()
                                .fill(statusColor)
                                .frame(width: 8, height: 8)
                            Text(webSocketManager.connectionState.rawValue.capitalized)
                                .foregroundColor(.secondary)
                        }
                    }

                    Button("Reconnect Now") {
                        saveAndReconnect()
                    }
                    .disabled(editingHost.isEmpty)
                } header: {
                    Text("Connection Status")
                }

                Section {
                    Button("Reset Calibration to Defaults") {
                        showResetConfirmation = true
                    }
                    .foregroundColor(.red)
                } header: {
                    Text("Calibration")
                } footer: {
                    Text("Resets lane boundaries and deke thresholds to default values from the protocol.")
                }
            }
            .navigationTitle("Settings")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") {
                        saveAndReconnect()
                        dismiss()
                    }
                }
            }
            .onAppear {
                editingHost = serverHost
            }
            .alert("Reset Calibration?", isPresented: $showResetConfirmation) {
                Button("Cancel", role: .cancel) {}
                Button("Reset", role: .destructive) {
                    resetCalibration()
                }
            } message: {
                Text("This will reset all lane boundaries and deke thresholds to their default values.")
            }
        }
    }

    private var statusColor: Color {
        switch webSocketManager.connectionState {
        case .connected: return .green
        case .connecting: return .yellow
        case .disconnected: return .red
        }
    }

    private func saveAndReconnect() {
        let trimmed = editingHost.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        serverHost = trimmed
        webSocketManager.updateHost(trimmed)
    }

    private func resetCalibration() {
        // Resets the running classifier as well as the saved values, so it applies now.
        positionClassifier.resetCalibration()
    }
}
