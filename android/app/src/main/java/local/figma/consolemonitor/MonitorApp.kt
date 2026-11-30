package local.figma.consolemonitor

import android.app.Application

class MonitorApp : Application() {
    override fun onCreate() {
        super.onCreate()
        ThemeHelper.applyFromPrefs(this)
    }
}
