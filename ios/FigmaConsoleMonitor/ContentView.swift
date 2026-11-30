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

            TabView(selection: $tab) {
                StatusView(client: client, onScan: { showScanner = true })
                    .tabItem { Label("Status", systemImage: "circle.hexagongrid.fill") }
                    .tag(Tab.status)

                ActivityView(client: client)
                    .tabItem { Label("Activity", systemImage: "waveform.path") }
                    .tag(Tab.activity)

                MessagesView(client: client)
                    .tabItem { Label("Messages", systemImage: "text.alignleft") }
                    .tag(Tab.messages)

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
                .tabItem { Label("Settings", systemImage: "gearshape") }
                .tag(Tab.settings)
            }
            .tint(Sds.primary(scheme))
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
                    .padding(.bottom, 56)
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
        switch prefs.theme {
        case "light": return .light
        case "dark": return .dark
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
