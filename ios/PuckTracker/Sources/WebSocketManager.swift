import Foundation
import Combine

/// Manages WebSocket connection to the game server using URLSessionWebSocketTask.
/// Sends camera-paced TrackingInput JSON. Auto-reconnects with exponential backoff.
///
/// The socket has its own serial queue. Samples arrive on it from the detector's
/// queue and completions from the URL session, so sending never waits for the
/// main thread. Only `connectionState` is published there, for the screen.
final class WebSocketManager: ObservableObject {

    enum ConnectionState: String {
        case connected
        case connecting
        case disconnected
    }

    // MARK: - Published State

    @Published private(set) var connectionState: ConnectionState = .disconnected

    // MARK: - Configuration

    private let port = SharedTrackerConfig.WebSocket.port
    private let path = SharedTrackerConfig.WebSocket.trackerPath
    private let initialBackoff: TimeInterval = 1.0
    private let maxBackoff: TimeInterval = 10.0

    // MARK: - Socket queue

    private static let queueKey = DispatchSpecificKey<Bool>()
    private let queue = DispatchQueue(label: "com.pucktracker.websocket", qos: .userInitiated)
    private let session: URLSession
    // Everything below is owned by `queue`.
    private var state: ConnectionState = .disconnected
    private var webSocketTask: URLSessionWebSocketTask?
    private var host: String = ""
    private var currentBackoff: TimeInterval = 1.0
    private var reconnectWork: DispatchWorkItem?
    private var shouldReconnect = false
    private let encoder = JSONEncoder()
    // The camera already caps the rate. A second timer would skip adjacent
    // frames whenever callback jitter puts them slightly under 16.7 ms apart.
    private var outbound = OutboundQueue()

    // MARK: - Init

    init() {
        queue.setSpecific(key: Self.queueKey, value: true)
        let config = URLSessionConfiguration.default
        config.waitsForConnectivity = true
        config.networkServiceType = .responsiveData
        // Completion handlers run on the socket queue as well.
        let callbacks = OperationQueue()
        callbacks.underlyingQueue = queue
        callbacks.maxConcurrentOperationCount = 1
        self.session = URLSession(configuration: config, delegate: nil, delegateQueue: callbacks)
    }

    deinit {
        reconnectWork?.cancel()
        webSocketTask?.cancel(with: .goingAway, reason: nil)
        session.invalidateAndCancel()
    }

    /// Run on the socket queue: at once when already there, otherwise next in line.
    private func onQueue(_ work: @escaping () -> Void) {
        if DispatchQueue.getSpecific(key: Self.queueKey) == true { work() } else { queue.async(execute: work) }
    }

    // MARK: - Connect / Disconnect

    func connect(host: String) {
        queue.async { [weak self] in
            guard let self else { return }
            self.close()
            self.host = host.trimmingCharacters(in: .whitespacesAndNewlines)
            self.shouldReconnect = true
            self.currentBackoff = self.initialBackoff
            self.establishConnection()
        }
    }

    func disconnect() {
        queue.async { [weak self] in self?.close() }
    }

    func updateHost(_ newHost: String) {
        connect(host: newHost)
    }

    private func close() {
        shouldReconnect = false
        reconnectWork?.cancel()
        reconnectWork = nil
        webSocketTask?.cancel(with: .goingAway, reason: nil)
        webSocketTask = nil
        outbound.reset()
        setState(.disconnected)
    }

    private func setState(_ next: ConnectionState) {
        guard state != next else { return }
        state = next
        DispatchQueue.main.async { [weak self] in self?.connectionState = next }
    }

    // MARK: - Send

    /// Called for every camera frame, from the detector's queue.
    func send(_ message: TrackingMessage) {
        queue.async { [weak self] in
            guard let self, self.state == .connected, self.webSocketTask != nil else { return }
            // On a Wi-Fi stall the queue keeps the newest sample, and any lane change or deke before it.
            self.transmit(self.outbound.offer(message, at: currentUptimeMs()))
        }
    }

    private func transmit(_ first: TrackingMessage?) {
        var next = first
        while let message = next {
            if start(message) { return }
            // It could not be encoded. Free the wire for the sample behind it.
            next = outbound.finished(at: currentUptimeMs())
        }
    }

