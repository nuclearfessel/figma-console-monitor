package local.figma.consolemonitor

object MonitorContract {
    /** Must match shared/monitor-api-version.json and BuildConfig.MONITOR_API_VERSION. */
    const val EXPECTED_API_VERSION = 5

    /**
     * Accept the expected API and one prior revision so phones keep syncing when the
     * desktop MCP patch lags the shared contract (e.g. PC still emits 3 while phones expect 4).
     */
    fun isCompatible(api: Int, buildConfigVersion: Int = EXPECTED_API_VERSION): Boolean {
        if (api < 0) return true
        val expected = maxOf(EXPECTED_API_VERSION, buildConfigVersion)
        return api == expected || api == expected - 1
    }
}
