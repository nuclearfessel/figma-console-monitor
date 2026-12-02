import Foundation

enum MonitorContract {
    /// Must match shared/monitor-api-version.json and the desktop relay.
    static let expectedApiVersion = 5

    /// Accept expected and one prior revision so phones keep syncing across MCP patch lag.
    static func isCompatible(_ api: Int) -> Bool {
        if api < 0 { return true }
        return api == expectedApiVersion || api == expectedApiVersion - 1
    }
}
