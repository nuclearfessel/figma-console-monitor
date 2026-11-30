import SwiftUI

struct ActivityView: View {
    @ObservedObject var client: MonitorClient

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack {
                Text("Activity").font(.title2.bold())
                Spacer()
                Button("Clear") { client.clearActivity() }
                    .opacity(client.snapshot.changes.isEmpty ? 0 : 1)
                    .disabled(client.snapshot.changes.isEmpty)
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 12)

            ScrollView {
                LazyVStack(alignment: .leading, spacing: 8) {
                    if client.snapshot.changes.isEmpty {
                        Text("No edits recorded yet")
                            .font(.subheadline)
                            .italic()
                            .foregroundStyle(.secondary)
                            .padding(.horizontal, 16)
                    } else {
                        ForEach(client.snapshot.changes) { item in
                            LogCard(item: item, accent: Color.gray)
                        }
                        .padding(.horizontal, 16)
                    }
                }
                .padding(.bottom, 24)
            }
        }
    }
}

struct LogCard: View {
    let item: LogItem
    let accent: Color

    var body: some View {
        HStack(alignment: .top, spacing: 0) {
            accent.frame(width: 3)
            VStack(alignment: .leading, spacing: 2) {
                if !item.time.isEmpty {
                    Text(item.time)
                        .font(.system(.caption2, design: .monospaced))
                        .foregroundStyle(.secondary)
                }
                Text(item.body)
                    .font(.system(.caption, design: .monospaced))
            }
            .padding(10)
            Spacer(minLength: 0)
        }
        .background(fillColor, in: RoundedRectangle(cornerRadius: 4))
    }

    private var fillColor: Color {
        switch item.level {
        case "error": return Color.red.opacity(0.12)
        case "warn", "warning": return Color.yellow.opacity(0.14)
        case "info", "log": return Color.blue.opacity(0.10)
        default: return Color(.secondarySystemBackground)
        }
    }
}
