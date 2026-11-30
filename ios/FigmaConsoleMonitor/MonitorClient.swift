import Foundation

@MainActor
final class MonitorClient: ObservableObject {
    @Published var statusTitle = "Not connected"
    @Published var statusDetail = "On your PC, open the desktop monitor and turn on phone sharing. Then scan the QR code."
    @Published var dot: DotState = .red
    @Published var liveConnected = false
    @Published var apiMismatch = false
    @Published var snapshot = MonitorSnapshot()
    @Published var systemStatus = SystemStatusModel()
    @Published var toast: String?

    var activityClearedAtMs: Int64 = 0
    var messagesClearedAtMs: Int64 = 0

    private let prefs: Prefs
    private var streamTask: Task<Void, Never>?
    private var statusTask: Task<Void, Never>?
    private var generation = 0
    private var lastSystemStatusFetch: TimeInterval = 0
    private var lastBridge: Bool?

    init(prefs: Prefs) {
        self.prefs = prefs
    }

    func startIfPaired() {
        guard prefs.isPaired else {
            statusTitle = "Need setup"
            statusDetail = "What changed: nothing saved yet. Where: this phone. Do this: enter the PC address and access code from the desktop monitor."
            dot = .red
            liveConnected = false
            return
        }
        restart()
    }

    func restart() {
        stopStreaming(clearUi: false)
        generation += 1
        let gen = generation
        apiMismatch = false
        lastBridge = nil
        liveConnected = false
        statusTitle = "Connecting to your PC…"
        statusDetail = "Reaching \(prefs.host):\(prefs.port) on Wi‑Fi. Keep the desktop monitor open."
        dot = .yellow

        guard let base = prefs.baseHttp() else {
            statusTitle = "Need setup"
            statusDetail = "Scan the QR on the desktop monitor, or enter the Wi‑Fi address and access code."
            dot = .red
            return
        }

        streamTask = Task { [weak self] in
            await self?.probeThenStream(gen: gen, base: base)
        }
        statusTask = Task { [weak self] in
            while let self, !Task.isCancelled {
                try? await Task.sleep(nanoseconds: 12_000_000_000)
                await self.fetchSystemStatus()
            }
        }
    }

    func stop() {
        stopStreaming(clearUi: true)
        statusTitle = "Stopped watching"
        statusDetail = prefs.isPaired
            ? "PC link saved. Tap refresh or re-scan when you want updates again."
            : "Scan the QR from the desktop monitor first."
        dot = .red
        liveConnected = false
    }

    func clearActivity() {
        activityClearedAtMs = Int64(Date().timeIntervalSince1970 * 1000)
        snapshot.changes = []
        toast = "Activity cleared"
    }

    func clearMessages() {
        messagesClearedAtMs = Int64(Date().timeIntervalSince1970 * 1000)
        snapshot.console = []
        toast = "Messages cleared"
    }

    private func stopStreaming(clearUi: Bool) {
        generation += 1
        streamTask?.cancel()
        streamTask = nil
        statusTask?.cancel()
        statusTask = nil
        if clearUi {
            snapshot = MonitorSnapshot()
            systemStatus = SystemStatusModel()
        }
    }

    private func probeThenStream(gen: Int, base: String) async {
        while generation == gen && !Task.isCancelled {
            do {
                var probe = URLRequest(url: URL(string: "\(base)/pair")!)
                probe.timeoutInterval = 3
                let (_, response) = try await URLSession.shared.data(for: probe)
                guard generation == gen else { return }
                let http = response as? HTTPURLResponse
                guard let http, (200..<300).contains(http.statusCode) else {
                    statusTitle = "PC refused the probe"
                    statusDetail = "What changed: HTTP \(http?.statusCode ?? 0) from the relay. Where: desktop monitor. Retrying…"
                    liveConnected = false
                    dot = .yellow
                    try? await Task.sleep(nanoseconds: 1_500_000_000)
                    continue
                }
            } catch {
                guard generation == gen else { return }
                statusTitle = "Can't reach your PC yet"
                statusDetail = "What changed: no answer from \(prefs.host):\(prefs.port) (\(error.localizedDescription)). Where: Wi‑Fi / firewall. Do this: same network as the PC, desktop monitor open, firewall allows 9323. Retrying…"
                liveConnected = false
                dot = .yellow
                try? await Task.sleep(nanoseconds: 1_200_000_000)
                continue
            }

            statusTitle = "Connected to relay — waiting for live data…"
            statusDetail = "PC link \(prefs.host):\(prefs.port). Opening live stream…"
            dot = .yellow
            await openSse(gen: gen, base: base)
            guard generation == gen, !apiMismatch else { return }
            try? await Task.sleep(nanoseconds: 1_200_000_000)
        }
    }

