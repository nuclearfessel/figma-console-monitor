package local.figma.consolemonitor

import android.content.Context

class Prefs(context: Context) {
    private val sp = context.getSharedPreferences("monitor", Context.MODE_PRIVATE)

    var host: String
        get() = sp.getString("host", "") ?: ""
        set(v) = sp.edit().putString("host", v).apply()

    var port: Int
        get() = sp.getInt("port", 9323)
        set(v) = sp.edit().putInt("port", v).apply()

    var token: String
        get() = sp.getString("token", "") ?: ""
        set(v) = sp.edit().putString("token", v).apply()

    /** Theme ids (legacy sds-* keys): sds-light | sds-dark | sds-system */
    var theme: String
        get() = ThemeHelper.normalize(sp.getString("theme", ThemeHelper.SDS_SYSTEM))
        set(v) = sp.edit().putString("theme", ThemeHelper.normalize(v)).apply()

    fun isPaired(): Boolean = host.isNotBlank() && token.isNotBlank()

    /** Persist pairing before starting the monitor service (commit, not apply). */
    fun savePairing(host: String, port: Int, token: String) {
        sp.edit()
            .putString("host", host.trim())
            .putInt("port", port)
            .putString("token", token.trim())
            .commit()
    }

    fun baseHttp(): String? {
        if (!isPaired()) return null
        return "http://$host:$port"
    }
}
