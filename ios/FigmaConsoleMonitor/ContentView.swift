import SwiftUI

struct ContentView: View {
    @ObservedObject var prefs: Prefs
    @ObservedObject var client: MonitorClient
    @Environment(\.colorScheme) private var scheme
    @State private var tab: Tab = .status
    @State private var showScanner = false

    enum Tab: Hashable {
        case status, activity, messages, settings
    }

    private var navItems: [(tab: Tab, title: String, systemImage: String)] {
        [
            (.status, "Status", "checkmark"),
            (.activity, "Activity", "clock.arrow.circlepath"),
            (.messages, "Messages", "message"),
            (.settings, "Settings", "gearshape"),
        ]
    }

    var body: some View {
        VStack(spacing: 0) {
            MonitorChrome(
                title: "Figma Console Monitor",
                bridgeLabel: client.statusTitle,
                bridgeDot: client.dot,
                portLabel: chromePortLabel,
                versionLabel: chromeVersionLabel,
                onRefresh: { client.startIfPaired() }
            )

            Group {
                switch tab {
                case .status:
                    StatusView(client: client, onScan: { showScanner = true })
                case .activity:
                    ActivityView(client: client)
                case .messages:
                    MessagesView(client: client)
                case .settings:
                    SettingsView(
                        prefs: prefs,
                        client: client,
                        onScan: { showScanner = true },
                        onSave: {
                            client.restart()
                            tab = .status
                            client.toast = "Linked to \(prefs.host). Watching now."
                        },
                        onStop: { client.stop() }
                    )
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)

            MonitorBottomNav(selection: $tab, items: navItems)
        }
        .background(Sds.bg(scheme).ignoresSafeArea())
        .fullScreenCover(isPresented: $showScanner) {
            QRScannerView(
                onCode: { raw in
                    showScanner = false
                    if let pairing = Pairing.parse(raw) {
                        prefs.savePairing(host: pairing.host, port: pairing.port, token: pairing.token)
                        client.restart()
                        tab = .status
                        client.toast = "Linked to \(pairing.host). Watching now."
                    } else {
                        client.toast = "That QR code is not a Figma Console Monitor link"
                    }
                },
                onCancel: { showScanner = false }
            )
            .ignoresSafeArea()
        }
        .overlay(alignment: .bottom) {
            if let toast = client.toast {
                Text(toast)
                    .font(.system(size: 13, weight: .medium))
                    .foregroundStyle(Sds.onPrimary(scheme))
                    .padding(.horizontal, 14)
                    .padding(.vertical, 10)
                    .background(Sds.primary(scheme), in: Capsule())
                    .padding(.bottom, 72)
                    .transition(.move(edge: .bottom).combined(with: .opacity))
                    .onAppear {
                        DispatchQueue.main.asyncAfter(deadline: .now() + 2.2) {
                            if client.toast == toast { client.toast = nil }
                        }
                    }
            }
        }
        .preferredColorScheme(colorScheme)
        .onAppear { client.startIfPaired() }
        .onOpenURL { url in
            if let pairing = Pairing.parse(url.absoluteString) {
                prefs.savePairing(host: pairing.host, port: pairing.port, token: pairing.token)
                client.restart()
                tab = .status
                client.toast = "Linked to \(pairing.host). Watching now."
            }
        }
    }

    private var colorScheme: ColorScheme? {
        switch Prefs.normalizeTheme(prefs.theme) {
        case "sds-light": return .light
        case "sds-dark": return .dark
        default: return nil
        }
    }

    private var chromePortLabel: String {
        if client.statusDetail == "PC link ready" { return "PC link ready" }
        if prefs.isPaired { return "PC link \(prefs.host)" }
        return "PC link —"
    }

    private var chromeVersionLabel: String {
        let v = client.snapshot.helperVersion
        return v.hasPrefix("Helper") || v != "—" ? v : "Helper —"
    }
}
