import SwiftUI

struct SettingsView: View {
    @ObservedObject var prefs: Prefs
    @ObservedObject var client: MonitorClient
    var onScan: () -> Void
    var onSave: () -> Void
    var onStop: () -> Void

    @State private var hostField = ""
    @State private var portField = "9323"
    @State private var tokenField = ""

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Text("Settings").font(.title2.bold())

                Text("Theme")
                    .font(.headline)
                Picker("Theme", selection: $prefs.theme) {
                    Text("Light").tag("light")
                    Text("Dark").tag("dark")
                    Text("System").tag("system")
                }
                .pickerStyle(.segmented)

                Text("PC link")
                    .font(.headline)

                if !client.liveConnected {
                    Button("Scan QR from desktop", action: onScan)
                        .buttonStyle(.borderedProminent)
                }

                labeledField("Wi‑Fi address", text: $hostField)
                labeledField("Port", text: $portField)
                    .keyboardType(.numberPad)
                labeledField("Access code", text: $tokenField)

                HStack {
                    Button("Save & watch") {
                        applyFields()
                        onSave()
                    }
                    .buttonStyle(.borderedProminent)

                    Button("Stop", action: onStop)
                        .buttonStyle(.bordered)
                }

                Text(appVersionLabel)
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
            .padding(16)
        }
        .onAppear {
            hostField = prefs.host
            portField = String(prefs.port)
            tokenField = prefs.token
        }
    }

    private func labeledField(_ title: String, text: Binding<String>) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(title).font(.caption).foregroundStyle(.secondary)
            TextField(title, text: text)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .padding(10)
                .background(Color(.secondarySystemBackground), in: RoundedRectangle(cornerRadius: 8))
        }
    }

    private func applyFields() {
        var host = hostField.trimmingCharacters(in: .whitespacesAndNewlines)
        host = host.replacingOccurrences(of: "http://", with: "")
        host = host.replacingOccurrences(of: "https://", with: "")
        if let slash = host.firstIndex(of: "/") {
            host = String(host[..<slash])
        }
        if let colon = host.firstIndex(of: ":"), !host.contains(where: { $0 == "]" }) {
            // leave IPv6 alone; strip :port for simple IPv4 host:port pasted into host field
            let after = host[host.index(after: colon)...]
            if after.allSatisfy(\.isNumber) {
                host = String(host[..<colon])
            }
        }
        var token = tokenField.trimmingCharacters(in: .whitespacesAndNewlines)
        for prefix in ["Access code:", "Access code"] {
            if token.lowercased().hasPrefix(prefix.lowercased()) {
                token = String(token.dropFirst(prefix.count)).trimmingCharacters(in: .whitespaces)
            }
        }
        let port = Int(portField) ?? 9323
        hostField = host
        tokenField = token
        portField = String(port)
        prefs.savePairing(host: host, port: port, token: token)
    }

    private var appVersionLabel: String {
        let v = Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "?"
        let b = Bundle.main.infoDictionary?["CFBundleVersion"] as? String ?? "?"
        return "Helper \(v) (\(b)) · API \(MonitorContract.expectedApiVersion)"
    }
}
