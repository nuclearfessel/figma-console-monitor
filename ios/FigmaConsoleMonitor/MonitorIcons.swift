import SwiftUI

/// Android Material vector icons (same pathData as `android/.../drawable/ic_*.xml`).
enum MonitorIcon: String, CaseIterable {
    case refresh
    case status
    case activity
    case messages
    case settings

    /// 24×24 Material pathData from the Android drawables.
    var pathData: String {
        switch self {
        case .refresh:
            return "M17.65,6.35C16.2,4.9 14.21,4 12,4c-4.42,0 -7.99,3.58 -7.99,8s3.57,8 7.99,8c3.73,0 6.84,-2.55 7.73,-6h-2.08c-0.82,2.33 -3.04,4 -5.65,4 -3.31,0 -6,-2.69 -6,-6s2.69,-6 6,-6c1.66,0 3.14,0.69 4.22,1.78L13,11h7V4l-2.35,2.35z"
        case .status:
            return "M9,16.17L4.83,12l-1.42,1.41L9,19 21,7l-1.41,-1.41z"
        case .activity:
            return "M13,3c-4.97,0 -9,4.03 -9,9H1l3.89,3.89 0.07,0.14L9,12H6c0,-3.87 3.13,-7 7,-7s7,3.13 7,7 -3.13,7 -7,7c-1.93,0 -3.68,-0.79 -4.94,-2.06l-1.42,1.42C8.27,19.99 10.51,21 13,21c4.97,0 9,-4.03 9,-9s-4.03,-9 -9,-9zM12,8v5l4.25,2.52 0.77,-1.28 -3.52,-2.09V8H12z"
        case .messages:
            return "M20,2H4c-1.1,0 -2,0.9 -2,2v18l4,-4h14c1.1,0 2,-0.9 2,-2V4c0,-1.1 -0.9,-2 -2,-2zM20,16H5.17L4,17.17V4h16v12zM7,9h10v2H7V9zM7,6h7v2H7V6zM7,12h10v2H7v-2z"
        case .settings:
            return "M19.14,12.94c0.04,-0.31 0.06,-0.63 0.06,-0.94 0,-0.31 -0.02,-0.63 -0.06,-0.94l2.03,-1.58c0.18,-0.14 0.23,-0.41 0.12,-0.61l-1.92,-3.32c-0.12,-0.22 -0.37,-0.29 -0.59,-0.22l-2.39,0.96c-0.5,-0.38 -1.03,-0.7 -1.62,-0.94L14.4,2.81c-0.04,-0.24 -0.24,-0.41 -0.48,-0.41h-3.84c-0.24,0 -0.43,0.17 -0.47,0.41L9.25,5.35C8.66,5.59 8.12,5.92 7.63,6.29L5.24,5.33c-0.22,-0.08 -0.47,0 -0.59,0.22L2.74,8.87C2.62,9.08 2.66,9.34 2.86,9.48l2.03,1.58C4.84,11.37 4.8,11.69 4.8,12s0.02,0.63 0.06,0.94l-2.03,1.58c-0.18,0.14 -0.23,0.41 -0.12,0.61l1.92,3.32c0.12,0.22 0.37,0.29 0.59,0.22l2.39,-0.96c0.5,0.38 1.03,0.7 1.62,0.94l0.36,2.54c0.05,0.24 0.24,0.41 0.48,0.41h3.84c0.24,0 0.44,-0.17 0.47,-0.41l0.36,-2.54c0.59,-0.24 1.13,-0.56 1.62,-0.94l2.39,0.96c0.22,0.08 0.47,0 0.59,-0.22l1.92,-3.32c0.12,-0.22 0.07,-0.47 -0.12,-0.61l-2.01,-1.58zM12,15.6c-1.98,0 -3.6,-1.62 -3.6,-3.6s1.62,-3.6 3.6,-3.6 3.6,1.62 3.6,3.6 -1.62,3.6 -3.6,3.6z"
        }
    }
}

struct MonitorIconView: View {
    let icon: MonitorIcon
    var size: CGFloat = 24

    var body: some View {
        AndroidVectorShape(pathData: icon.pathData)
            .fill()
            .frame(width: size, height: size)
            .environment(\.layoutDirection, .leftToRight)
    }
}

/// Filled Material-style path in a 24×24 viewport (matches Android vector drawables).
private struct AndroidVectorShape: Shape {
    let pathData: String

    func path(in rect: CGRect) -> Path {
        let parsed = AndroidPathParser.parse(pathData)
        let t = CGAffineTransform(a: rect.width / 24, b: 0, c: 0, d: rect.height / 24, tx: rect.minX, ty: rect.minY)
        return parsed.applying(t)
    }
}

