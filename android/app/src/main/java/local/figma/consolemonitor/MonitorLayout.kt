package local.figma.consolemonitor

import android.content.res.Configuration

/**
 * Same breakpoint as desktop `layout-wide` and iOS WideDashboard (≥960).
 * Uses available width in dp so landscape tablets/foldables switch automatically;
 * typical phones stay on the tabbed chrome even when rotated.
 */
object MonitorLayout {
    const val WIDE_MIN_WIDTH_DP = 960

    fun prefersWideDashboard(configuration: Configuration): Boolean {
        return configuration.screenWidthDp >= WIDE_MIN_WIDTH_DP
    }
}
