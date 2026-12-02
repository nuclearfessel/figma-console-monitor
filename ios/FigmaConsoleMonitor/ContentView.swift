import SwiftUI

struct ContentView: View {
    @ObservedObject var prefs: Prefs
    @ObservedObject var client: MonitorClient
    @Environment(\.colorScheme) private var scheme
    @State private var tab: Tab = .status
    @State private var showScanner = false
    @State private var showWideSettings = false

    enum Tab: Hashable {
        case status, activity, messages, settings
    }

    private var navItems: [(tab: Tab, title: String, icon: MonitorIcon)] {
        [
            (.status, "Status", .status),
            (.activity, "Activity", .activity),
            (.messages, "Messages", .messages),
            (.settings, "Settings", .settings),
        ]
    }

    var body: some View {
        GeometryReader { geo in
            let wide = MonitorLayout.prefersWideDashboard(width: geo.size.width)
            // GeometryReader can lay out under the status bar on iPad landscape —
            // keep chrome (and phone content) clear of system clock / battery.
            let topInset = geo.safeAreaInsets.top
            let bottomInset = geo.safeAreaInsets.bottom

            ZStack {
                VStack(spacing: 0) {
                    MonitorChrome(
                        title: "Figma Console Monitor",
                        bridgeLabel: client.statusTitle,
                        bridgeDot: client.dot,
                        portLabel: chromePortLabel,
                        versionLabel: chromeVersionLabel,
                        onRefresh: { client.refreshQuietly() },
                        onSettings: wide ? { openWideSettings() } : nil,
                        topSafeInset: topInset
                    )

                    if wide {
                        WideDashboardView(client: client, onScan: { showScanner = true })
                            .frame(maxWidth: .infinity, maxHeight: .infinity)
                    } else {
                        phoneBody
                    }
                }
                .padding(.bottom, bottomInset)
                .frame(width: geo.size.width, height: geo.size.height)
                .overlay(alignment: .bottom) {
                    toastOverlay(wide: wide)
                }

                if wide {
                    SettingsDrawer(
                        isPresented: $showWideSettings,
                        prefs: prefs,
                        client: client,
                        onScan: {
                            closeWideSettings()
                            showScanner = true
                        },
                        onSave: {
                            client.restart()
                            closeWideSettings()
                            client.toast = "Linked to \(prefs.host). Watching now."
                        },
                        onStop: { client.stop() },
                        safeTopInset: topInset,
                        safeBottomInset: bottomInset
                    )
                    .allowsHitTesting(showWideSettings)
                }
            }
            .onChange(of: wide) { isWide in
                if !isWide, showWideSettings {
                    showWideSettings = false
                }
            }
        }
        .background(Sds.bg(scheme).ignoresSafeArea())
        .fullScreenCover(isPresented: $showScanner) {
            QRScannerView(
                onCode: { raw in
                    // Dismiss first; connect on the next turn so the camera VC can tear down cleanly.
                    showScanner = false
                    DispatchQueue.main.async {
                        if let pairing = Pairing.parse(raw) {
                            prefs.savePairing(host: pairing.host, port: pairing.port, token: pairing.token)
                            client.restart()
                            tab = .status
                            client.toast = "Linked to \(pairing.host). Watching now."
                        } else {
                            client.toast = "That QR code is not a Figma Console Monitor link"
                        }
                    }
                },
                onCancel: { showScanner = false }
            )
            .ignoresSafeArea()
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

    private func openWideSettings() {
        withAnimation(.easeInOut(duration: 0.22)) {
            showWideSettings = true
        }
    }

    private func closeWideSettings() {
        withAnimation(.easeInOut(duration: 0.22)) {
            showWideSettings = false
        }
    }

    private var phoneBody: some View {
        VStack(spacing: 0) {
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
    }

    @ViewBuilder
    private func toastOverlay(wide: Bool) -> some View {
        if let toast = client.toast {
            Text(toast)
                .font(.system(size: 13, weight: .medium))
                .foregroundStyle(Sds.onPrimary(scheme))
                .padding(.horizontal, 14)
                .padding(.vertical, 10)
                .background(Sds.primary(scheme), in: Capsule())
                .padding(.bottom, wide ? 24 : 72)
                .transition(.move(edge: .bottom).combined(with: .opacity))
                .onAppear {
                    DispatchQueue.main.asyncAfter(deadline: .now() + 2.2) {
                        if client.toast == toast { client.toast = nil }
                    }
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
