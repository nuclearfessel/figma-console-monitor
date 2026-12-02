import SwiftUI
import UIKit

/// Storybook-style chrome tokens — same palette as Android `sds_*` / desktop CSS.
enum Sds {
    static func bg(_ scheme: ColorScheme) -> Color {
        scheme == .dark ? Color(hex: 0x111111) : Color(hex: 0xF5F5F5)
    }

    static func surface(_ scheme: ColorScheme) -> Color {
        scheme == .dark ? Color(hex: 0x1E1E1E) : Color.white
    }

    static func text(_ scheme: ColorScheme) -> Color {
        scheme == .dark ? .white : Color(hex: 0x111111)
    }

    static func muted(_ scheme: ColorScheme) -> Color {
        scheme == .dark ? Color(hex: 0xB3B3B3) : Color(hex: 0x757575)
    }

    static func line(_ scheme: ColorScheme) -> Color {
        scheme == .dark ? Color(hex: 0x383838) : Color(hex: 0xE6E6E6)
    }

    static func gray100(_ scheme: ColorScheme) -> Color {
        scheme == .dark ? Color(hex: 0x2C2C2C) : Color(hex: 0xF5F5F5)
    }

    static func gray300(_ scheme: ColorScheme) -> Color {
        scheme == .dark ? Color(hex: 0x444444) : Color(hex: 0xD9D9D9)
    }

    static func primary(_ scheme: ColorScheme) -> Color {
        scheme == .dark ? Color(hex: 0xF5F5F5) : Color(hex: 0x111111)
    }

    static func onPrimary(_ scheme: ColorScheme) -> Color {
        scheme == .dark ? Color(hex: 0x111111) : .white
    }

    /// Desktop `#settings-scrim` — light `rgba(12,12,13,0.4)` / dark `rgba(0,0,0,0.55)`.
    static func scrim(_ scheme: ColorScheme) -> Color {
        scheme == .dark ? Color.black.opacity(0.55) : Color(hex: 0x0C0C0D, opacity: 0.4)
    }

    /// Status-pill fill — desktop `--chip` / Android night `sds_gray_800`.
    static func chip(_ scheme: ColorScheme) -> Color {
        scheme == .dark ? Color(hex: 0x2C2C2C) : .white
    }

    /// Pill/button border — desktop `--btn-border` (gray-300 light / gray-700 dark).
    static func btnBorder(_ scheme: ColorScheme) -> Color {
        scheme == .dark ? Color(hex: 0x383838) : Color(hex: 0xD9D9D9)
    }

    /// Desktop `--btn-action-bg` / `--btn-action-border` (warm muted Clear / Close).
    static func btnActionBg(_ scheme: ColorScheme) -> Color {
        scheme == .dark ? Color(hex: 0x42362C) : Color(hex: 0xF0E4D4)
    }

    static func btnActionBorder(_ scheme: ColorScheme) -> Color {
        scheme == .dark ? Color(hex: 0x5E4E3E) : Color(hex: 0xD0B898)
    }

    /// Pressed fill (no hover on iOS) — desktop `--btn-action-hover-*`.
    static func btnActionPressedBg(_ scheme: ColorScheme) -> Color {
        scheme == .dark ? Color(hex: 0x524538) : Color(hex: 0xD7B992)
    }

    static func btnActionPressedBorder(_ scheme: ColorScheme) -> Color {
        scheme == .dark ? Color(hex: 0x6E5C4A) : Color(hex: 0xB89268)
    }

    static let green500 = Color(hex: 0x0F8044)
    static let yellow500 = Color(hex: 0xE5A000)
    static let red500 = Color(hex: 0xDE201D)
    static let blue500 = Color(hex: 0x3F81EA)

    static func yellow100(_ scheme: ColorScheme) -> Color {
        scheme == .dark ? Color(hex: 0x522504) : Color(hex: 0xFFFBEB)
    }

    static func red100(_ scheme: ColorScheme) -> Color {
        scheme == .dark ? Color(hex: 0x4D0B0A) : Color(hex: 0xFEE9E7)
    }

