import SwiftUI

struct StatusView: View {
    @ObservedObject var client: MonitorClient
    var onScan: () -> Void
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        ScrollView {
            VStack(spacing: 0) {
                if !client.liveConnected {
                    MonitorSection(title: "Get started") {
                        Text(client.statusDetail)
                            .font(.system(size: 13))
                            .foregroundStyle(Sds.muted(scheme))
                            .lineSpacing(4)
                        Button("Scan QR from PC", action: onScan)
                            .buttonStyle(PrimaryButtonStyle())
                            .padding(.top, 10)
                    }
                    SectionGap()
                }

                MonitorSection(title: "System Status (Check!)") {
                    SystemStatusContent(client: client, onScan: onScan, showGetStartedInline: false)
                }

                SectionGap()

                MonitorSection(title: "File you're in") {
                    ActiveFileContent(client: client)
                }

                SectionGap()

                MonitorSection(title: "What's selected") {
                    SelectionContent(client: client)
                }
            }
            .padding(.bottom, 24)
        }
        .background(Sds.bg(scheme))
    }
}

struct BridgeOfflineHero: View {
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("Nothing connected via Desktop Bridge.")
                .font(.system(size: 18, weight: .semibold))
                .tracking(-0.32)
                .foregroundStyle(Sds.text(scheme))
            Text(
                "Open a Figma file, run Desktop Bridge, then press refresh. There is nothing to monitor until Bridge is sharing."
            )
            .font(.system(size: 12, weight: .medium))
            .foregroundStyle(Sds.muted(scheme))
            .lineSpacing(3)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

struct SystemStatusContent: View {
    @ObservedObject var client: MonitorClient
    var onScan: () -> Void
    /// When true (wide pane), show get-started inside this body if disconnected.
    var showGetStartedInline: Bool = true
    @Environment(\.colorScheme) private var scheme

    @State private var selectedLive: Set<String> = []
    @State private var selectedUntracked: Set<String> = []
    @State private var liveSelectAll = false
    @State private var untrackedSelectAll = false

