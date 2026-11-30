package local.figma.consolemonitor

import android.content.Context
import androidx.appcompat.app.AppCompatDelegate

object ThemeHelper {
    const val SDS_LIGHT = "sds-light"
    const val SDS_DARK = "sds-dark"
    const val SDS_SYSTEM = "sds-system"

    fun normalize(theme: String?): String = when (theme?.lowercase()) {
        SDS_DARK, "dark" -> SDS_DARK
        SDS_LIGHT, "light" -> SDS_LIGHT
        SDS_SYSTEM, "system" -> SDS_SYSTEM
        else -> SDS_SYSTEM
    }

    fun apply(theme: String?) {
        val mode = when (normalize(theme)) {
            SDS_DARK -> AppCompatDelegate.MODE_NIGHT_YES
            SDS_LIGHT -> AppCompatDelegate.MODE_NIGHT_NO
            else -> AppCompatDelegate.MODE_NIGHT_FOLLOW_SYSTEM
        }
        AppCompatDelegate.setDefaultNightMode(mode)
    }

    fun applyFromPrefs(context: Context) {
        apply(Prefs(context).theme)
    }
}