    static func blue100(_ scheme: ColorScheme) -> Color {
        scheme == .dark ? Color(hex: 0x183057) : Color(hex: 0xF1F6FD)
    }

    static let chipAgreeBg = Color(hex: 0xCFF7D3)
    static let chipAgreeFg = Color(hex: 0x024023)
    static let chipDriftBg = Color(hex: 0xFCB3AD)
    static let chipDriftFg = Color(hex: 0x690807)

    static func statusDot(_ state: DotState) -> Color {
        switch state {
        case .green: return green500
        case .yellow: return yellow500
        case .red: return red500
        }
    }
}

extension Color {
    init(hex: UInt32, opacity: Double = 1) {
        self.init(
            .sRGB,
            red: Double((hex >> 16) & 0xFF) / 255,
            green: Double((hex >> 8) & 0xFF) / 255,
            blue: Double(hex & 0xFF) / 255,
            opacity: opacity
        )
    }
}

enum MonitorLayout {
    /// Same breakpoint as desktop `layout-wide` (≥960). iPad landscape clears it; phone does not.
    static let wideMinWidth: CGFloat = 960

    static var isPad: Bool {
        UIDevice.current.userInterfaceIdiom == .pad
    }

    static func prefersWideDashboard(width: CGFloat) -> Bool {
        isPad && width >= wideMinWidth
    }
}

struct MonitorChrome: View {
    @Environment(\.colorScheme) private var scheme
    let title: String
    let bridgeLabel: String
    let bridgeDot: DotState
    let portLabel: String
    let versionLabel: String
    var onRefresh: (() -> Void)? = nil
    var onSettings: (() -> Void)? = nil
    /// Extra top padding so title / actions clear the status bar (iPad landscape).
    var topSafeInset: CGFloat = 0

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 8) {
                Circle()
                    .fill(Sds.statusDot(bridgeDot))
                    .frame(width: 12, height: 12)
                Text(title)
                    .font(.system(size: 14, weight: .semibold))
                    .foregroundStyle(Sds.text(scheme))
                    .lineLimit(1)
                Spacer(minLength: 0)
                if let onSettings {
                    chromeIconButton(icon: .settings, action: onSettings)
                }
                if let onRefresh {
                    chromeIconButton(icon: .refresh, action: onRefresh)
                }
            }
            .padding(.horizontal, 16)
            .padding(.top, 10 + topSafeInset)
            .padding(.bottom, 10)
            .background(Sds.surface(scheme))

            Divider().background(Sds.line(scheme))

            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    statusPill(dot: bridgeDot, text: bridgeLabel)
                    statusPill(text: portLabel)
                    statusPill(text: versionLabel)
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 10)
            }
            .background(Sds.surface(scheme))

            Divider().background(Sds.line(scheme))
        }
    }

    private func chromeIconButton(icon: MonitorIcon, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            MonitorIconView(icon: icon, size: 18)
                .foregroundStyle(Sds.text(scheme))
                .frame(width: 28, height: 28)
                .background(Sds.gray100(scheme), in: RoundedRectangle(cornerRadius: 6))
                .overlay(
                    RoundedRectangle(cornerRadius: 6)
                        .stroke(Sds.gray300(scheme), lineWidth: 1)
                )
        }
        .buttonStyle(.plain)
    }

    private func statusPill(dot: DotState? = nil, text: String) -> some View {
        HStack(spacing: 6) {
            if let dot {
                Circle()
                    .fill(Sds.statusDot(dot))
                    .frame(width: 12, height: 12)
            }
            Text(text)
                .font(.system(size: 12))
                .foregroundStyle(Sds.muted(scheme))
                .lineLimit(1)
        }
        .padding(.horizontal, 10)
        .padding(.vertical, 4)
        .background(Sds.chip(scheme), in: Capsule())
        .overlay(Capsule().stroke(Sds.btnBorder(scheme), lineWidth: 1))
    }
}

/// Desktop `layout-wide` section: bordered surface card with sticky header + scroll body.
struct MonitorPane<Content: View>: View {
    @Environment(\.colorScheme) private var scheme
    let title: String
    var trailing: AnyView? = nil
    @ViewBuilder var content: () -> Content

