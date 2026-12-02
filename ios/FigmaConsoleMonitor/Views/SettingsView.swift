import SwiftUI

enum SettingsPresentation {
    /// Phone tab — full-bleed sections with gray headers.
    case page
    /// Desktop `#settings-drawer` twin — padded blocks, uppercase titles.
    case drawer
}

struct SettingsView: View {
    @ObservedObject var prefs: Prefs
    @ObservedObject var client: MonitorClient
    var onScan: () -> Void
    var onSave: () -> Void
    var onStop: () -> Void
    var presentation: SettingsPresentation = .page
    @Environment(\.colorScheme) private var scheme

    @State private var hostField = ""
    @State private var portField = "9323"
    @State private var tokenField = ""

    private var isDrawer: Bool { presentation == .drawer }

    private let aboutBlurb =
        "Live health and drift for any Figma design system against the loaded status pack — desktop, phone, and Bridge."

    var body: some View {
        ScrollView {
            VStack(spacing: isDrawer ? 20 : 0) {
                themeBlock
                if !isDrawer { SectionGap() }
                connectionBlock
                if isDrawer {
                    Spacer(minLength: 20)
                    aboutBlock
                } else {
                    SectionGap()
                    aboutBlock
                }
            }
            .padding(isDrawer ? 16 : 0)
            .padding(.bottom, 32)
        }
        .background(isDrawer ? Sds.surface(scheme) : Sds.bg(scheme))
        .onAppear {
            hostField = prefs.host
            portField = String(prefs.port)
            tokenField = prefs.token
        }
    }

    @ViewBuilder
    private var themeBlock: some View {
        settingsBlock(title: "Theme") {
            ThemeSegment(selection: $prefs.theme)
            Text(
                isDrawer
                    ? "Storybook-style chrome. System follows your OS appearance."
                    : "Storybook-style chrome. System follows your phone appearance."
            )
            .font(.system(size: 12))
            .foregroundStyle(Sds.muted(scheme))
            .padding(.top, 8)
        }
    }

