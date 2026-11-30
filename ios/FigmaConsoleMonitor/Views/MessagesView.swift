import SwiftUI

struct MessagesView: View {
    @ObservedObject var client: MonitorClient

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack {
                Text("Messages").font(.title2.bold())
                Spacer()
                Button("Clear") { client.clearMessages() }
                    .opacity(client.snapshot.console.isEmpty ? 0 : 1)
                    .disabled(client.snapshot.console.isEmpty)
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 12)

            ScrollView {
                LazyVStack(alignment: .leading, spacing: 8) {
                    if client.snapshot.console.isEmpty {
                        Text("No messages yet")
                            .font(.subheadline)
                            .italic()
                            .foregroundStyle(.secondary)
                            .padding(.horizontal, 16)
                    } else {
                        ForEach(client.snapshot.console) { item in
                            LogCard(item: item, accent: accent(for: item.level))
                        }
                        .padding(.horizontal, 16)
                    }
                }
                .padding(.bottom, 24)
            }
        }
    }

    private func accent(for level: String) -> Color {
        switch level {
        case "error": return .red
        case "warn", "warning": return .yellow
        case "info", "log": return .blue
        default: return .gray
        }
    }
}
