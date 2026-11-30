import SwiftUI

struct ActivityView: View {
    @ObservedObject var client: MonitorClient
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        ScrollView {
            VStack(spacing: 0) {
                MonitorSection(
                    title: "Recent edits",
                    trailing: clearTrailing
                ) {
                    RecentEditsContent(client: client)
                }
            }
            .padding(.bottom, 24)
        }
        .background(Sds.bg(scheme))
    }

    private var clearTrailing: AnyView? {
        client.snapshot.changes.isEmpty
            ? nil
            : AnyView(
                Button("Clear") { client.clearActivity() }
                    .buttonStyle(ClearHeaderButtonStyle())
            )
    }
}

struct RecentEditsContent: View {
    @ObservedObject var client: MonitorClient
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        if client.snapshot.changes.isEmpty {
            Text("No edits recorded yet")
                .font(.system(size: 13))
                .italic()
                .foregroundStyle(Sds.muted(scheme))
        } else {
            VStack(spacing: 8) {
                ForEach(client.snapshot.changes) { item in
                    LogCard(item: item, accent: Sds.muted(scheme))
                }
            }
        }
    }
}

struct LogCard: View {
    @Environment(\.colorScheme) private var scheme
    let item: LogItem
    let accent: Color

    var body: some View {
        HStack(alignment: .top, spacing: 0) {
            accent.frame(width: 3)
            VStack(alignment: .leading, spacing: 2) {
                if !item.time.isEmpty {
                    Text(item.time)
                        .font(.system(size: 11, design: .monospaced))
                        .foregroundStyle(Sds.muted(scheme))
                }
                Text(item.body)
                    .font(.system(size: 12, design: .monospaced))
                    .foregroundStyle(Sds.text(scheme))
            }
            .padding(10)
            Spacer(minLength: 0)
        }
        .background(fillColor, in: RoundedRectangle(cornerRadius: 4))
    }

    private var fillColor: Color {
        switch item.level {
        case "error": return Sds.red100(scheme)
        case "warn", "warning": return Sds.yellow100(scheme)
        case "info", "log": return Sds.blue100(scheme)
        default: return Sds.gray100(scheme)
        }
    }
}
