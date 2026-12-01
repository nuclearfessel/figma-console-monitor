import Foundation

struct PairingTarget: Equatable {
    var host: String
    var port: Int
    var token: String

    var isValid: Bool {
        !host.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            && !token.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            && (1...65535).contains(port)
    }
}

enum Pairing {
    static func parse(_ raw: String?) -> PairingTarget? {
        guard let text = raw?.trimmingCharacters(in: .whitespacesAndNewlines), !text.isEmpty else {
            return nil
        }

        // URLComponents handles fcm://host:port?token= more reliably than URL(string:)
        // for custom schemes + IPv4 hosts.
        if let components = URLComponents(string: text),
           let scheme = components.scheme?.lowercased(),
           scheme == "fcm" || scheme == "http" || scheme == "https" {
            return target(from: components)
        }

        return nil
    }

    private static func target(from components: URLComponents) -> PairingTarget? {
        let host = (components.host ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        let port = components.port ?? 9323
        let token = (
            components.queryItems?
                .first(where: { $0.name == "token" })?
                .value ?? ""
        ).trimmingCharacters(in: .whitespacesAndNewlines)
        if token.isEmpty || token.lowercased() == "null" || token.lowercased() == "undefined" {
            return nil
        }
        let parsed = PairingTarget(host: host, port: port, token: token)
        return parsed.isValid ? parsed : nil
    }
}