    @ViewBuilder
    private var connectionBlock: some View {
        settingsBlock(title: "Connection") {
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
            }
        }
    }

    @ViewBuilder
    private var aboutBlock: some View {
        VStack(alignment: .leading, spacing: 0) {
            if isDrawer {
                Rectangle()
                    .fill(Sds.line(scheme))
                    .frame(height: 1)
                    .padding(.bottom, 16)
            }
            settingsBlock(title: "About") {
                VStack(alignment: .leading, spacing: 0) {
                    HStack(alignment: .center, spacing: 12) {
                        Image("BrandMark")
                            .resizable()
                            .interpolation(.high)
                            .frame(width: 40, height: 40)
                            .clipShape(RoundedRectangle(cornerRadius: 9, style: .continuous))
                            .accessibilityHidden(true)
                        VStack(alignment: .leading, spacing: 2) {
                            Text("Figma Console Monitor")
                                .font(.system(size: 14, weight: .semibold))
                                .tracking(-0.28)
                                .foregroundStyle(Sds.text(scheme))
                            Text(aboutVersionLabel)
                                .font(.system(size: 12))
                                .foregroundStyle(Sds.muted(scheme))
                                .monospacedDigit()
                        }
                        Spacer(minLength: 0)
                    }
                    Text(aboutBlurb)
                        .font(.system(size: 12))
                        .foregroundStyle(Sds.muted(scheme))
                        .padding(.top, 10)
                }
            }
        }
    }

    @ViewBuilder
    private func settingsBlock<Content: View>(title: String, @ViewBuilder content: () -> Content) -> some View {
        // Build once so we don't pass a non-escaping builder into MonitorSection's stored `@ViewBuilder`.
        let block = content()
        if isDrawer {
            VStack(alignment: .leading, spacing: 0) {
                Text(title.uppercased())
                    .font(.system(size: 11, weight: .semibold))
                    .tracking(0.66)
                    .foregroundStyle(Sds.muted(scheme))
                    .padding(.bottom, 10)
                block
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        } else {
            MonitorSection(title: title) { block }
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

    private var aboutVersionLabel: String {
        let v = Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "—"
        return "Version \(v)"
    }
}

/// Desktop `#settings-drawer`: right panel + scrim, slide 0.22s, tap-scrim / Close to dismiss.
struct SettingsDrawer: View {
    @Binding var isPresented: Bool
    @ObservedObject var prefs: Prefs
    @ObservedObject var client: MonitorClient
    var onScan: () -> Void
    var onSave: () -> Void
    var onStop: () -> Void
    /// From the parent layout GeometryReader — more reliable than insets inside
    /// an `ignoresSafeArea` drawer (iPad landscape often reports 0 there).
    var safeTopInset: CGFloat = 0
    var safeBottomInset: CGFloat = 0
    @Environment(\.colorScheme) private var scheme
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private let drawerAnim = Animation.easeInOut(duration: 0.22)
    private let maxDrawerWidth: CGFloat = 380
    /// Status bar still draws over content in iPad landscape when safe-area top is 0.
    private let minStatusClearance: CGFloat = 24

    var body: some View {
        GeometryReader { geo in
            let width = min(maxDrawerWidth, geo.size.width * 0.92)
            let topInset = max(geo.safeAreaInsets.top, safeTopInset, minStatusClearance)
            let bottomInset = max(geo.safeAreaInsets.bottom, safeBottomInset)

            ZStack(alignment: .trailing) {
                Sds.scrim(scheme)
                    .opacity(isPresented ? 1 : 0)
                    .ignoresSafeArea()
                    .allowsHitTesting(isPresented)
                    .onTapGesture { close() }

                HStack(spacing: 0) {
                    Spacer(minLength: 0)
                    drawerPanel(width: width, topInset: topInset, bottomInset: bottomInset)
                        .offset(x: isPresented ? 0 : width + 24)
                        .allowsHitTesting(isPresented)
                }
            }
            .frame(width: geo.size.width, height: geo.size.height)
            .animation(reduceMotion ? nil : drawerAnim, value: isPresented)
        }
        .ignoresSafeArea()
        .accessibilityAddTraits(.isModal)
    }

    private func drawerPanel(width: CGFloat, topInset: CGFloat, bottomInset: CGFloat) -> some View {
        VStack(spacing: 0) {
            HStack(spacing: 12) {
                Text("Settings")
                    .font(.system(size: 15, weight: .semibold))
                    .tracking(-0.3)
                    .foregroundStyle(Sds.text(scheme))
                Spacer(minLength: 0)
                Button("Close", action: close)
                    .buttonStyle(ClearHeaderButtonStyle())
                    .accessibilityLabel("Close settings")
            }
            .padding(.horizontal, 16)
            .padding(.top, 14 + topInset)
            .padding(.bottom, 14)
            .background(Sds.surface(scheme))
            .overlay(alignment: .bottom) {
                Rectangle()
                    .fill(Sds.line(scheme))
                    .frame(height: 1)
            }

            SettingsView(
                prefs: prefs,
                client: client,
                onScan: onScan,
                onSave: onSave,
                onStop: onStop,
                presentation: .drawer
            )
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
            .padding(.bottom, bottomInset)
        }
        .frame(width: width)
        .frame(maxHeight: .infinity)
        .background(Sds.surface(scheme))
        .overlay(alignment: .leading) {
            Rectangle()
                .fill(Sds.line(scheme))
                .frame(width: 1)
        }
        .shadow(color: Color(hex: 0x0C0C0D, opacity: 0.12), radius: 12, x: -8, y: 0)
    }

    private func close() {
        if reduceMotion {
            isPresented = false
        } else {
            withAnimation(drawerAnim) { isPresented = false }
        }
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
