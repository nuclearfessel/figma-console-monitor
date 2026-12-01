import Foundation

enum DotState: Equatable {
    case red, yellow, green
}

struct SelectionNode: Identifiable, Equatable {
    let id: String
    let name: String
    let type: String
    let dims: String
}

struct LogItem: Identifiable, Equatable {
    let id: String
    let time: String
    let body: String
    let level: String
}

struct DriftItem: Identifiable, Equatable {
    let id: String
    let label: String
    let detail: String
    let ruleId: String
    let fileKey: String
    let nodeId: String
    let name: String
    let area: String
    let page: String
    var fixable: Bool = true
    var figmaOnly: Bool = false
    var repairHint: String = ""
    var remActionLabel: String = ""
    var isUntracked: Bool { ruleId == "untracked-component" }
}

struct HealthFinding: Identifiable, Equatable {
    let id: String
    let severity: String
    let label: String
    let cat: String
    let details: String
}

struct InspectionStation: Identifiable, Equatable {
    let id: String
    let label: String
    let detail: String
}

struct LaneChip: Identifiable, Equatable {
    let id: String
    let text: String
    let pass: Bool
}

struct AreaChip: Identifiable, Equatable {
    let id: String
    let text: String
    let pass: Bool
}

struct MonitorSnapshot {
    var apiVersion: Int = -1
    var helperVersion: String = "—"
    var bridgeConnected: Bool = false
    var fileName: String = "No Figma file is sharing yet"
    var fileMeta: String = ""
    var selection: [SelectionNode] = []
    var changes: [LogItem] = []
    var console: [LogItem] = []
}

struct SystemStatusModel {
    var ok: Bool = false
    var impactTitle: String = "System Status not loaded on PC"
    var impactWhere: String = ""
    var impactBody: String = "This monitor needs a synced status pack before it can mirror Check!."
    var impactNext: String = "On the PC run npm run sync-system-status (or update-mcp) after Check!, then refresh."
    var impactLevel: String = ""
    var summaryLine: String = "—"
    var lanes: [LaneChip] = []
    var healthMeta: String = ""
    var healthSource: String = ""
    var healthWaitReason: String = ""
    var healthChips: [LaneChip] = []
    var healthPriority: [HealthFinding] = []
    var healthOther: [HealthFinding] = []
    var healthNotes: [HealthFinding] = []
    var healthAbout: String =
        "Continuous Bridge score for the publisher / Foundations (tokens) library — not Last inspection, and not the focused file. Observe only; burn fail/warning with Check! / Console MCP in the DS."
    var inspectionTitle: String = ""
    var inspectionHeadline: String = ""
    var inspectionDetail: String = ""
    var inspectionPlaceholder: Bool = false
    var inspectionStations: [InspectionStation] = []
    var inspectionMeta: String = ""
    var areas: [AreaChip] = []
    var driftsMeta: String = ""
    var attentionEmpty: Bool = false
    var drifts: [DriftItem] = []
    var liveFixable: [DriftItem] = []
    var liveManual: [DriftItem] = []
    var untracked: [DriftItem] = []
    var snapshotDrifts: [DriftItem] = []
    var canClearUntracked: Bool = true
    var canFixLiveDrifts: Bool = true
}

enum SnapshotParser {
    static func formatTs(_ raw: Int64) -> String {
        let ms: TimeInterval
        if raw > 1_000_000_000_000 {
            ms = TimeInterval(raw) / 1000.0
        } else if raw > 1_000_000_000 {
            ms = TimeInterval(raw)
        } else {
            return ""
        }
        let date = Date(timeIntervalSince1970: ms)
        let f = DateFormatter()
        f.dateStyle = .none
        f.timeStyle = .medium
        return f.string(from: date)
    }

    static func toMillis(_ raw: Int64) -> Int64 {
        if raw > 1_000_000_000_000 { return raw }
        if raw > 1_000_000_000 { return raw * 1000 }
        return 0
    }

    /// Drop Bridge inventory blobs the phone UI never renders (avoids jetsam on file switch).
    static func slimMonitorJson(_ json: [String: Any]) -> [String: Any] {
        var out = json
        for key in [
            "libraryInventories",
            "componentsInventory",
            "variablesInventory",
            "stylesInventory",
            "designInventory",
            "codeConnectInventory",
        ] {
            out.removeValue(forKey: key)
        }
        if let connected = out["connectedFiles"] as? [[String: Any]] {
            out["connectedFiles"] = connected.map { item -> [String: Any] in
                [
                    "fileKey": item["fileKey"] as? String ?? "",
                    "fileName": item["fileName"] as? String ?? "",
                    "isActive": item["isActive"] as? Bool ?? false,
                    "currentPage": item["currentPage"] as? String ?? "",
                ]
            }
        }
        return out
    }

