import SwiftUI

struct StatusView: View {
    @ObservedObject var client: MonitorClient
    var onScan: () -> Void

    @State private var selectedLive: Set<String> = []
    @State private var selectedUntracked: Set<String> = []
    @State private var liveSelectAll = false
    @State private var untrackedSelectAll = false

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                connectionChrome

                if !client.liveConnected {
                    setupPanel
                }

                systemStatusCard
                activeFileCard
                selectionCard
            }
            .padding(16)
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

    private var connectionChrome: some View {
        HStack(spacing: 10) {
            Circle()
                .fill(dotColor)
                .frame(width: 10, height: 10)
            VStack(alignment: .leading, spacing: 2) {
                Text(client.statusTitle)
                    .font(.headline)
                Text(client.snapshot.helperVersion)
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
            Spacer()
        }
    }

    private var setupPanel: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(client.statusDetail)
                .font(.subheadline)
                .foregroundStyle(.secondary)
            Button("Scan QR from desktop", action: onScan)
                .buttonStyle(.borderedProminent)
        }
        .padding(12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Color(.secondarySystemBackground), in: RoundedRectangle(cornerRadius: 10))
    }

    private var systemStatusCard: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(client.systemStatus.impactTitle)
                .font(.headline)
            Text(client.systemStatus.impactBody)
                .font(.subheadline)
                .foregroundStyle(.secondary)
            Text(client.systemStatus.summaryLine)
                .font(.subheadline)

            chipRow(client.systemStatus.lanes.map { ($0.text, $0.pass) })
            chipRow(client.systemStatus.areas.map { ($0.text, $0.pass) })

            if !client.systemStatus.driftsMeta.isEmpty {
                Text(client.systemStatus.driftsMeta)
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }

            if !client.systemStatus.liveFixable.isEmpty {
                DriftActionSection(
                    title: "Live drift (\(client.systemStatus.liveFixable.count))",
                    hint: "Fix repairs contracts/stubs on the PC. Figma-only issues stay until fixed in Figma.",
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

            if !client.systemStatus.untracked.isEmpty {
                DriftActionSection(
                    title: "Untracked components (\(client.systemStatus.untracked.count))",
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

            ForEach(client.systemStatus.snapshotDrifts) { d in
                (Text(d.label).fontWeight(.semibold) + Text(" — \(d.detail)"))
                    .font(.caption)
            }
        }
        .padding(12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(impactBackground, in: RoundedRectangle(cornerRadius: 10))
    }

    private var activeFileCard: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(client.snapshot.fileName)
                .font(.headline)
            if !client.snapshot.fileMeta.isEmpty {
                Text(client.snapshot.fileMeta)
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
        }
        .padding(12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Color(.secondarySystemBackground), in: RoundedRectangle(cornerRadius: 10))
    }

    private var selectionCard: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("Selection").font(.headline)
            if client.snapshot.selection.isEmpty {
                Text("Nothing selected in Figma")
                    .font(.subheadline)
                    .italic()
                    .foregroundStyle(.secondary)
            } else {
                ForEach(client.snapshot.selection) { node in
                    HStack {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(node.name)
                            Text("\(node.type)\(node.dims)")
                                .font(.caption)
                                .foregroundStyle(.secondary)
                        }
                        Spacer()
                        Text(node.id)
                            .font(.system(.caption, design: .monospaced))
                            .foregroundStyle(.blue)
                    }
                    .padding(8)
                    .background(Color(.tertiarySystemBackground), in: RoundedRectangle(cornerRadius: 6))
                    .onTapGesture {
                        UIPasteboard.general.string = node.id
                        client.toast = "Copied node id"
                    }
                }
            }
        }
        .padding(12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Color(.secondarySystemBackground), in: RoundedRectangle(cornerRadius: 10))
    }

    @ViewBuilder
    private func chipRow(_ items: [(String, Bool)]) -> some View {
        if !items.isEmpty {
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 6) {
                    ForEach(Array(items.enumerated()), id: \.offset) { _, item in
                        Text(item.0)
                            .font(.caption.weight(.medium))
                            .padding(.horizontal, 6)
                            .padding(.vertical, 2)
                            .background(
                                (item.1 ? Color.green.opacity(0.18) : Color.red.opacity(0.18)),
                                in: RoundedRectangle(cornerRadius: 4)
                            )
                            .foregroundStyle(item.1 ? Color.green.opacity(0.9) : Color.red.opacity(0.9))
                    }
                }
            }
        }
    }

    private var dotColor: Color {
        switch client.dot {
        case .green: return Color(red: 0.13, green: 0.77, blue: 0.37)
        case .yellow: return Color(red: 0.92, green: 0.70, blue: 0.03)
        case .red: return Color(red: 0.94, green: 0.27, blue: 0.27)
        }
    }

    private var impactBackground: Color {
        switch client.systemStatus.impactLevel {
        case "drift": return Color.red.opacity(0.12)
        case "watch", "unchecked": return Color.yellow.opacity(0.14)
        default: return Color(.secondarySystemBackground)
        }
    }
}

private struct DriftActionSection: View {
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
            Text(title).font(.subheadline.weight(.semibold))
            Text(hint).font(.caption).foregroundStyle(.secondary)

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

                Spacer()

                Button(actionTitle, action: onAction)
                    .buttonStyle(.borderedProminent)
                    .disabled(!enabled || selected.isEmpty)
            }

            ForEach(items) { item in
                VStack(alignment: .leading, spacing: 2) {
                    Toggle(isOn: Binding(
                        get: { selected.contains(item.id) },
                        set: { on in
                            if on { selected.insert(item.id) } else { selected.remove(item.id) }
                            selectAll = selected.count == items.count && !items.isEmpty
                        }
                    )) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(item.label).font(.caption.weight(.semibold))
                            if !item.ruleId.isEmpty {
                                Text(item.ruleId).font(.caption2).foregroundStyle(.secondary)
                            }
                            if !item.detail.isEmpty {
                                Text(item.detail).font(.caption2).foregroundStyle(.secondary)
                            }
                        }
                    }
                    .toggleStyle(.checkboxCompat)
                    .disabled(!enabled)
                }
            }
        }
        .padding(.top, 4)
    }
}

private struct CheckboxCompatToggleStyle: ToggleStyle {
    func makeBody(configuration: Configuration) -> some View {
        Button {
            configuration.isOn.toggle()
        } label: {
            HStack(alignment: .top, spacing: 8) {
                Image(systemName: configuration.isOn ? "checkmark.square.fill" : "square")
                    .foregroundStyle(configuration.isOn ? Color.accentColor : Color.secondary)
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