    var body: some View {
        VStack(spacing: 0) {
            SectionHeader(title: title, trailing: trailing)
            ScrollView {
                content()
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.horizontal, 16)
                    .padding(.top, 10)
                    .padding(.bottom, 14)
            }
            .background(Sds.surface(scheme))
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .background(Sds.surface(scheme))
        .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 8, style: .continuous)
                .stroke(Sds.line(scheme), lineWidth: 1)
        )
    }
}

struct SectionHeader: View {
    @Environment(\.colorScheme) private var scheme
    let title: String
    var trailing: AnyView? = nil

    /// Matches Clear control (24) + vertical pad (8+8). Kept even when trailing is absent
    /// so Status / File / Selection headers match Activity / Messages.
    static let minHeight: CGFloat = 40

    var body: some View {
        HStack(spacing: 8) {
            Text(title.uppercased())
                .font(.system(size: 11, weight: .semibold))
                .tracking(0.66)
                .foregroundStyle(Sds.muted(scheme))
            Spacer(minLength: 0)
            if let trailing {
                trailing
            }
        }
        .padding(.horizontal, 16)
        .frame(maxWidth: .infinity, minHeight: Self.minHeight, alignment: .leading)
        .background(Sds.gray100(scheme))
    }
}

/// Warm Clear control that always occupies header space (opacity 0 when idle).
struct SectionClearButton: View {
    let visible: Bool
    let action: () -> Void

    var body: some View {
        Button("Clear", action: action)
            .buttonStyle(ClearHeaderButtonStyle())
            .opacity(visible ? 1 : 0)
            .disabled(!visible)
            .accessibilityHidden(!visible)
            .allowsHitTesting(visible)
    }
}

struct MonitorSection<Content: View>: View {
    @Environment(\.colorScheme) private var scheme
    let title: String
    var trailing: AnyView? = nil
    @ViewBuilder var content: () -> Content

    var body: some View {
        VStack(spacing: 0) {
            SectionHeader(title: title, trailing: trailing)
            content()
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, 16)
                .padding(.top, 10)
                .padding(.bottom, 14)
                .background(Sds.surface(scheme))
        }
    }
}

struct SectionGap: View {
    @Environment(\.colorScheme) private var scheme
    var body: some View {
        Sds.bg(scheme).frame(height: 8)
    }
}

/// Desktop/Android `.chip`: 12px / weight 500, pad 2×6, radius 4, min-height 18, hug width.
struct StatusChip: View {
    let text: String
    let pass: Bool

    var body: some View {
        Text(text)
            .font(.system(size: 12, weight: .medium))
            .foregroundStyle(pass ? Sds.chipAgreeFg : Sds.chipDriftFg)
            .padding(.horizontal, 6)
            .padding(.vertical, 2)
            .frame(minHeight: 18)
            .background(
                (pass ? Sds.chipAgreeBg : Sds.chipDriftBg),
                in: RoundedRectangle(cornerRadius: 4, style: .continuous)
            )
            .fixedSize(horizontal: true, vertical: true)
    }
}

/// Left-aligned wrap row — same behavior as Android `FlowLayout` / desktop `.chips`.
struct ChipFlowLayout: Layout {
    var spacing: CGFloat = 6

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let maxWidth = proposal.width ?? .infinity
        var x: CGFloat = 0
        var y: CGFloat = 0
        var rowHeight: CGFloat = 0
        var height: CGFloat = 0

        for sub in subviews {
            let size = sub.sizeThatFits(.unspecified)
            if x > 0, x + size.width > maxWidth {
                x = 0
                y += rowHeight + spacing
                rowHeight = 0
            }
            x += size.width + spacing
            rowHeight = max(rowHeight, size.height)
            height = y + rowHeight
        }
        return CGSize(width: maxWidth.isFinite ? maxWidth : x, height: height)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        let maxWidth = bounds.width
        var x = bounds.minX
        var y = bounds.minY
        var rowHeight: CGFloat = 0

