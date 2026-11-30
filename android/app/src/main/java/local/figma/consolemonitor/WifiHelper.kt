package local.figma.consolemonitor

import android.content.Context
import android.content.Intent
import android.net.wifi.WifiManager
import android.os.Build
import android.provider.Settings

object WifiHelper {
    fun isWifiEnabled(context: Context): Boolean {
        val wifi = context.applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager
        return wifi.isWifiEnabled
    }

    /**
     * Best-effort Wi‑Fi enable. Android 10+ blocks silent enable, so callers should
     * open [wifiSettingsIntent] when this returns false.
     */
    @Suppress("DEPRECATION")
    fun tryEnableWifi(context: Context): Boolean {
        val wifi = context.applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager
        if (wifi.isWifiEnabled) return true
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            return try {
                wifi.isWifiEnabled = true
                true
            } catch (_: SecurityException) {
                false
            }
        }
        return false
    }

    fun wifiSettingsIntent(): Intent {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            Intent(Settings.Panel.ACTION_WIFI)
        } else {
            Intent(Settings.ACTION_WIFI_SETTINGS)
        }
    }
}
