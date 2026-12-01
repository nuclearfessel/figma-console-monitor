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
    private var lastActiveFileKey: String?
    private var lastActivePage: String?
    private var lastSelectionSig: String?
    private var statusDebounceTask: Task<Void, Never>?
    /// When true, soft reconnect skips chrome / Get-started flashes (toolbar refresh).
    private var suppressChromeUpdates = false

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

    /// Toolbar refresh — keep pills/status/content on screen; soft-resync in the background.
    func refreshQuietly() {
        guard prefs.isPaired, let base = prefs.baseHttp() else {
            startIfPaired()
            return
        }
        suppressChromeUpdates = liveConnected
        apiMismatch = false
        generation += 1
        let gen = generation
        streamTask?.cancel()
        statusTask?.cancel()
        streamTask = nil
        statusTask = nil

        Task { await fetchSystemStatus(force: true) }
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

    func restart() {
        suppressChromeUpdates = false
        stopStreaming(clearUi: false)
        generation += 1
        let gen = generation
        apiMismatch = false
        lastBridge = nil
        lastActiveFileKey = nil
        lastActivePage = nil
        lastSelectionSig = nil
        statusDebounceTask?.cancel()
        statusDebounceTask = nil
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
                    applyTransientStatus(
                        title: "PC refused the probe",
                        detail: "What changed: HTTP \(http?.statusCode ?? 0) from the relay. Where: desktop monitor. Retrying…",
                        dot: .yellow
                    )
                    try? await Task.sleep(nanoseconds: 1_500_000_000)
                    continue
                }
            } catch {
                guard generation == gen else { return }
                applyTransientStatus(
                    title: "Can't reach your PC yet",
                    detail: "What changed: no answer from \(prefs.host):\(prefs.port) (\(error.localizedDescription)). Where: Wi‑Fi / firewall. Do this: same network as the PC, desktop monitor open, firewall allows 9323. Retrying…",
                    dot: .yellow
                )
                try? await Task.sleep(nanoseconds: 1_200_000_000)
                continue
            }

            if !suppressChromeUpdates {
                statusTitle = "Connected to relay — waiting for live data…"
                statusDetail = "PC link \(prefs.host):\(prefs.port). Opening live stream…"
                dot = .yellow
            }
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
                    suppressChromeUpdates = false
                    statusTitle = "Access code doesn't match"
                    statusDetail = "What changed: the PC rejected the code. Where: the access code field. Do this: copy the code again from the desktop monitor — watch for 0 vs O and 1 vs l."
                    liveConnected = false
                    dot = .red
                    try? await Task.sleep(nanoseconds: 5_000_000_000)
                } else {
                    applyTransientStatus(
                        title: "PC refused the connection",
                        detail: "What changed: the phone request failed (code \(http.statusCode)). Where: desktop monitor. Do this: check phone sharing is on.",
                        dot: .yellow
                    )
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
                applyTransientStatus(
                    title: "Live updates paused",
                    detail: "What changed: the live link stopped. Where: Wi‑Fi to your PC. Do this: wait a moment or tap refresh.",
                    dot: .yellow
                )
            }
        } catch {
            guard generation == gen, !apiMismatch else { return }
            applyTransientStatus(
                title: "Can't reach your PC",
                detail: "What changed: the phone lost contact. Where: your Wi‑Fi. Do this: keep the desktop monitor open and stay on the same network. (\(error.localizedDescription))",
                dot: .red
            )
        }
    }

    private func applyTransientStatus(title: String, detail: String, dot next: DotState) {
        if suppressChromeUpdates { return }
        statusTitle = title
        statusDetail = detail
        liveConnected = false
        dot = next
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
        suppressChromeUpdates = false
        // Drop inventory blobs before parse — file switches push huge MCP payloads
        // that can jetsam the phone app.
        let slim = SnapshotParser.slimMonitorJson(json)
        let parsed = SnapshotParser.parseSnapshot(
            slim,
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

        let active = slim["activeFile"] as? [String: Any]
        let fileKey = active?["fileKey"] as? String ?? ""
        let page = active?["currentPage"] as? String ?? ""
        let selectionSig = Self.selectionSignature(slim)
        let contextChanged =
            (!fileKey.isEmpty && fileKey != lastActiveFileKey)
            || (!page.isEmpty && lastActivePage != nil && page != lastActivePage)
            || (lastSelectionSig != nil && selectionSig != lastSelectionSig)
        if !fileKey.isEmpty { lastActiveFileKey = fileKey }
        if !page.isEmpty { lastActivePage = page }
        lastSelectionSig = selectionSig

        // Match desktop: recompute Check! when the live snapshot context moves.
        scheduleSystemStatusRefresh(immediate: contextChanged)
    }

    private func scheduleSystemStatusRefresh(immediate: Bool) {
        statusDebounceTask?.cancel()
        if immediate {
            Task { await fetchSystemStatus(force: true) }
            return
        }
        statusDebounceTask = Task { [weak self] in
            try? await Task.sleep(nanoseconds: 280_000_000)
            guard !Task.isCancelled else { return }
            await self?.fetchSystemStatus(force: true)
        }
    }

    private static func selectionSignature(_ json: [String: Any]) -> String {
        guard let sel = json["selection"] as? [String: Any],
              let nodes = sel["nodes"] as? [[String: Any]]
        else { return "" }
        return nodes.map { "\($0["id"] as? String ?? ""):\($0["name"] as? String ?? "")" }
            .joined(separator: "|")
    }

    private func fetchSystemStatus(force: Bool = false) async {
        guard let base = prefs.baseHttp() else { return }
        let now = Date().timeIntervalSince1970
        // Backup poll stays gentle; snapshot-driven refreshes always run.
        if !force && now - lastSystemStatusFetch < 8 { return }
        lastSystemStatusFetch = now
        guard let url = URL(string: "\(base)/system-status") else { return }
        var request = URLRequest(url: url)
        request.setValue("Bearer \(prefs.token)", forHTTPHeaderField: "Authorization")
        request.timeoutInterval = 8
        do {
            let (data, response) = try await URLSession.shared.data(for: request)
            guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else { return }
            guard let json = try JSONSerialization.jsonObject(with: data) as? [String: Any] else { return }
            let parsed = SnapshotParser.parseSystemStatus(json)
            // Avoid republishing identical status (chip / impact flicker on quiet refresh).
            if !Self.systemStatusEqual(systemStatus, parsed) {
                systemStatus = parsed
            }
        } catch {
            // keep last known
        }
    }

    private static func systemStatusEqual(_ a: SystemStatusModel, _ b: SystemStatusModel) -> Bool {
        a.ok == b.ok
            && a.impactTitle == b.impactTitle
            && a.impactWhere == b.impactWhere
            && a.impactBody == b.impactBody
            && a.impactNext == b.impactNext
            && a.impactLevel == b.impactLevel
            && a.summaryLine == b.summaryLine
            && a.driftsMeta == b.driftsMeta
            && a.lanes == b.lanes
            && a.healthMeta == b.healthMeta
            && a.healthSource == b.healthSource
            && a.healthWaitReason == b.healthWaitReason
            && a.healthChips == b.healthChips
            && a.healthPriority == b.healthPriority
            && a.healthOther == b.healthOther
            && a.healthNotes == b.healthNotes
            && a.inspectionMeta == b.inspectionMeta
            && a.inspectionTitle == b.inspectionTitle
            && a.inspectionHeadline == b.inspectionHeadline
            && a.inspectionDetail == b.inspectionDetail
            && a.inspectionPlaceholder == b.inspectionPlaceholder
            && a.inspectionStations == b.inspectionStations
            && a.areas == b.areas
            && a.attentionEmpty == b.attentionEmpty
            && a.drifts == b.drifts
            && a.snapshotDrifts == b.snapshotDrifts
            && a.liveFixable == b.liveFixable
            && a.liveManual == b.liveManual
            && a.untracked == b.untracked
            && a.canFixLiveDrifts == b.canFixLiveDrifts
            && a.canClearUntracked == b.canClearUntracked
    }

    func clearUntracked(_ items: [DriftItem]) async {
        guard prefs.baseHttp() != nil, !items.isEmpty else {
            toast = "Select untracked items to clear"
            return
        }
        toast = "Clearing \(items.count)…"
        let entries: [[String: Any?]] = items.map { item in
            [
                "fileKey": item.fileKey.isEmpty ? nil : item.fileKey,
                "nodeId": item.nodeId.isEmpty ? nil : item.nodeId,
                "name": item.name.isEmpty ? nil : item.name,
            ]
        }
        let body: [String: Any] = ["entries": entries.map { dict -> [String: Any] in
            var out: [String: Any] = [:]
            for (k, v) in dict {
                if let v { out[k] = v }
            }
            return out
        }]
        await postAction(path: "/system-status/dismiss-untracked", body: body, successFallback: "Cleared \(items.count)")
    }

    func fixLiveDrifts(_ items: [DriftItem]) async {
        guard prefs.baseHttp() != nil, !items.isEmpty else {
            toast = "Select live drifts to fix"
            return
        }
        toast = "Fixing \(items.count)…"
        let drifts: [[String: Any]] = items.map { item in
            [
                "ruleId": item.ruleId,
                "fileKey": item.fileKey,
                "nodeId": item.nodeId,
                "name": item.name,
                "area": item.area,
            ]
        }
        await postAction(path: "/system-status/fix-live-drifts", body: ["drifts": drifts], successFallback: "Done")
    }

    private func postAction(path: String, body: [String: Any], successFallback: String) async {
        guard let base = prefs.baseHttp(),
              let url = URL(string: "\(base)\(path)"),
              let payload = try? JSONSerialization.data(withJSONObject: body)
        else {
            toast = "Not paired"
            return
        }
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.setValue("Bearer \(prefs.token)", forHTTPHeaderField: "Authorization")
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = payload
        request.timeoutInterval = 60
        do {
            let (data, response) = try await URLSession.shared.data(for: request)
            let http = response as? HTTPURLResponse
            let json = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
            if let status = json?["status"] as? [String: Any] {
                systemStatus = SnapshotParser.parseSystemStatus(status)
            } else {
                await fetchSystemStatus()
            }
            guard let http, (200..<300).contains(http.statusCode) else {
                toast = (json?["message"] as? String)
                    ?? (json?["error"] as? String)
                    ?? "Request failed"
                return
            }
            if let count = json?["count"] as? Int {
                toast = "Cleared \(count)"
            } else if let repaired = json?["repaired"] as? [Any], let failed = json?["failed"] as? [Any] {
                if failed.isEmpty {
                    toast = "Repaired \(repaired.count)"
                } else {
                    toast = "Repaired \(repaired.count) · could not repair \(failed.count)"
                }
            } else {
                toast = successFallback
            }
        } catch {
            toast = error.localizedDescription
        }
    }

}