/// Minimal SVG/Android pathData parser for M/L/H/V/C/S/Z (absolute + relative).
private enum AndroidPathParser {
    static func parse(_ data: String) -> Path {
        var path = Path()
        let tokens = tokenize(data)
        var i = 0
        var cx: CGFloat = 0
        var cy: CGFloat = 0
        var startX: CGFloat = 0
        var startY: CGFloat = 0
        var lastCX: CGFloat = 0
        var lastCY: CGFloat = 0
        var hasLastC = false

        func readNumber() -> CGFloat {
            guard i < tokens.count, let v = Double(tokens[i]) else { return 0 }
            i += 1
            return CGFloat(v)
        }

        while i < tokens.count {
            let cmd = tokens[i]
            guard cmd.count == 1, cmd.first?.isLetter == true else {
                i += 1
                continue
            }
            i += 1
            let c = cmd.first!

            switch c {
            case "M", "m":
                let rel = c == "m"
                var first = true
                while i < tokens.count, Double(tokens[i]) != nil {
                    let x = readNumber()
                    let y = readNumber()
                    if rel {
                        cx += x
                        cy += y
                    } else {
                        cx = x
                        cy = y
                    }
                    if first {
                        path.move(to: CGPoint(x: cx, y: cy))
                        startX = cx
                        startY = cy
                        first = false
                    } else {
                        path.addLine(to: CGPoint(x: cx, y: cy))
                    }
                    hasLastC = false
                }
            case "L", "l":
                let rel = c == "l"
                while i < tokens.count, Double(tokens[i]) != nil {
                    let x = readNumber()
                    let y = readNumber()
                    if rel {
                        cx += x
                        cy += y
                    } else {
                        cx = x
                        cy = y
                    }
                    path.addLine(to: CGPoint(x: cx, y: cy))
                    hasLastC = false
                }
            case "H", "h":
                let rel = c == "h"
                while i < tokens.count, Double(tokens[i]) != nil {
                    let x = readNumber()
                    cx = rel ? cx + x : x
                    path.addLine(to: CGPoint(x: cx, y: cy))
                    hasLastC = false
                }
            case "V", "v":
                let rel = c == "v"
                while i < tokens.count, Double(tokens[i]) != nil {
                    let y = readNumber()
                    cy = rel ? cy + y : y
                    path.addLine(to: CGPoint(x: cx, y: cy))
                    hasLastC = false
                }
            case "C", "c":
                let rel = c == "c"
                while i < tokens.count, Double(tokens[i]) != nil {
                    var x1 = readNumber()
                    var y1 = readNumber()
                    var x2 = readNumber()
                    var y2 = readNumber()
                    var x = readNumber()
                    var y = readNumber()
                    if rel {
                        x1 += cx; y1 += cy
                        x2 += cx; y2 += cy
                        x += cx; y += cy
                    }
                    path.addCurve(
                        to: CGPoint(x: x, y: y),
                        control1: CGPoint(x: x1, y: y1),
                        control2: CGPoint(x: x2, y: y2)
                    )
                    lastCX = x2
                    lastCY = y2
                    hasLastC = true
                    cx = x
                    cy = y
                }
            case "S", "s":
                let rel = c == "s"
                while i < tokens.count, Double(tokens[i]) != nil {
                    var x2 = readNumber()
                    var y2 = readNumber()
                    var x = readNumber()
                    var y = readNumber()
                    if rel {
                        x2 += cx; y2 += cy
                        x += cx; y += cy
                    }
                    let x1 = hasLastC ? 2 * cx - lastCX : cx
                    let y1 = hasLastC ? 2 * cy - lastCY : cy
                    path.addCurve(
                        to: CGPoint(x: x, y: y),
                        control1: CGPoint(x: x1, y: y1),
                        control2: CGPoint(x: x2, y: y2)
                    )
                    lastCX = x2
                    lastCY = y2
                    hasLastC = true
                    cx = x
                    cy = y
                }
            case "Z", "z":
                path.closeSubpath()
                cx = startX
                cy = startY
                hasLastC = false
            default:
                break
            }
        }
        return path
    }

    private static func tokenize(_ data: String) -> [String] {
        var out: [String] = []
        var num = ""
        func flushNum() {
            if !num.isEmpty {
                out.append(num)
                num = ""
            }
        }
        for ch in data {
            if ch.isLetter {
                flushNum()
                out.append(String(ch))
            } else if ch == "-" || ch == "+" {
                // New number (including after another number: 1-2)
                if !num.isEmpty, num.last != "e", num.last != "E" {
                    flushNum()
                }
                num.append(ch)
            } else if ch == "." {
                if num.contains(".") {
                    flushNum()
                }
                num.append(ch)
            } else if ch.isNumber || ch == "e" || ch == "E" {
                num.append(ch)
            } else {
                flushNum()
            }
        }
        flushNum()
        return out
    }
}
