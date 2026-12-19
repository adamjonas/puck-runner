import Foundation
import Combine

/// Manages WebSocket connection to the game server using URLSessionWebSocketTask.
/// Sends camera-paced TrackingInput JSON. Auto-reconnects with exponential backoff.
final class WebSocketManager: ObservableObject {

    enum ConnectionState: String {
        case connected
        case connecting
        case disconnected
    }

    // MARK: - Published State

    @Published var connectionState: ConnectionState = .disconnected

    // MARK: - Configuration

    private let port = SharedTrackerConfig.WebSocket.port
    private let path = SharedTrackerConfig.WebSocket.trackerPath

    // MARK: - Reconnection (exponential backoff)

    private let initialBackoff: TimeInterval = 1.0
    private let maxBackoff: TimeInterval = 10.0
    private var currentBackoff: TimeInterval = 1.0
    private var reconnectTask: Task<Void, Never>?
    private var shouldReconnect = false

    // MARK: - WebSocket

    private var webSocketTask: URLSessionWebSocketTask?
    private let session: URLSession
    private var host: String = ""
    private let encoder = JSONEncoder()

    // The camera already caps the rate. A second timer would skip adjacent
    // frames whenever callback jitter puts them slightly under 16.7 ms apart.
    private var sendInFlight = false
    private var latestUnsent: TrackingMessage?

    // MARK: - Init

    init() {
        let config = URLSessionConfiguration.default
        config.waitsForConnectivity = true
        config.networkServiceType = .responsiveData
        self.session = URLSession(configuration: config)
    }

    deinit {
        reconnectTask?.cancel()
        webSocketTask?.cancel(with: .goingAway, reason: nil)
        session.invalidateAndCancel()
    }

    // MARK: - Connect / Disconnect

    func connect(host: String) {
        disconnect()
        self.host = host.trimmingCharacters(in: .whitespacesAndNewlines)
        shouldReconnect = true
        currentBackoff = initialBackoff
        establishConnection()
    }

    func disconnect() {
        shouldReconnect = false
        reconnectTask?.cancel()
        reconnectTask = nil
        webSocketTask?.cancel(with: .goingAway, reason: nil)
        webSocketTask = nil
        sendInFlight = false
        latestUnsent = nil
        connectionState = .disconnected
    }

    func updateHost(_ newHost: String) {
        disconnect()
        connect(host: newHost)
    }

    // MARK: - Send

    func send(_ message: TrackingMessage) {
        guard connectionState == .connected, let task = webSocketTask else { return }
        // On Wi-Fi stalls replace any waiting sample with the newest one.
        guard !sendInFlight else { latestUnsent = message; return }
        var outboundMessage = message
        if var timing = outboundMessage.debugTiming {
            timing.sendTs = currentUptimeMs()
            outboundMessage.debugTiming = timing
        }

        do {
            let data = try encoder.encode(outboundMessage)
            guard let jsonString = String(data: data, encoding: .utf8) else { return }
            sendInFlight = true
            task.send(.string(jsonString)) { [weak self] error in
                DispatchQueue.main.async {
                    guard let self, self.webSocketTask === task else { return }
                    self.sendInFlight = false
                    if let error {
                        print("[WebSocket] Send error: \(error.localizedDescription)")
                        self.handleDisconnection()
                    } else if let next = self.latestUnsent {
                        self.latestUnsent = nil
                        if let timing = next.debugTiming, currentUptimeMs() - timing.detectDoneTs < 50 {
                            self.send(next)
                        }
                    }
                }
            }
        } catch {
            print("[WebSocket] Encoding error: \(error)")
        }
    }

    // MARK: - Connection Management

    private func establishConnection() {
        guard shouldReconnect else { return }

        let urlString = "ws://\(host):\(port)\(path)"
        guard let url = URL(string: urlString) else {
            print("[WebSocket] Invalid URL: \(urlString)")
            return
        }

        connectionState = .connecting

        let task = session.webSocketTask(with: url)
        self.webSocketTask = task
        task.resume()

        // Keep receiving clock requests and detect a relay disconnect.
        listenForMessages()

        // Confirm connection by sending a ping
        task.sendPing { [weak self] error in
            DispatchQueue.main.async {
                guard let self, self.webSocketTask === task else { return }
                if let error {
                    print("[WebSocket] Ping failed: \(error.localizedDescription)")
                    self.handleDisconnection()
                } else {
                    self.connectionState = .connected
                    self.currentBackoff = self.initialBackoff
                }
            }
        }
    }

    private func listenForMessages() {
        guard let task = webSocketTask else { return }
        task.receive { [weak self] result in
            DispatchQueue.main.async {
                guard let self, self.webSocketTask === task else { return }
                switch result {
                case .success(let message):
                    if case .string(let text) = message { self.handleReceivedMessage(text) }
                    self.listenForMessages()
                case .failure(let error):
                    print("[WebSocket] Receive error: \(error.localizedDescription)")
                    self.handleDisconnection()
                }
            }
        }
    }

    private func handleReceivedMessage(_ text: String) {
        if let request = ClockSyncRequestMessage.parse(text) {
            sendClockSyncResponse(t1: request.t1)
        }
    }

    private func sendClockSyncResponse(t1: Double) {
        guard connectionState == .connected, let task = webSocketTask, t1.isFinite else { return }

        let response = ClockSyncResponseMessage(
            t1: t1,
            t2: currentUptimeMs()
        )

        do {
            let data = try encoder.encode(response)
            guard let jsonString = String(data: data, encoding: .utf8) else { return }
            task.send(.string(jsonString)) { [weak self] error in
                DispatchQueue.main.async {
                    guard let self, self.webSocketTask === task else { return }
                    if error != nil { self.handleDisconnection() }
                }
            }
        } catch {
            print("[WebSocket] Clock sync encoding error: \(error)")
        }
    }

    // MARK: - Reconnection with Exponential Backoff

    private func handleDisconnection() {
        guard webSocketTask != nil else { return }
        webSocketTask?.cancel(with: .abnormalClosure, reason: nil)
        webSocketTask = nil

        sendInFlight = false
        latestUnsent = nil
        connectionState = .disconnected

        scheduleReconnect()
    }

    private func scheduleReconnect() {
        guard shouldReconnect else { return }

        reconnectTask?.cancel()

        let delay = currentBackoff
        // Exponential backoff: 1s, 2s, 4s, 8s, capped at 10s
        currentBackoff = min(currentBackoff * 2, maxBackoff)

        print("[WebSocket] Reconnecting in \(delay)s...")

        reconnectTask = Task { @MainActor [weak self] in
            try? await Task.sleep(nanoseconds: UInt64(delay * 1_000_000_000))
            guard !Task.isCancelled else { return }
            self?.establishConnection()
        }
    }
}
