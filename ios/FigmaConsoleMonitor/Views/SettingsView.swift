import SwiftUI

struct SettingsView: View {
    @ObservedObject var prefs: Prefs
    @ObservedObject var client: MonitorClient
    var onScan: () -> Void
    var onSave: () -> Void
    var onStop: () -> Void
    @Environment(\.colorScheme) private var scheme

    @State private var hostField = ""
    @State private var portField = "9323"
    @State private var tokenField = ""

    var body: some View {
        ScrollView {
            VStack(spacing: 0) {
                MonitorSection(title: "Theme") {
                    ThemeSegment(selection: $prefs.theme)
                    Text("Storybook-style chrome. System follows your phone appearance.")
                        .font(.system(size: 12))
                        .foregroundStyle(Sds.muted(scheme))
                        .padding(.top, 8)
                }

                SectionGap()

                MonitorSection(title: "Connection") {
                    VStack(alignment: .leading, spacing: 10) {
                        labeledField("PC address on Wi‑Fi", text: $hostField)
                        labeledField("Port", text: $portField)
                            .keyboardType(.numberPad)
                        labeledField("Access code from PC", text: $tokenField)

                        Button("Save and watch") {
                            applyFields()
                            onSave()
                        }
                        .buttonStyle(PrimaryButtonStyle())
                        .padding(.top, 6)

                        Button("Stop", action: onStop)
                            .buttonStyle(OutlinedButtonStyle())

                        Button("Scan QR from PC", action: onScan)
                            .buttonStyle(OutlinedButtonStyle())

                        Text(appVersionLabel)
                            .font(.system(size: 12))
                            .foregroundStyle(Sds.muted(scheme))
                            .padding(.top, 4)
                    }
                }
            }
            .padding(.bottom, 24)
        }
        .background(Sds.bg(scheme))
        .onAppear {
            hostField = prefs.host
            portField = String(prefs.port)
            tokenField = prefs.token
        }
    }

    private func labeledField(_ title: String, text: Binding<String>) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(title)
                .font(.system(size: 12))
                .foregroundStyle(Sds.muted(scheme))
            TextField(title, text: text)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .font(.system(size: 14))
                .foregroundStyle(Sds.text(scheme))
                .padding(10)
                .background(Sds.gray100(scheme), in: RoundedRectangle(cornerRadius: 8))
                .overlay(
                    RoundedRectangle(cornerRadius: 8)
                        .stroke(Sds.gray300(scheme), lineWidth: 1)
                )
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

private struct ThemeSegment: View {
    @Binding var selection: String
    @Environment(\.colorScheme) private var scheme

    private let options: [(id: String, label: String)] = [
        ("light", "Light"),
        ("dark", "Dark"),
        ("system", "System"),
    ]

    var body: some View {
        HStack(spacing: 0) {
            ForEach(options, id: \.id) { opt in
                Button {
                    selection = opt.id
                } label: {
                    Text(opt.label)
                        .font(.system(size: 12, weight: .bold))
                        .foregroundStyle(selection == opt.id ? Sds.onPrimary(scheme) : Sds.text(scheme))
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                        .background(
                            selection == opt.id
                                ? Sds.primary(scheme)
                                : Color.clear,
                            in: RoundedRectangle(cornerRadius: 6)
                        )
                }
                .buttonStyle(.plain)
            }
        }
        .padding(2)
        .frame(height: 40)
        .background(Sds.gray100(scheme), in: RoundedRectangle(cornerRadius: 8))
    }
}
