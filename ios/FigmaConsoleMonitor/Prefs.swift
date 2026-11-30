import Foundation

@MainActor
final class Prefs: ObservableObject {
    private let defaults = UserDefaults.standard
    private enum Key {
        static let host = "monitor.host"
        static let port = "monitor.port"
        static let token = "monitor.token"
        static let theme = "monitor.theme"
    }

    @Published var host: String {
        didSet { defaults.set(host, forKey: Key.host) }
    }

    @Published var port: Int {
        didSet { defaults.set(port, forKey: Key.port) }
    }

    @Published var token: String {
        didSet { defaults.set(token, forKey: Key.token) }
    }

    /// sds-light | sds-dark | sds-system (same shape as desktop / Android)
    @Published var theme: String {
        didSet { defaults.set(Self.normalizeTheme(theme), forKey: Key.theme) }
    }

    init() {
        host = defaults.string(forKey: Key.host) ?? ""
        let storedPort = defaults.object(forKey: Key.port) as? Int
        port = storedPort ?? 9323
        token = defaults.string(forKey: Key.token) ?? ""
        theme = Self.normalizeTheme(defaults.string(forKey: Key.theme) ?? "sds-system")
    }

    var isPaired: Bool {
        !host.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            && !token.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    func savePairing(host: String, port: Int, token: String) {
        self.host = host.trimmingCharacters(in: .whitespacesAndNewlines)
        self.port = port
        self.token = token.trimmingCharacters(in: .whitespacesAndNewlines)
        defaults.synchronize()
    }

    func baseHttp() -> String? {
        guard isPaired else { return nil }
        return "http://\(host):\(port)"
    }

    static func normalizeTheme(_ raw: String?) -> String {
        switch (raw ?? "").lowercased() {
        case "light", "sds-light": return "sds-light"
        case "dark", "sds-dark": return "sds-dark"
        default: return "sds-system"
        }
    }
}