    static func parseSnapshot(_ json: [String: Any], activityClearedAtMs: Int64, messagesClearedAtMs: Int64) -> MonitorSnapshot {
        var snap = MonitorSnapshot()
        snap.apiVersion = json["monitorApiVersion"] as? Int ?? -1
        snap.helperVersion = (json["version"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? "—"
        snap.bridgeConnected = json["bridgeConnected"] as? Bool ?? false

        if let active = json["activeFile"] as? [String: Any] {
            snap.fileName = active["fileName"] as? String ?? "—"
            let page = active["currentPage"] as? String ?? "—"
            var extras = ""
            if let connected = json["connectedFiles"] as? [[String: Any]] {
                let names = connected.compactMap { item -> String? in
                    if item["isActive"] as? Bool == true { return nil }
                    let name = item["fileName"] as? String ?? ""
                    return name.isEmpty ? nil : name
                }
                if !names.isEmpty {
                    extras = "\nAlso open with Bridge: \(names.joined(separator: ", "))"
                }
            }
            snap.fileMeta = "Page: \(page)\(extras)"
        } else {
            snap.fileName = "No Figma file is sharing yet"
            snap.fileMeta = ""
        }

        if let sel = json["selection"] as? [String: Any],
           let nodes = sel["nodes"] as? [[String: Any]] {
            snap.selection = nodes.compactMap { n in
                let id = n["id"] as? String ?? UUID().uuidString
                let name = n["name"] as? String ?? "—"
                let type = n["type"] as? String ?? ""
                let w = (n["width"] as? Double).map { Int($0.rounded()) }
                let h = (n["height"] as? Double).map { Int($0.rounded()) }
                let dims: String
                if let w, let h { dims = " · \(w)×\(h)" } else { dims = "" }
                return SelectionNode(id: id, name: name, type: type, dims: dims)
            }
        }

        if let items = json["documentChanges"] as? [[String: Any]] {
            let start = max(0, items.count - 40)
            var out: [LogItem] = []
            for i in stride(from: items.count - 1, through: start, by: -1) {
                let c = items[i]
                let rawTs = (c["timestamp"] as? Int64)
                    ?? (c["timestamp"] as? Int).map { Int64($0) }
                    ?? 0
                let ts = toMillis(rawTs)
                if activityClearedAtMs > 0 && (ts <= 0 || ts <= activityClearedAtMs) { continue }
                var parts: [String] = []
                if c["hasNodeChanges"] as? Bool == true { parts.append("layers") }
                if c["hasStyleChanges"] as? Bool == true { parts.append("look & style") }
                let what = parts.isEmpty ? "the design" : parts.joined(separator: " and ")
                let count = c["changeCount"] as? Int ?? 0
                var whereText = ""
                if let ids = c["changedNodeIds"] as? [String], !ids.isEmpty {
                    whereText = " Where: \(ids.prefix(4).joined(separator: ", "))"
                }
                out.append(LogItem(
                    id: "chg-\(i)-\(rawTs)",
                    time: formatTs(rawTs),
                    body: "Changed \(what) in Figma (\(count)).\(whereText)",
                    level: "change"
                ))
            }
            snap.changes = out
        }

        if let items = json["consoleLogs"] as? [[String: Any]] {
            let start = max(0, items.count - 50)
            var out: [LogItem] = []
            for i in stride(from: items.count - 1, through: start, by: -1) {
                let l = items[i]
                let rawTs = (l["timestamp"] as? Int64)
                    ?? (l["timestamp"] as? Int).map { Int64($0) }
                    ?? 0
                let ts = toMillis(rawTs)
                if messagesClearedAtMs > 0 && (ts <= 0 || ts <= messagesClearedAtMs) { continue }
                let level = (l["level"] as? String ?? "log").lowercased()
                let msg = l["message"] as? String ?? ""
                out.append(LogItem(
                    id: "log-\(i)-\(rawTs)",
                    time: formatTs(rawTs),
                    body: "[\(level)] \(msg)",
                    level: level
                ))
            }
            snap.console = out
        }

        return snap
    }

    static func parseSystemStatus(_ json: [String: Any]) -> SystemStatusModel {
        var model = SystemStatusModel()
        guard json["ok"] as? Bool == true else {
            return model
        }
        model.ok = true
        let impl = json["implication"] as? [String: Any]
        model.impactLevel = (impl?["level"] as? String ?? "").lowercased()
        model.impactTitle = impl?["title"] as? String ?? "System Status"
        model.impactWhere = impl?["where"] as? String ?? ""
        let meaning = impl?["meaning"] as? String ?? ""
        let next = impl?["next"] as? String ?? ""
        let impactSummary = impl?["summary"] as? String ?? ""
        model.impactBody = !meaning.isEmpty
            ? meaning
            : (model.impactWhere.isEmpty && next.isEmpty ? impactSummary : "")
        model.impactNext = next

        let summary = json["summary"] as? [String: Any]
        let agree = summary?["agreeCount"] as? Int ?? 0
        let total = summary?["total"] as? Int ?? 0
        let drift = summary?["driftCount"] as? Int ?? 0
        let notChecked = summary?["notCheckedCount"] as? Int ?? 0
        let checkedAt = json["checkedAt"] as? String ?? ""
        let checkedLabel: String
        if !checkedAt.isEmpty, let date = ISO8601DateFormatter().date(from: checkedAt) {
            let f = DateFormatter()
            f.dateStyle = .short
            f.timeStyle = .medium
            checkedLabel = f.string(from: date)
        } else if !checkedAt.isEmpty {
            checkedLabel = checkedAt
        } else {
            checkedLabel = "—"
        }

        let liveDrifts = json["liveDrifts"] as? [[String: Any]] ?? []
        let liveCount = liveDrifts.count
        var rest = " surfaces agree"
        if drift > 0 { rest += " · \(drift) with drift" }
        if notChecked > 0 { rest += " · some checks not checked" }
        rest += " · last Check \(checkedLabel)"
        if liveCount > 0 { rest += " · live \(liveCount)" }
        model.summaryLine = "\(agree) of \(total)\(rest)"

        if let actions = json["phoneActions"] as? [String: Any] {
            model.canClearUntracked = actions["clearUntracked"] as? Bool ?? true
            model.canFixLiveDrifts = actions["fixLiveDrifts"] as? Bool ?? true
        }

        if let lanes = json["lanes"] as? [String: Any] {
            let preferred = [
                "contracts", "lintTokens", "docs", "figma",
                "storybookLinks", "interactions", "accessibility",
            ]
            let keys = preferred.filter { lanes[$0] != nil }
                + lanes.keys.filter { !preferred.contains($0) }.sorted()
            model.lanes = keys.compactMap { key in
                guard let raw = lanes[key] else { return nil }
                let value = "\(raw)"
                return LaneChip(id: key, text: "\(key): \(value)", pass: value.lowercased() == "pass")
            }
            // Always surface accessibility once System Status is loaded.
            if !model.lanes.contains(where: { $0.id == "accessibility" }) {
                model.lanes.append(LaneChip(id: "accessibility", text: "accessibility: not-run", pass: false))
            }
        }

        let healthObj = (json["health"] as? [String: Any]) ?? (json["healthSlim"] as? [String: Any])
        if let health = healthObj {
            let statusRaw = health["status"] as? String ?? "unavailable"
            let status = statusRaw == "needs-work" ? "Needs work" : statusRaw
            if let overall = health["overall"] as? Int {
                model.healthMeta = "System Health · \(overall)/100 · \(status)"
            } else if let overall = health["overall"] as? Double {
                model.healthMeta = "System Health · \(Int(overall))/100 · \(status)"
            } else {
                model.healthMeta = "System Health · \(status)"
            }
            var sourceBits: [String] = []
            if let name = health["fileName"] as? String, !name.isEmpty {
                sourceBits.append(name)
            } else if let key = health["fileKey"] as? String, !key.isEmpty {
                sourceBits.append(key)
            }
            if let meta = health["meta"] as? [String: Any] {
                if let vars = meta["variableCount"] as? Int {
                    sourceBits.append("\(vars) vars")
                } else if let vars = meta["variableCount"] as? Double {
                    sourceBits.append("\(Int(vars)) vars")
                }
            }
            model.healthSource = sourceBits.joined(separator: " · ")
            let available = health["available"] as? Bool ?? true
            if !available {
                if let summary = health["summary"] as? [Any],
                   let first = summary.first as? String,
                   !first.isEmpty {
                    model.healthWaitReason = first
                } else {
                    model.healthWaitReason = "Waiting on Foundations Bridge inventory."
                }
            }
            if let cats = health["categories"] as? [[String: Any]] {
                model.healthChips = cats.compactMap { row in
                    let id = row["id"] as? String ?? ""
                    let short = (row["shortLabel"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? id
                    let unavailable = row["unavailable"] as? Bool ?? false
                    let score: String
                    if unavailable || row["score"] == nil || row["score"] is NSNull {
                        score = "n/a"
                    } else if let n = row["score"] as? Int {
                        score = "\(n)"
                    } else if let n = row["score"] as? Double {
                        score = "\(Int(n))"
                    } else {
                        score = "n/a"
                    }
                    let pass: Bool
                    if unavailable { pass = false }
                    else if let n = row["score"] as? Int { pass = n >= 90 }
                    else if let n = row["score"] as? Double { pass = n >= 90 }
                    else { pass = false }
                    guard !short.isEmpty else { return nil }
                    return LaneChip(id: id.isEmpty ? short : id, text: "\(short): \(score)", pass: pass)
                }
            }
            let partitioned = Self.partitionHealthFindings(health)
            model.healthPriority = partitioned.priority
            model.healthOther = partitioned.other
            model.healthNotes = partitioned.notes
        } else {
            model.healthMeta = "System Health · unavailable"
            model.healthWaitReason = "Waiting on Foundations Bridge inventory."
        }

        let inspection = json["inspection"] as? [String: Any]
        let gapUncovered = (json["gapPolicy"] as? [String: Any])?["uncovered"] as? String ?? ""
        let placeholder = inspection == nil || (inspection?["placeholder"] as? Bool == true)
        if inspection != nil || !gapUncovered.isEmpty {
            model.inspectionTitle = "Last inspection"
            model.inspectionPlaceholder = placeholder
            if placeholder {
                model.inspectionHeadline = "No deep inspection on pack yet"
                model.inspectionDetail =
                    "Episodic ds-inspection — not live System Health. Fixture/placeholder only until you run a deep pass and sync into the pack."
                    + (gapUncovered.isEmpty ? "" : "\nPack gap policy → \(gapUncovered)")
                model.inspectionMeta = "Last inspection · No deep inspection on pack yet"
            } else if let inspection {
                var headline: [String] = []
                if let overall = inspection["overall"] as? Int {
                    headline.append("\(overall)/100")
                } else if let overall = inspection["overall"] as? Double {
                    headline.append("\(Int(overall))/100")
                }
                if let status = inspection["status"] as? String, !status.isEmpty {
                    headline.append(status == "needs-work" ? "Needs work" : status)
                }
                if let due = inspection["due"] as? Bool, due {
                    if let overdue = inspection["daysOverdue"] as? Int, overdue > 0 {
                        headline.append("\(overdue)d overdue")
                    } else if let overdue = inspection["daysOverdue"] as? Double, overdue > 0 {
                        headline.append("\(Int(overdue))d overdue")
                    } else {
                        headline.append("Due")
                    }
                }
                model.inspectionHeadline = headline.joined(separator: " · ").isEmpty
                    ? "Deep inspection on pack"
                    : headline.joined(separator: " · ")

                var meta: [String] = []
                if let date = inspection["date"] as? String, !date.isEmpty { meta.append(date) }
                let due = inspection["due"] as? Bool ?? false
                if !due {
                    let age = inspection["ageDays"] as? Int ?? (inspection["ageDays"] as? Double).map(Int.init)
                    let cadence = inspection["cadenceDays"] as? Int ?? (inspection["cadenceDays"] as? Double).map(Int.init) ?? 0
                    if let age, cadence > 0 { meta.append("\(age)/\(cadence)d cadence") }
                }
                if let source = inspection["source"] as? String, !source.isEmpty { meta.append(source) }
                if !gapUncovered.isEmpty { meta.append("gaps → \(gapUncovered)") }
                model.inspectionDetail =
                    "Episodic deep pass — not live System Health"
                    + (meta.isEmpty ? "" : " · \(meta.joined(separator: " · "))")

                if let hints = json["inspectionHints"] as? [[String: Any]], !hints.isEmpty {
                    model.inspectionStations = hints.enumerated().compactMap { idx, h in
                        let label = (h["label"] as? String).flatMap { $0.isEmpty ? nil : $0 }
                            ?? (h["id"] as? String ?? "")
                        guard !label.isEmpty else { return nil }
                        let bits = [
                            h["status"] as? String,
                            (h["score"] as? Int).map(String.init) ?? (h["score"] as? Double).map { "\(Int($0))" },
                            h["actionLabel"] as? String,
                        ].compactMap { $0 }.filter { !$0.isEmpty }
                        return InspectionStation(
                            id: "hint-\(idx)",
                            label: label,
                            detail: bits.joined(separator: " · ")
                        )
                    }
                } else if let stations = inspection["stations"] as? [[String: Any]] {
                    model.inspectionStations = stations.enumerated().compactMap { idx, s in
                        let st = s["status"] as? String ?? ""
                        guard st == "red" || st == "yellow" else { return nil }
                        let label = (s["label"] as? String).flatMap { $0.isEmpty ? nil : $0 }
                            ?? (s["id"] as? String ?? "")
                        guard !label.isEmpty else { return nil }
                        let bits = [
                            st,
                            (s["score"] as? Int).map(String.init) ?? (s["score"] as? Double).map { "\(Int($0))" },
                            s["actionLabel"] as? String,
                        ].compactMap { $0 }.filter { !$0.isEmpty }
                        return InspectionStation(
                            id: "station-\(idx)",
                            label: label,
                            detail: bits.joined(separator: " · ")
                        )
                    }
                }
                model.inspectionMeta = (["Last inspection"] + headline + meta).joined(separator: " · ")
            }
        }

        // Prefer server-ordered `areas` from the loaded status pack (dynamic per system).
        if let areasArr = json["areas"] as? [[String: Any]], !areasArr.isEmpty {
            model.areas = areasArr.compactMap { row in
                let name = row["name"] as? String ?? ""
                let a = row["agreeCount"] as? Int ?? 0
                let t = row["total"] as? Int ?? 0
                let d = row["driftCount"] as? Int ?? 0
                guard !name.isEmpty, t > 0 else { return nil }
                return AreaChip(id: name, text: "\(name) \(a)/\(t)", pass: d == 0)
            }
        } else if let byArea = summary?["byArea"] as? [String: Any] {
            let soft = ["Foundations", "Components", "Patterns", "Recipes", "Guidelines"]
            let order = (summary?["areaOrder"] as? [String]) ?? soft
            let present = byArea.keys.filter { key in
                let t = (byArea[key] as? [String: Any])?["total"] as? Int ?? 0
                return t > 0
            }
            let names = order.filter { present.contains($0) }
                + present.filter { !order.contains($0) }.sorted()
            model.areas = names.compactMap { key in
                guard let area = byArea[key] as? [String: Any] else { return nil }
                let a = area["agreeCount"] as? Int ?? 0
                let t = area["total"] as? Int ?? 0
                let d = area["driftCount"] as? Int ?? 0
                return AreaChip(id: key, text: "\(key) \(a)/\(t)", pass: d == 0 && t > 0)
            }
        }

        func liveItem(_ idx: Int, _ d: [String: Any]) -> DriftItem {
            let legs = (d["legs"] as? [String])?.joined(separator: " · ") ?? ""
            let area = d["area"] as? String ?? ""
            let page = d["page"] as? String ?? ""
            let name = d["name"] as? String ?? ""
            let ruleId = d["ruleId"] as? String ?? ""
            let fileKey = d["fileKey"] as? String ?? ""
            let nodeId = d["nodeId"] as? String ?? ""
            let label: String
            if ruleId == "untracked-component" {
                let pagePart = page.isEmpty ? "—" : page
                label = area.isEmpty ? "\(pagePart) / \(name)" : "\(area) / \(pagePart) / \(name)"
            } else if !area.isEmpty {
                label = "\(area) / \(name)"
            } else {
                label = name
            }
            let summaryText = d["summary"] as? String ?? ""
            let detail = legs.isEmpty ? summaryText : "[\(legs)] — \(summaryText)"
            let fixable = (d["fixable"] as? Bool) ?? (ruleId != "untracked-component")
            let figmaOnly = (d["figmaOnly"] as? Bool) ?? false
            let repairHint = d["repairHint"] as? String ?? ""
            let remAction = ((d["remediation"] as? [String: Any])?["actionLabel"] as? String) ?? ""
            return DriftItem(
                id: "\(ruleId)-\(fileKey)-\(nodeId)-\(name)-\(idx)",
                label: label,
                detail: detail,
                ruleId: ruleId,
                fileKey: fileKey,
                nodeId: nodeId,
                name: name,
                area: area,
                page: page,
                fixable: fixable,
                figmaOnly: figmaOnly,
                repairHint: repairHint,
                remActionLabel: remAction
            )
        }

        let parsedLive = liveDrifts.enumerated().map { liveItem($0.offset, $0.element) }
        let nonUntracked = parsedLive.filter { !$0.isUntracked }
        model.liveFixable = nonUntracked.filter(\.fixable)
        model.liveManual = nonUntracked.filter { !$0.fixable }
        model.untracked = parsedLive.filter(\.isUntracked)
        model.drifts = parsedLive
        model.driftsMeta = "Attention"
        model.attentionEmpty = liveCount == 0

        let drifts = (summary?["drifts"] as? [[String: Any]]) ?? (json["drifts"] as? [[String: Any]]) ?? []
        if drifts.isEmpty {
            model.snapshotDrifts = []
        } else {
            model.snapshotDrifts = drifts.prefix(8).enumerated().map { idx, d in
                let checks = d["checks"] as? [[String: Any]] ?? []
                let labels = checks.compactMap { $0["label"] as? String }.joined(separator: ", ")
                let area = d["area"] as? String ?? ""
                let name = d["name"] as? String ?? ""
                return DriftItem(
                    id: "snap-\(idx)",
                    label: "\(area) / \(name)",
                    detail: labels.isEmpty ? "Drift" : labels,
                    ruleId: "",
                    fileKey: "",
                    nodeId: "",
                    name: name,
                    area: area,
                    page: ""
                )
            }
        }

        return model
    }

    private static func partitionHealthFindings(_ health: [String: Any]) -> (
        priority: [HealthFinding],
        other: [HealthFinding],
        notes: [HealthFinding]
    ) {
        func row(from obj: [String: Any], fallbackCat: String = "", idPrefix: String) -> HealthFinding? {
            if obj["unavailable"] as? Bool == true { return nil }
            let label = obj["label"] as? String ?? ""
            guard !label.isEmpty else { return nil }
            let sev = obj["severity"] as? String ?? ""
            let cat = (obj["cat"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? fallbackCat
            let details = obj["details"] as? String ?? ""
            return HealthFinding(
                id: "\(idPrefix)-\(sev)-\(label)-\(cat)",
                severity: sev,
                label: label,
                cat: cat,
                details: details
            )
        }

        if let display = health["display"] as? [String: Any] {
            func list(_ key: String) -> [HealthFinding] {
                let arr = display[key] as? [[String: Any]] ?? []
                return arr.enumerated().compactMap { idx, obj in
                    row(from: obj, idPrefix: "\(key)-\(idx)")
                }
            }
            return (list("priority"), list("other"), list("notes"))
        }

        var priority: [HealthFinding] = []
        var other: [HealthFinding] = []
        var notes: [HealthFinding] = []
        let cats = health["categories"] as? [[String: Any]] ?? []
        for (ci, c) in cats.enumerated() {
            let cat = (c["shortLabel"] as? String).flatMap { $0.isEmpty ? nil : $0 }
                ?? (c["label"] as? String).flatMap { $0.isEmpty ? nil : $0 }
                ?? (c["id"] as? String ?? "")
            let findings = c["findings"] as? [[String: Any]] ?? []
            for (fi, f) in findings.enumerated() {
                if f["unavailable"] as? Bool == true { continue }
                let sev = f["severity"] as? String ?? ""
                if sev == "pass" { continue }
                let score: Int
                if let n = f["score"] as? Int { score = n }
                else if let n = f["score"] as? Double { score = Int(n) }
                else { score = 100 }
                if sev == "info" && score >= 100 {
                    if let r = row(from: f, fallbackCat: cat, idPrefix: "note-\(ci)-\(fi)") {
                        notes.append(r)
                    }
                    continue
                }
                guard let r = row(from: f, fallbackCat: cat, idPrefix: "find-\(ci)-\(fi)") else { continue }
                if sev == "fail" || sev == "warning" {
                    priority.append(r)
                } else {
                    other.append(r)
                }
            }
        }
        return (priority, other, notes)
    }
}
