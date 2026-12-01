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
    var isUntracked: Bool { ruleId == "untracked-component" }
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
    var healthChips: [LaneChip] = []
    var inspectionMeta: String = ""
    var areas: [AreaChip] = []
    var driftsMeta: String = ""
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
            let status = health["status"] as? String ?? "unavailable"
            if let overall = health["overall"] as? Int {
                model.healthMeta = "System Health \(overall)/100 · \(status)"
            } else if let overall = health["overall"] as? Double {
                model.healthMeta = "System Health \(Int(overall))/100 · \(status)"
            } else {
                model.healthMeta = "System Health · \(status)"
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
        }

        var inspectionBits: [String] = []
        if let inspection = json["inspection"] as? [String: Any] {
            inspectionBits.append("Last inspection")
            if let date = inspection["date"] as? String, !date.isEmpty {
                inspectionBits.append(date)
            }
            if let overall = inspection["overall"] as? Int {
                inspectionBits.append("\(overall)/100")
            } else if let overall = inspection["overall"] as? Double {
                inspectionBits.append("\(Int(overall))/100")
            }
            if let status = inspection["status"] as? String, !status.isEmpty {
                inspectionBits.append(status == "needs-work" ? "needs work" : status)
            }
            if let due = inspection["due"] as? Bool, due {
                if let overdue = inspection["daysOverdue"] as? Int, overdue > 0 {
                    inspectionBits.append("\(overdue)d overdue")
                } else if let overdue = inspection["daysOverdue"] as? Double, overdue > 0 {
                    inspectionBits.append("\(Int(overdue))d overdue")
                } else {
                    inspectionBits.append("due")
                }
            }
        }
        if let gap = json["gapPolicy"] as? [String: Any],
           let uncovered = gap["uncovered"] as? String,
           !uncovered.isEmpty {
            if inspectionBits.isEmpty { inspectionBits.append("Last inspection") }
            inspectionBits.append("gaps → \(uncovered)")
        }
        model.inspectionMeta = inspectionBits.joined(separator: " · ")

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
                repairHint: repairHint
            )
        }

        let parsedLive = liveDrifts.enumerated().map { liveItem($0.offset, $0.element) }
        let nonUntracked = parsedLive.filter { !$0.isUntracked }
        model.liveFixable = nonUntracked.filter(\.fixable)
        model.liveManual = nonUntracked.filter { !$0.fixable }
        model.untracked = parsedLive.filter(\.isUntracked)
        model.drifts = parsedLive

        if liveCount > 0 {
            model.driftsMeta = "Live drift (libraries · design · code · Storybook · docs)"
        } else {
            let drifts = (summary?["drifts"] as? [[String: Any]]) ?? (json["drifts"] as? [[String: Any]]) ?? []
            if drifts.isEmpty {
                model.driftsMeta = "No live drift · no Check! Drift tags."
                model.snapshotDrifts = []
            } else {
                model.driftsMeta = "Check! snapshot drift (fix toward system source of truth)"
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
        }

        return model
    }
}
