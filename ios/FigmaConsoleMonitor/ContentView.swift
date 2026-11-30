import SwiftUI

struct ContentView: View {
    @ObservedObject var prefs: Prefs
    @ObservedObject var client: MonitorClient
    @State private var tab: Tab = .status
    @State private var showScanner = false

    enum Tab: Hashable {
        case status, activity, messages, settings
    }

    var body: some View {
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
                    .font(.subheadline)
                    .padding(.horizontal, 14)
                    .padding(.vertical, 10)
                    .background(.ultraThinMaterial, in: Capsule())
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
}
