import SwiftUI

/// Desktop `layout-wide` twin for iPad (≥960pt): System tall left; File/Selection; Edits/Messages.
struct WideDashboardView: View {
    @ObservedObject var client: MonitorClient
    var onScan: () -> Void
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        GeometryReader { geo in
            let gap: CGFloat = 12
            let leftW = max(280, (geo.size.width - gap) * (1.2 / 3.2))
            let rightW = max(0, geo.size.width - gap - leftW)

            HStack(alignment: .top, spacing: gap) {
                MonitorPane(title: "System Status (Check!)") {
                    SystemStatusContent(client: client, onScan: onScan, showGetStartedInline: true)
                }
                .frame(width: leftW)

                VStack(spacing: gap) {
                    HStack(alignment: .top, spacing: gap) {
                        MonitorPane(title: "File you're in") {
                            ActiveFileContent(client: client)
                        }
                        MonitorPane(title: "What's selected") {
                            SelectionContent(client: client)
                        }
                    }
                    .frame(maxHeight: .infinity)

                    HStack(alignment: .top, spacing: gap) {
                        MonitorPane(
                            title: "Recent edits",
                            trailing: client.snapshot.changes.isEmpty
                                ? nil
                                : AnyView(
                                    Button("Clear") { client.clearActivity() }
                                        .buttonStyle(ClearHeaderButtonStyle())
                                )
                        ) {
                            RecentEditsContent(client: client)
                        }
                        MonitorPane(
                            title: "Messages from Figma",
                            trailing: client.snapshot.console.isEmpty
                                ? nil
                                : AnyView(
                                    Button("Clear") { client.clearMessages() }
                                        .buttonStyle(ClearHeaderButtonStyle())
                                )
                        ) {
                            MessagesContent(client: client)
                        }
                    }
                    .frame(maxHeight: .infinity)
                }
                .frame(width: rightW)
            }
            .padding(gap)
            .frame(width: geo.size.width, height: geo.size.height, alignment: .topLeading)
        }
        .background(Sds.bg(scheme))
    }
}
