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

/// Desktop/Android theme control: gray track + sliding primary thumb (220ms ease).
private struct ThemeSegment: View {
    @Binding var selection: String
    @Environment(\.colorScheme) private var scheme
    @State private var thumbReady = false

    private let options: [(id: String, label: String)] = [
        ("sds-light", "Light"),
        ("sds-dark", "Dark"),
        ("sds-system", "System"),
    ]
    private let trackPad: CGFloat = 2
    private let thumbAnim = Animation.timingCurve(0.2, 0.8, 0.2, 1, duration: 0.22)
    private let labelAnim = Animation.easeInOut(duration: 0.16)

    var body: some View {
        GeometryReader { geo in
            let innerW = max(0, geo.size.width - trackPad * 2)
            let innerH = max(0, geo.size.height - trackPad * 2)
            let segmentW = innerW / CGFloat(options.count)
            let index = CGFloat(options.firstIndex(where: { $0.id == selection }) ?? 0)

            ZStack(alignment: .topLeading) {
                RoundedRectangle(cornerRadius: 6, style: .continuous)
                    .fill(Sds.primary(scheme))
                    .frame(width: segmentW, height: innerH)
                    .offset(x: trackPad + index * segmentW, y: trackPad)
                    .animation(thumbReady ? thumbAnim : nil, value: selection)

                HStack(spacing: 0) {
                    ForEach(options, id: \.id) { opt in
                        let selected = selection == opt.id
                        Button {
                            guard selection != opt.id else { return }
                            selection = opt.id
                        } label: {
                            Text(opt.label)
                                .font(.system(size: 12, weight: .bold))
                                .foregroundStyle(selected ? Sds.onPrimary(scheme) : Sds.muted(scheme))
                                .frame(maxWidth: .infinity, maxHeight: .infinity)
                                .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                        .accessibilityAddTraits(selected ? .isSelected : [])
                        .accessibilityLabel(opt.label)
                    }
                }
                .padding(trackPad)
                .animation(thumbReady ? labelAnim : nil, value: selection)
            }
        }
        .frame(height: 40)
        .background(Sds.gray100(scheme), in: RoundedRectangle(cornerRadius: 8, style: .continuous))
        .onAppear {
            // Match desktop/Android: first layout snaps; later changes slide.
            DispatchQueue.main.async {
                thumbReady = true
            }
        }
    }
}
