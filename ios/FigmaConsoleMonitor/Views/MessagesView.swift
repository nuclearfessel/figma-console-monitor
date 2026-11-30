import SwiftUI

struct MessagesView: View {
    @ObservedObject var client: MonitorClient
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        ScrollView {
            VStack(spacing: 0) {
                MonitorSection(
                    title: "Messages from Figma",
                    trailing: clearTrailing
                ) {
                    MessagesContent(client: client)
                }
            }
            .padding(.bottom, 24)
        }
        .background(Sds.bg(scheme))
    }

    private var clearTrailing: AnyView? {
        client.snapshot.console.isEmpty
            ? nil
            : AnyView(
                Button("Clear") { client.clearMessages() }
                    .buttonStyle(ClearHeaderButtonStyle())
            )
    }
}

struct MessagesContent: View {
    @ObservedObject var client: MonitorClient
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        if client.snapshot.console.isEmpty {
            Text("No messages yet")
                .font(.system(size: 13))
                .italic()
                .foregroundStyle(Sds.muted(scheme))
        } else {
            VStack(spacing: 8) {
                ForEach(client.snapshot.console) { item in
                    LogCard(item: item, accent: accent(for: item.level))
                }
            }
        }
    }

    private func accent(for level: String) -> Color {
        switch level {
        case "error": return Sds.red500
        case "warn", "warning": return Sds.yellow500
        case "info", "log": return Sds.blue500
        default: return Sds.muted(scheme)
        }
    }
}