    private var bridgeLive: Bool {
        client.liveConnected && client.snapshot.bridgeConnected
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            if showGetStartedInline, !client.liveConnected {
                Text(client.statusDetail)
                    .font(.system(size: 13))
                    .foregroundStyle(Sds.muted(scheme))
                    .lineSpacing(4)
                Button("Scan QR from PC", action: onScan)
                    .buttonStyle(PrimaryButtonStyle())
            }

            if !bridgeLive {
                BridgeOfflineHero()
            } else {
            VStack(alignment: .leading, spacing: 8) {
                Text(client.systemStatus.impactTitle)
                    .font(.system(size: 13, weight: .semibold))
                    .foregroundStyle(Sds.text(scheme))
                if !client.systemStatus.impactWhere.isEmpty {
                    Text(client.systemStatus.impactWhere)
                        .font(.system(size: 12))
                        .foregroundStyle(Sds.muted(scheme))
                        .lineSpacing(3)
                }
                if !client.systemStatus.impactBody.isEmpty {
                    Text(client.systemStatus.impactBody)
                        .font(.system(size: 13))
                        .foregroundStyle(Sds.text(scheme))
                        .lineSpacing(4)
                }
                if !client.systemStatus.impactNext.isEmpty {
                    Divider().background(Sds.line(scheme))
                    VStack(alignment: .leading, spacing: 4) {
                        Text("WHAT TO DO")
                            .font(.system(size: 11, weight: .semibold))
                            .tracking(0.4)
                            .foregroundStyle(Sds.muted(scheme))
                        Text(client.systemStatus.impactNext)
                            .font(.system(size: 13))
                            .foregroundStyle(Sds.text(scheme))
                            .lineSpacing(4)
                    }
                }
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 10)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(impactBackground, in: RoundedRectangle(cornerRadius: 8, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: 8, style: .continuous)
                    .stroke(impactBorder, lineWidth: 1)
            )

            // Health → inspection → Attention → Catalog (same info as desktop; stacked for phone)
            if client.systemStatus.ok, !client.systemStatus.healthMeta.isEmpty {
                Text(client.systemStatus.healthMeta)
                    .font(.system(size: 13, weight: .semibold))
                    .foregroundStyle(Sds.text(scheme))
            }
            if client.systemStatus.ok {
            if !client.systemStatus.healthSource.isEmpty {
                Text(client.systemStatus.healthSource)
                    .font(.system(size: 12))
                    .foregroundStyle(Sds.muted(scheme))
            }
            if !client.systemStatus.healthWaitReason.isEmpty {
                Text(client.systemStatus.healthWaitReason)
                    .font(.system(size: 12))
                    .foregroundStyle(Sds.muted(scheme))
            }
            if !client.systemStatus.healthChips.isEmpty {
                chipFlow(client.systemStatus.healthChips.map { ($0.text, $0.pass) })
            }
            ForEach(client.systemStatus.healthPriority) { f in
                healthFindingRow(f)
            }
            if !client.systemStatus.healthOther.isEmpty {
                Text(
                    client.systemStatus.healthPriority.isEmpty
                        ? "\(client.systemStatus.healthOther.count) note\(client.systemStatus.healthOther.count == 1 ? "" : "s")"
                        : "\(client.systemStatus.healthOther.count) more finding\(client.systemStatus.healthOther.count == 1 ? "" : "s")"
                )
                .font(.system(size: 12, weight: .semibold))
                .foregroundStyle(Sds.muted(scheme))
                .padding(.top, 4)
                ForEach(client.systemStatus.healthOther) { f in
                    healthFindingRow(f)
                }
            }
            if !client.systemStatus.healthMeta.isEmpty {
                Text("About this score — \(client.systemStatus.healthAbout)")
                    .font(.system(size: 11))
                    .foregroundStyle(Sds.muted(scheme))
                    .lineSpacing(3)
                    .padding(.top, 4)
            }
            if !client.systemStatus.healthNotes.isEmpty {
                Text("Profile notes")
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundStyle(Sds.text(scheme))
                    .padding(.top, 4)
                ForEach(client.systemStatus.healthNotes) { n in
                    VStack(alignment: .leading, spacing: 2) {
                        Text(n.label)
                            .font(.system(size: 12, weight: .medium))
                            .foregroundStyle(Sds.text(scheme))
                        if !n.details.isEmpty {
                            Text(n.details)
                                .font(.system(size: 11))
                                .foregroundStyle(Sds.muted(scheme))
                        }
                    }
                }
            }

            if !client.systemStatus.inspectionTitle.isEmpty {
                VStack(alignment: .leading, spacing: 4) {
                    Text(client.systemStatus.inspectionTitle)
                        .font(.system(size: 13, weight: .semibold))
                        .foregroundStyle(Sds.text(scheme))
                    if !client.systemStatus.inspectionHeadline.isEmpty {
                        Text(client.systemStatus.inspectionHeadline)
                            .font(.system(size: 12))
                            .foregroundStyle(Sds.muted(scheme))
                    }
                    if !client.systemStatus.inspectionDetail.isEmpty {
                        Text(client.systemStatus.inspectionDetail)
                            .font(.system(size: 12))
                            .foregroundStyle(Sds.muted(scheme))
                            .lineSpacing(3)
                    }
                    if !client.systemStatus.inspectionStations.isEmpty {
                        Text(
                            "\(client.systemStatus.inspectionStations.count) station gap\(client.systemStatus.inspectionStations.count == 1 ? "" : "s")"
                        )
                        .font(.system(size: 12, weight: .semibold))
                        .foregroundStyle(Sds.muted(scheme))
                        .padding(.top, 2)
                        ForEach(client.systemStatus.inspectionStations) { s in
                            VStack(alignment: .leading, spacing: 2) {
                                Text(s.label)
                                    .font(.system(size: 12, weight: .semibold))
                                    .foregroundStyle(Sds.text(scheme))
                                if !s.detail.isEmpty {
                                    Text(s.detail)
                                        .font(.system(size: 11))
                                        .foregroundStyle(Sds.muted(scheme))
                                }
                            }
                        }
                    }
                }
                .padding(.top, 4)
            }

            Text(client.systemStatus.driftsMeta.isEmpty ? "Attention" : client.systemStatus.driftsMeta)
                .font(.system(size: 13, weight: .semibold))
                .foregroundStyle(Sds.text(scheme))
                .padding(.top, 6)

            if client.systemStatus.attentionEmpty {
                Text("No live drift across design, code, Storybook, or docs.")
                    .font(.system(size: 12))
                    .foregroundStyle(Sds.muted(scheme))
            } else if !client.systemStatus.liveFixable.isEmpty
                || !client.systemStatus.liveManual.isEmpty
                || !client.systemStatus.untracked.isEmpty
            {
                Text("Live drift (libraries · design · code · Storybook · docs)")
                    .font(.system(size: 12))
                    .foregroundStyle(Sds.muted(scheme))
            }

            if !client.systemStatus.liveFixable.isEmpty {
                DriftActionSection(
                    title: "Fixable · \(client.systemStatus.liveFixable.count)",
                    hint: "Fix repairs contracts/stubs on the PC.",
                    items: client.systemStatus.liveFixable,
                    selected: $selectedLive,
                    selectAll: $liveSelectAll,
                    actionTitle: "Fix selected",
                    enabled: client.systemStatus.canFixLiveDrifts,
                    onAction: {
                        let items = client.systemStatus.liveFixable.filter { selectedLive.contains($0.id) }
                        Task { await client.fixLiveDrifts(items) }
                    }
                )
            }

            if !client.systemStatus.liveManual.isEmpty {
                Text("Needs Figma or sync · \(client.systemStatus.liveManual.count)")
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundStyle(Sds.text(scheme))
                Text("Library publish/subscribe or token export — Fix cannot repair these.")
                    .font(.system(size: 11))
                    .foregroundStyle(Sds.muted(scheme))
                ForEach(client.systemStatus.liveManual) { d in
                    HStack(alignment: .top, spacing: 8) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(d.label)
                                .font(.system(size: 12, weight: .semibold))
                                .foregroundStyle(Sds.text(scheme))
                            Text(d.detail.isEmpty ? d.repairHint : d.detail)
                                .font(.system(size: 11))
                                .foregroundStyle(Sds.muted(scheme))
                        }
                        Spacer(minLength: 4)
                        StatusChip(
                            text: d.remActionLabel.isEmpty
                                ? (d.figmaOnly ? "Figma" : "Manual")
                                : d.remActionLabel,
                            pass: false
                        )
                    }
                }
            }

            if !client.systemStatus.untracked.isEmpty {
                DriftActionSection(
                    title: "Untracked · \(client.systemStatus.untracked.count)",
                    hint: "In the Components file, but not in a contract. Clear hides them on this PC.",
                    items: client.systemStatus.untracked,
                    selected: $selectedUntracked,
                    selectAll: $untrackedSelectAll,
                    actionTitle: "Clear selected",
                    enabled: client.systemStatus.canClearUntracked,
                    onAction: {
                        let items = client.systemStatus.untracked.filter { selectedUntracked.contains($0.id) }
                        Task { await client.clearUntracked(items) }
                    }
                )
            }

            Text("Catalog")
                .font(.system(size: 13, weight: .semibold))
                .foregroundStyle(Sds.text(scheme))
                .padding(.top, 8)

            Text(client.systemStatus.summaryLine)
                .font(.system(size: 13))
                .foregroundStyle(Sds.text(scheme))
                .lineSpacing(4)

            chipFlow(client.systemStatus.lanes.map { ($0.text, $0.pass) })
            areaGrid(client.systemStatus.areas)

            if !client.systemStatus.snapshotDrifts.isEmpty {
                Text("Check! lane drift (\(client.systemStatus.snapshotDrifts.count))")
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundStyle(Sds.text(scheme))
                    .padding(.top, 4)
                ForEach(client.systemStatus.snapshotDrifts) { d in
                    (Text(d.label).fontWeight(.semibold) + Text(" — \(d.detail)"))
                        .font(.system(size: 12))
                        .foregroundStyle(Sds.text(scheme))
                }
            }
            } // client.systemStatus.ok
            } // bridgeLive
        }
        .onChange(of: client.systemStatus.liveFixable.map(\.id).joined(separator: "|")) { _ in
            selectedLive = []
            liveSelectAll = false
        }
        .onChange(of: client.systemStatus.untracked.map(\.id).joined(separator: "|")) { _ in
            selectedUntracked = []
            untrackedSelectAll = false
        }
    }

    @ViewBuilder
    private func chipFlow(_ items: [(String, Bool)]) -> some View {
        if !items.isEmpty {
            FlexibleChipWrap(items: items)
        }
    }

    @ViewBuilder
    private func healthFindingRow(_ f: HealthFinding) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            HStack(alignment: .firstTextBaseline, spacing: 6) {
                Text(f.severity.isEmpty ? "note" : f.severity)
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundStyle(Sds.text(scheme))
                Text(f.label)
                    .font(.system(size: 12))
                    .foregroundStyle(Sds.text(scheme))
            }
            let detail = [f.cat, f.details].filter { !$0.isEmpty }.joined(separator: " · ")
            if !detail.isEmpty {
                Text(detail)
                    .font(.system(size: 11))
                    .foregroundStyle(Sds.muted(scheme))
            }
        }
        .padding(.top, 4)
    }

    @ViewBuilder
    private func areaGrid(_ areas: [AreaChip]) -> some View {
        // Order already comes from the status pack (`areas` / areaOrder) — do not re-filter
        // through a hardcoded Forms/Sections list that drops Patterns/Recipes.
        if !areas.isEmpty {
            LazyVGrid(columns: [GridItem(.flexible(), spacing: 8), GridItem(.flexible(), spacing: 8)], spacing: 8) {
                ForEach(areas) { area in
                    let count = area.text
                        .replacingOccurrences(of: area.id, with: "")
                        .trimmingCharacters(in: .whitespaces)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(area.id)
                            .font(.system(size: 11, weight: .medium))
                            .foregroundStyle(Sds.muted(scheme))
                        Text(count.isEmpty ? area.text : count)
                            .font(.system(size: 16, weight: .semibold))
                            .tracking(-0.32)
                            .foregroundStyle(Sds.text(scheme))
                    }
                    .padding(.horizontal, 10)
                    .padding(.vertical, 8)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(Sds.surface(scheme), in: RoundedRectangle(cornerRadius: 8, style: .continuous))
                    .overlay(
                        RoundedRectangle(cornerRadius: 8, style: .continuous)
                            .stroke(Sds.line(scheme), lineWidth: 1)
                    )
                }
            }
        }
    }

    private var impactBackground: Color {
        switch client.systemStatus.impactLevel {
        case "drift": return Sds.red100(scheme)
        case "watch", "unchecked": return Sds.yellow100(scheme)
        default: return Sds.gray100(scheme)
        }
    }

    private var impactBorder: Color {
        switch client.systemStatus.impactLevel {
        case "drift": return Color(hex: 0xF4776A)
        case "watch", "unchecked": return Color(hex: 0xE8B931)
        default: return Sds.gray300(scheme)
        }
    }
}

