import SwiftUI

@main
struct FigmaConsoleMonitorApp: App {
    @StateObject private var prefs = Prefs()

    var body: some Scene {
        WindowGroup {
            RootView(prefs: prefs)
        }
    }
}

private struct RootView: View {
    @ObservedObject var prefs: Prefs
    @StateObject private var client: MonitorClient

    init(prefs: Prefs) {
        self.prefs = prefs
        _client = StateObject(wrappedValue: MonitorClient(prefs: prefs))
    }

    var body: some View {
        ContentView(prefs: prefs, client: client)
    }
}
