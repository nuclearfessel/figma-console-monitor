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

        if let url = URL(string: text), url.scheme?.lowercased() == "fcm" {
            let host = url.host ?? ""
            let port = url.port ?? 9323
            let token = URLComponents(url: url, resolvingAgainstBaseURL: false)?
                .queryItems?
                .first(where: { $0.name == "token" })?
                .value ?? ""
            let target = PairingTarget(host: host, port: port, token: token)
            return target.isValid ? target : nil
        }

        if let url = URL(string: text),
           let scheme = url.scheme?.lowercased(),
           scheme == "http" || scheme == "https" {
            let host = url.host ?? ""
            let port = url.port ?? 9323
            let token = URLComponents(url: url, resolvingAgainstBaseURL: false)?
                .queryItems?
                .first(where: { $0.name == "token" })?
                .value ?? ""
            let target = PairingTarget(host: host, port: port, token: token)
            return target.isValid ? target : nil
        }

        return nil
    }
}