    private func openSse(gen: Int, base: String) async {
        guard let url = URL(string: "\(base)/monitor/stream") else { return }
        var request = URLRequest(url: url)
        request.setValue("Bearer \(prefs.token)", forHTTPHeaderField: "Authorization")
        request.setValue("text/event-stream", forHTTPHeaderField: "Accept")
        request.timeoutInterval = 60 * 60

        do {
            let (bytes, response) = try await URLSession.shared.bytes(for: request)
            guard generation == gen else { return }
            let http = response as? HTTPURLResponse
            guard let http else { return }
            if !(200..<300).contains(http.statusCode) {
                if http.statusCode == 401 {
                    statusTitle = "Access code doesn't match"
                    statusDetail = "What changed: the PC rejected the code. Where: the access code field. Do this: copy the code again from the desktop monitor — watch for 0 vs O and 1 vs l."
                    try? await Task.sleep(nanoseconds: 5_000_000_000)
                } else {
                    statusTitle = "PC refused the connection"
                    statusDetail = "What changed: the phone request failed (code \(http.statusCode)). Where: desktop monitor. Do this: check phone sharing is on."
                    try? await Task.sleep(nanoseconds: 1_500_000_000)
                }
                return
            }

            for try await line in bytes.lines {
                guard generation == gen else { return }
                if line.hasPrefix("data:") {
                    let payload = line.dropFirst(5).trimmingCharacters(in: .whitespaces)
                    guard !payload.isEmpty,
                          let data = payload.data(using: .utf8),
                          let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
                    else { continue }
                    handleSnapshot(json)
                    if apiMismatch { return }
                }
            }
            if generation == gen && !apiMismatch {
                statusTitle = "Live updates paused"
                statusDetail = "What changed: the live link stopped. Where: Wi‑Fi to your PC. Do this: wait a moment or tap refresh."
                liveConnected = false
                dot = .yellow
            }
        } catch {
            guard generation == gen, !apiMismatch else { return }
            statusTitle = "Can't reach your PC"
            statusDetail = "What changed: the phone lost contact. Where: your Wi‑Fi. Do this: keep the desktop monitor open and stay on the same network. (\(error.localizedDescription))"
            liveConnected = false
            dot = .red
        }
    }

    private func handleSnapshot(_ json: [String: Any]) {
        let api = json["monitorApiVersion"] as? Int ?? -1
        let helper = (json["version"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? "—"
        if api != -1 && api != MonitorContract.expectedApiVersion {
            apiMismatch = true
            liveConnected = false
            statusTitle = "Phone app is out of date"
            statusDetail = "Monitor link API mismatch (PC sends \(api), phone expects \(MonitorContract.expectedApiVersion)). Install a phone build that matches the PC release, then re-pair."
            dot = .red
            snapshot.helperVersion = "Helper \(helper) · API \(api) (phone expects \(MonitorContract.expectedApiVersion))"
            stopStreaming(clearUi: false)
            return
        }

        liveConnected = true
        let parsed = SnapshotParser.parseSnapshot(
            json,
            activityClearedAtMs: activityClearedAtMs,
            messagesClearedAtMs: messagesClearedAtMs
        )
        snapshot = parsed
        let bridge = parsed.bridgeConnected
        if bridge {
            statusTitle = "Connected to Figma"
            dot = .green
        } else {
            statusTitle = "Waiting on Figma"
            dot = .yellow
        }
        statusDetail = "PC link ready"
        snapshot.helperVersion = "Helper \(helper)"

        if let last = lastBridge, last != bridge {
            toast = bridge ? "Figma is sharing again" : "Figma stopped sharing"
        }
        lastBridge = bridge

        let now = Date().timeIntervalSince1970
        if now - lastSystemStatusFetch >= 8 {
            Task { await fetchSystemStatus() }
        }
    }

    private func fetchSystemStatus() async {
        guard let base = prefs.baseHttp() else { return }
        lastSystemStatusFetch = Date().timeIntervalSince1970
        guard let url = URL(string: "\(base)/system-status") else { return }
        var request = URLRequest(url: url)
        request.setValue("Bearer \(prefs.token)", forHTTPHeaderField: "Authorization")
        request.timeoutInterval = 8
        do {
            let (data, response) = try await URLSession.shared.data(for: request)
            guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else { return }
            guard let json = try JSONSerialization.jsonObject(with: data) as? [String: Any] else { return }
            systemStatus = SnapshotParser.parseSystemStatus(json)
        } catch {
            // keep last known
        }
    }

}