        for sub in subviews {
            let size = sub.sizeThatFits(.unspecified)
            if x > bounds.minX, x + size.width > bounds.minX + maxWidth {
                x = bounds.minX
                y += rowHeight + spacing
                rowHeight = 0
            }
            sub.place(
                at: CGPoint(x: x, y: y),
                proposal: ProposedViewSize(width: size.width, height: size.height)
            )
            x += size.width + spacing
            rowHeight = max(rowHeight, size.height)
        }
    }
}

struct PrimaryButtonStyle: ButtonStyle {
    @Environment(\.colorScheme) private var scheme
    @Environment(\.isEnabled) private var isEnabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.system(size: 14, weight: .semibold))
            .foregroundStyle(Sds.onPrimary(scheme).opacity(isEnabled ? 1 : 0.5))
            .frame(maxWidth: .infinity)
            .padding(.vertical, 12)
            .background(
                Sds.primary(scheme).opacity(isEnabled ? (configuration.isPressed ? 0.85 : 1) : 0.4),
                in: RoundedRectangle(cornerRadius: 8)
            )
    }
}

struct OutlinedButtonStyle: ButtonStyle {
    @Environment(\.colorScheme) private var scheme
    @Environment(\.isEnabled) private var isEnabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.system(size: 14, weight: .semibold))
            .foregroundStyle(Sds.text(scheme).opacity(isEnabled ? 1 : 0.45))
            .frame(maxWidth: .infinity)
            .padding(.vertical, 12)
            .background(
                Sds.surface(scheme).opacity(configuration.isPressed ? 0.85 : 1),
                in: RoundedRectangle(cornerRadius: 8)
            )
            .overlay(
                RoundedRectangle(cornerRadius: 8)
                    .stroke(Sds.gray300(scheme), lineWidth: 1)
            )
    }
}

/// Desktop `.btn.tone-action` — warm muted Clear / Settings Close (no hover; pressed fill only).
struct ClearHeaderButtonStyle: ButtonStyle {
    @Environment(\.colorScheme) private var scheme

    func makeBody(configuration: Configuration) -> some View {
        let pressed = configuration.isPressed
        return configuration.label
            .font(.system(size: 11, weight: .medium))
            .foregroundStyle(Sds.text(scheme))
            .padding(.horizontal, 8)
            .frame(height: 24)
            .background(
                (pressed ? Sds.btnActionPressedBg(scheme) : Sds.btnActionBg(scheme)),
                in: RoundedRectangle(cornerRadius: 6)
            )
            .overlay(
                RoundedRectangle(cornerRadius: 6)
                    .stroke(
                        pressed ? Sds.btnActionPressedBorder(scheme) : Sds.btnActionBorder(scheme),
                        lineWidth: 1
                    )
            )
    }
}

/// Android `BottomNavigationView` twin — surface bar, text/muted tints, always-labeled.
struct MonitorBottomNav<Tab: Hashable>: View {
    @Environment(\.colorScheme) private var scheme
    @Binding var selection: Tab
    let items: [(tab: Tab, title: String, icon: MonitorIcon)]

    var body: some View {
        VStack(spacing: 0) {
            Rectangle()
                .fill(Sds.line(scheme))
                .frame(height: 1)
            HStack(spacing: 0) {
                ForEach(Array(items.enumerated()), id: \.offset) { _, item in
                    let selected = selection == item.tab
                    Button {
                        selection = item.tab
                    } label: {
                        VStack(spacing: 4) {
                            MonitorIconView(icon: item.icon, size: 24)
                                .frame(height: 24)
                            Text(item.title)
                                .font(.system(size: 12, weight: selected ? .medium : .regular))
                                .lineLimit(1)
                        }
                        .foregroundStyle(selected ? Sds.text(scheme) : Sds.muted(scheme))
                        .frame(maxWidth: .infinity)
                        .padding(.top, 8)
                        .padding(.bottom, 10)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityAddTraits(selected ? .isSelected : [])
                    .accessibilityLabel(item.title)
                }
            }
        }
        .background(Sds.surface(scheme).ignoresSafeArea(edges: .bottom))
    }
}
