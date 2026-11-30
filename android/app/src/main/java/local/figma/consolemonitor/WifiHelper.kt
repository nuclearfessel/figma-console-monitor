package local.figma.consolemonitor

import android.content.Context
import android.content.Intent
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.net.wifi.WifiManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import java.util.concurrent.atomic.AtomicBoolean

object WifiHelper {
    fun isWifiEnabled(context: Context): Boolean {
        val wifi = context.applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager
        return wifi.isWifiEnabled
    }

    /** True when the device currently has a Wi‑Fi network (not merely radio on). */
    fun hasWifiTransport(context: Context): Boolean {
        val cm = context.applicationContext.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        val network = cm.activeNetwork ?: return false
        val caps = cm.getNetworkCapabilities(network) ?: return false
        return caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)
    }

    /**
     * Prefer Wi‑Fi for process traffic so LAN IPs are not attempted over cellular
     * (Android often makes cellular the default route, which stalls private-IP connects).
     *
     * Calls [onReady] with the Wi‑Fi [Network] when bound, or null if we timed out /
     * could not bind (caller may still try; route may already be Wi‑Fi).
     */
    fun bindProcessToWifi(
        context: Context,
        timeoutMs: Long = 6_000L,
        onReady: (Network?) -> Unit,
    ) {
        val app = context.applicationContext
        val cm = app.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        val main = Handler(Looper.getMainLooper())
        val done = AtomicBoolean(false)

        fun finish(network: Network?) {
            if (!done.compareAndSet(false, true)) return
            try {
                if (network != null) {
                    cm.bindProcessToNetwork(network)
                }
            } catch (_: Exception) {
                // continue anyway
            }
            main.post { onReady(network) }
        }

        // Already on Wi‑Fi — bind immediately.
        val active = cm.activeNetwork
        val activeCaps = active?.let { cm.getNetworkCapabilities(it) }
        if (active != null && activeCaps?.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) == true) {
            finish(active)
            return
        }

        // Look for any existing Wi‑Fi network (even if cellular is "active").
        for (network in cm.allNetworks) {
            val caps = cm.getNetworkCapabilities(network) ?: continue
            if (caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)) {
                finish(network)
                return
            }
        }

        val request = NetworkRequest.Builder()
            .addTransportType(NetworkCapabilities.TRANSPORT_WIFI)
            .build()

        val callback = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) {
                try {
                    cm.unregisterNetworkCallback(this)
                } catch (_: Exception) {
                }
                finish(network)
            }

            override fun onUnavailable() {
                try {
                    cm.unregisterNetworkCallback(this)
                } catch (_: Exception) {
                }
                finish(null)
            }
        }

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                cm.requestNetwork(request, callback, timeoutMs.toInt().coerceIn(1_000, 30_000))
            } else {
                cm.requestNetwork(request, callback)
                main.postDelayed({
                    try {
                        cm.unregisterNetworkCallback(callback)
                    } catch (_: Exception) {
                    }
                    finish(null)
                }, timeoutMs)
            }
        } catch (_: Exception) {
            finish(null)
        }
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