struct ActiveFileContent: View {
    @ObservedObject var client: MonitorClient
    @Environment(\.colorScheme) private var scheme

    private var bridgeLive: Bool {
        client.liveConnected && client.snapshot.bridgeConnected
    }

    var body: some View {
        if !bridgeLive {
            BridgeOfflineHero()
        } else {
            VStack(alignment: .leading, spacing: 4) {
                Text(client.snapshot.fileName)
                    .font(.system(size: 16, weight: .semibold))
                    .tracking(-0.32)
                    .foregroundStyle(Sds.text(scheme))
                if !client.snapshot.fileMeta.isEmpty {
                    Text(client.snapshot.fileMeta)
                        .font(.system(size: 12))
                        .foregroundStyle(Sds.muted(scheme))
                        .lineSpacing(3)
                }
            }
        }
    }
}

struct SelectionContent: View {
    @ObservedObject var client: MonitorClient
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        if client.snapshot.selection.isEmpty {
            Text("Nothing selected in Figma")
                .font(.system(size: 13))
                .italic()
                .foregroundStyle(Sds.muted(scheme))
        } else {
            VStack(spacing: 6) {
                ForEach(client.snapshot.selection) { node in
                    HStack(alignment: .top) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(node.name)
                                .font(.system(size: 13, weight: .medium))
                                .foregroundStyle(Sds.text(scheme))
                            Text("\(node.type)\(node.dims)")
                                .font(.system(size: 12))
                                .foregroundStyle(Sds.muted(scheme))
                        }
                        Spacer(minLength: 8)
                        Text(node.id)
                            .font(.system(size: 11, design: .monospaced))
                            .foregroundStyle(Sds.blue500)
                    }
                    .padding(8)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(Sds.gray100(scheme), in: RoundedRectangle(cornerRadius: 6))
                    .onTapGesture {
                        UIPasteboard.general.string = node.id
                        client.toast = "Copied node id"
                    }
                }
            }
        }
    }
}