    /// Put one message on the wire. False when it could not be sent at all.
    private func start(_ message: TrackingMessage) -> Bool {
        guard let task = webSocketTask else { return false }
        var outboundMessage = message
        if var timing = outboundMessage.debugTiming {
            timing.sendTs = currentUptimeMs()
            outboundMessage.debugTiming = timing
        }
        guard let data = try? encoder.encode(outboundMessage),
              let jsonString = String(data: data, encoding: .utf8) else {
            print("[WebSocket] Encoding error")
            return false
        }
        task.send(.string(jsonString)) { [weak self] error in
            self?.onQueue {
                guard let self, self.webSocketTask === task else { return }
                if let error {
                    print("[WebSocket] Send error: \(error.localizedDescription)")
                    self.handleDisconnection()
                } else {
                    self.transmit(self.outbound.finished(at: currentUptimeMs()))
                }
            }
        }
        return true
    }

    // MARK: - Connection Management

    private func establishConnection() {
        guard shouldReconnect else { return }

        let urlString = "ws://\(host):\(port)\(path)"
        guard let url = URL(string: urlString) else {
            print("[WebSocket] Invalid URL: \(urlString)")
            return
        }

        setState(.connecting)

        let task = session.webSocketTask(with: url)
        self.webSocketTask = task
        task.resume()

        // Keep receiving clock requests and detect a relay disconnect.
        listenForMessages()

        // Confirm connection by sending a ping
        task.sendPing { [weak self] error in
            self?.onQueue {
                guard let self, self.webSocketTask === task else { return }
                if let error {
                    print("[WebSocket] Ping failed: \(error.localizedDescription)")
                    self.handleDisconnection()
                } else {
                    self.setState(.connected)
                    self.currentBackoff = self.initialBackoff
                }
            }
        }
    }

    private func listenForMessages() {
        guard let task = webSocketTask else { return }
        task.receive { [weak self] result in
            // Read the clock before anything else: this time goes into the reply.
            let received = currentUptimeMs()
            self?.onQueue {
                guard let self, self.webSocketTask === task else { return }
                switch result {
                case .success(let message):
                    if case .string(let text) = message { self.handleReceivedMessage(text, at: received) }
                    self.listenForMessages()
                case .failure(let error):
                    print("[WebSocket] Receive error: \(error.localizedDescription)")
                    self.handleDisconnection()
                }
            }
        }
    }

    private func handleReceivedMessage(_ text: String, at received: Double) {
        if let request = ClockSyncRequestMessage.parse(text) {
            sendClockSyncResponse(t1: request.t1, t2: received)
        }
    }

    private func sendClockSyncResponse(t1: Double, t2: Double) {
        // Receiving the request proves the socket is open, even if the
        // connection ping callback has not reached the queue yet.
        guard let task = webSocketTask, t1.isFinite else { return }
        guard let data = try? encoder.encode(ClockSyncResponseMessage(t1: t1, t2: t2)),
              let jsonString = String(data: data, encoding: .utf8) else {
            print("[WebSocket] Clock sync encoding error")
            return
        }
        task.send(.string(jsonString)) { [weak self] error in
            self?.onQueue {
                guard let self, self.webSocketTask === task else { return }
                if error != nil { self.handleDisconnection() }
            }
        }
    }

    // MARK: - Reconnection with Exponential Backoff

    private func handleDisconnection() {
        guard webSocketTask != nil else { return }
        webSocketTask?.cancel(with: .abnormalClosure, reason: nil)
        webSocketTask = nil

        outbound.reset()
        setState(.disconnected)

        scheduleReconnect()
    }

    private func scheduleReconnect() {
        guard shouldReconnect else { return }

        reconnectWork?.cancel()

        let delay = currentBackoff
        // Exponential backoff: 1s, 2s, 4s, 8s, capped at 10s
        currentBackoff = min(currentBackoff * 2, maxBackoff)

        print("[WebSocket] Reconnecting in \(delay)s...")

        let work = DispatchWorkItem { [weak self] in self?.establishConnection() }
        reconnectWork = work
        queue.asyncAfter(deadline: .now() + delay, execute: work)
    }
}