private struct FlexibleChipWrap: View {
    let items: [(String, Bool)]

    var body: some View {
        ChipFlowLayout(spacing: 6) {
            ForEach(Array(items.enumerated()), id: \.offset) { _, item in
                StatusChip(text: item.0, pass: item.1)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

private struct DriftActionSection: View {
    @Environment(\.colorScheme) private var scheme
    let title: String
    let hint: String
    let items: [DriftItem]
    @Binding var selected: Set<String>
    @Binding var selectAll: Bool
    let actionTitle: String
    let enabled: Bool
    let onAction: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(title)
                .font(.system(size: 13, weight: .semibold))
                .foregroundStyle(Sds.text(scheme))
            Text(hint)
                .font(.system(size: 12))
                .foregroundStyle(Sds.muted(scheme))

            HStack {
                Toggle("Select all", isOn: Binding(
                    get: { selectAll },
                    set: { on in
                        selectAll = on
                        if on {
                            selected = Set(items.map(\.id))
                        } else {
                            selected.removeAll()
                        }
                    }
                ))
                .toggleStyle(.checkboxCompat)
                .disabled(!enabled)
                .foregroundStyle(Sds.text(scheme))

                Spacer()

                Button(actionTitle, action: onAction)
                    .buttonStyle(PrimaryButtonStyle())
                    .frame(maxWidth: 140)
                    .disabled(!enabled || selected.isEmpty)
            }

            ForEach(items) { item in
                Toggle(isOn: Binding(
                    get: { selected.contains(item.id) },
                    set: { on in
                        if on { selected.insert(item.id) } else { selected.remove(item.id) }
                        selectAll = selected.count == items.count && !items.isEmpty
                    }
                )) {
                    VStack(alignment: .leading, spacing: 2) {
                        HStack(alignment: .firstTextBaseline, spacing: 6) {
                            Text(item.label)
                                .font(.system(size: 12, weight: .semibold))
                                .foregroundStyle(Sds.text(scheme))
                            if !item.remActionLabel.isEmpty {
                                StatusChip(text: item.remActionLabel, pass: false)
                            }
                        }
                        if !item.ruleId.isEmpty {
                            Text(item.ruleId)
                                .font(.system(size: 11))
                                .foregroundStyle(Sds.muted(scheme))
                        }
                        if !item.detail.isEmpty {
                            Text(item.detail)
                                .font(.system(size: 11))
                                .foregroundStyle(Sds.muted(scheme))
                        }
                    }
                }
                .toggleStyle(.checkboxCompat)
                .disabled(!enabled)
            }
        }
        .padding(.top, 4)
    }
}

private struct CheckboxCompatToggleStyle: ToggleStyle {
    @Environment(\.colorScheme) private var scheme

    func makeBody(configuration: Configuration) -> some View {
        Button {
            configuration.isOn.toggle()
        } label: {
            HStack(alignment: .top, spacing: 8) {
                Image(systemName: configuration.isOn ? "checkmark.square.fill" : "square")
                    .foregroundStyle(configuration.isOn ? Sds.primary(scheme) : Sds.muted(scheme))
                configuration.label
                Spacer(minLength: 0)
            }
        }
        .buttonStyle(.plain)
    }
}

private extension ToggleStyle where Self == CheckboxCompatToggleStyle {
    static var checkboxCompat: CheckboxCompatToggleStyle { CheckboxCompatToggleStyle() }
}
