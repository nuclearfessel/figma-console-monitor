package local.figma.consolemonitor

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.os.IBinder
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import okhttp3.Call
import okhttp3.Callback
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okio.BufferedSource
import org.json.JSONObject
import java.io.IOException
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

class MonitorService : Service() {
    private val client = OkHttpClient.Builder()
        .readTimeout(0, TimeUnit.MILLISECONDS)
        .retryOnConnectionFailure(true)
        .build()

    private var call: Call? = null
    private var statusCall: Call? = null
    private val running = AtomicBoolean(false)
    private var lastBridge: Boolean? = null
    private var apiMismatch = false
    private var lastSystemStatusFetch = 0L
    private val statusHandler = android.os.Handler(android.os.Looper.getMainLooper())
    private val statusTick = object : Runnable {
        override fun run() {
            if (!running.get()) return
            fetchSystemStatus()
            statusHandler.postDelayed(this, 12_000)
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_STOP -> {
                stopMonitor()
                stopForeground(STOP_FOREGROUND_REMOVE)
                stopSelf()
                return START_NOT_STICKY
            }
            else -> {
                startForeground(NOTIF_ONGOING, buildOngoing("Connecting to your PC…"))
                startMonitor()
            }
        }
        return START_STICKY
    }

    private fun startMonitor() {
        if (!running.compareAndSet(false, true)) return
        val prefs = Prefs(this)
        val base = prefs.baseHttp()
        if (base == null) {
            val title = "Need setup"
            val body =
                "What changed: nothing saved yet. Where: this phone. Do this: enter the PC address and access code from the desktop monitor."
            publishStatus(title, body)
            notifyHealth(title, body)
            running.set(false)
            stopSelf()
            return
        }
        publishStatus(
            "Connecting to your PC…",
            "Reaching ${prefs.host}:${prefs.port}. Keep the desktop monitor open on the same Wi‑Fi."
        )
        statusHandler.removeCallbacks(statusTick)
        statusHandler.post(statusTick)
        val url = "$base/monitor/stream"
        val req = Request.Builder()
            .url(url)
            .header("Authorization", "Bearer ${prefs.token}")
            .get()
            .build()
        call = client.newCall(req)
        call?.enqueue(object : Callback {
            override fun onFailure(call: Call, e: IOException) {
                if (!running.get()) return
                val title = "Can't reach your PC"
                val body =
                    "What changed: the phone lost contact. Where: your Wi‑Fi. Do this: keep the desktop monitor open and stay on the same network. (${e.message ?: "connection failed"})"
                publishStatus(title, body)
                notifyHealth(title, body)
                lastBridge = null
                running.set(false)
                android.os.Handler(mainLooper).postDelayed({
                    if (running.get().not()) startMonitor()
                }, 4000)
            }

            override fun onResponse(call: Call, response: Response) {
                if (!response.isSuccessful) {
                    val title = if (response.code == 401) "Access code doesn't match" else "PC refused the connection"
                    val body = if (response.code == 401) {
                        "What changed: the PC rejected the code. Where: the access code field. Do this: copy the code again from the desktop monitor — watch for 0 vs O and 1 vs l."
                    } else {
                        "What changed: the phone request failed (code ${response.code}). Where: desktop monitor. Do this: check phone sharing is on."
                    }
                    publishStatus(title, body)
                    notifyHealth(title, body)
                    response.close()
                    running.set(false)
                    android.os.Handler(mainLooper).postDelayed({ startMonitor() }, 4000)
                    return
                }
                val source = response.body?.source() ?: return
                try {
                    readSse(source)
                } catch (e: Exception) {
                    if (running.get()) {
                        val title = "Live updates paused"
                        val body =
                            "What changed: the live link stopped. Where: Wi‑Fi to your PC. Do this: wait a moment or tap Save and watch again. (${e.message ?: "disconnected"})"
                        publishStatus(title, body)
                        notifyHealth(title, body)
                    }
                } finally {
                    response.close()
                    running.set(false)
                    if (!apiMismatch) {
                        android.os.Handler(mainLooper).postDelayed({ startMonitor() }, 2500)
                    }
                }
            }
        })
    }

    private fun publishStatus(title: String, detail: String) {
        updateOngoing(title)
        val i = Intent(ACTION_STATUS).apply {
            setPackage(packageName)
            putExtra(EXTRA_TITLE, title)
            putExtra(EXTRA_DETAIL, detail)
        }
        sendBroadcast(i)
    }

    private fun readSse(source: BufferedSource) {
        while (running.get()) {
            val line = source.readUtf8Line() ?: break
            if (!line.startsWith("data:")) continue
            val payload = line.removePrefix("data:").trim()
            if (payload.isEmpty()) continue
            handleSnapshot(JSONObject(payload))
        }
    }

    private fun handleSnapshot(json: JSONObject) {
        val api = json.optInt("monitorApiVersion", -1)
        if (api != -1 && api != MonitorContract.EXPECTED_API_VERSION && api != BuildConfig.MONITOR_API_VERSION) {
            apiMismatch = true
            val msg =
                "What changed: the PC helper was updated. Where: this phone app. Do this: on the PC run update-mcp, then install the new phone app."
            updateOngoing("Phone app is out of date")
            notifyHealth("Phone app is out of date", msg)
            stopMonitor()
            return
        }

        val bridge = json.optBoolean("bridgeConnected", false)
        val active = json.optJSONObject("activeFile")
        val fileName = active?.optString("fileName") ?: "—"
        val page = active?.optString("currentPage") ?: "—"
        updateOngoing(
            if (bridge) "Connected to Figma — $fileName ($page)"
            else "Reached your PC — open Desktop Bridge in Figma"
        )

        broadcastUi(json)
        maybeFetchSystemStatus()

        if (lastBridge == null) {
            lastBridge = bridge
        } else if (lastBridge != bridge) {
            if (bridge) {
                notifyHealth(
                    "Figma is sharing again",
                    "What changed: Desktop Bridge reconnected. Where: $fileName on your PC."
                )
            } else {
                notifyHealth(
                    "Figma stopped sharing",
                    "What changed: Desktop Bridge closed or lost. Where: your PC. Do this: in Figma run Plugins → Development → Figma Desktop Bridge."
                )
            }
            lastBridge = bridge
        }
    }

    private fun broadcastUi(json: JSONObject) {
        val i = Intent(ACTION_SNAPSHOT).apply {
            setPackage(packageName)
            putExtra(EXTRA_JSON, json.toString())
        }
        sendBroadcast(i)
    }

    private fun maybeFetchSystemStatus() {
        val now = System.currentTimeMillis()
        if (now - lastSystemStatusFetch < 8_000) return
        fetchSystemStatus()
    }

    private fun fetchSystemStatus() {
        val prefs = Prefs(this)
        val base = prefs.baseHttp() ?: return
        lastSystemStatusFetch = System.currentTimeMillis()
        statusCall?.cancel()
        val req = Request.Builder()
            .url("$base/system-status")
            .header("Authorization", "Bearer ${prefs.token}")
            .get()
            .build()
        statusCall = client.newCall(req)
        statusCall?.enqueue(object : Callback {
            override fun onFailure(call: Call, e: IOException) {
                // keep last known status on screen
            }

            override fun onResponse(call: Call, response: Response) {
                response.use { res ->
                    if (!res.isSuccessful) return
                    val body = res.body?.string() ?: return
                    val i = Intent(ACTION_SYSTEM_STATUS).apply {
                        setPackage(packageName)
                        putExtra(EXTRA_JSON, body)
                    }
                    sendBroadcast(i)
                }
            }
        })
    }

    private fun stopMonitor() {
        running.set(false)
        statusHandler.removeCallbacks(statusTick)
        call?.cancel()
        call = null
        statusCall?.cancel()
        statusCall = null
    }

    private fun nm() = getSystemService(NOTIFICATION_SERVICE) as NotificationManager

    private fun ensureChannels() {
        val ch = NotificationChannel(CHANNEL_HEALTH, getString(R.string.channel_health), NotificationManager.IMPORTANCE_DEFAULT)
        nm().createNotificationChannel(ch)
        val ongoing = NotificationChannel(CHANNEL_ONGOING, "Monitoring", NotificationManager.IMPORTANCE_LOW)
        nm().createNotificationChannel(ongoing)
    }

    private fun buildOngoing(text: String): Notification {
        ensureChannels()
        val open = PendingIntent.getActivity(
            this, 0, Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val stop = PendingIntent.getService(
            this, 1,
            Intent(this, MonitorService::class.java).setAction(ACTION_STOP),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        return NotificationCompat.Builder(this, CHANNEL_ONGOING)
            .setContentTitle(getString(R.string.app_name))
            .setContentText(text)
            .setSmallIcon(R.drawable.ic_launcher_foreground)
            .setContentIntent(open)
            .addAction(0, "Stop", stop)
            .setOngoing(true)
            .build()
    }

    private fun updateOngoing(text: String) {
        startForeground(NOTIF_ONGOING, buildOngoing(text))
    }

    private fun notifyHealth(title: String, body: String) {
        ensureChannels()
        val n = NotificationCompat.Builder(this, CHANNEL_HEALTH)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setSmallIcon(R.drawable.ic_launcher_foreground)
            .setAutoCancel(true)
            .build()
        NotificationManagerCompat.from(this).notify((System.currentTimeMillis() % 100000).toInt(), n)
    }

    override fun onDestroy() {
        stopMonitor()
        super.onDestroy()
    }

    companion object {
        const val ACTION_STOP = "local.figma.consolemonitor.STOP"
        const val ACTION_SNAPSHOT = "local.figma.consolemonitor.SNAPSHOT"
        const val ACTION_STATUS = "local.figma.consolemonitor.STATUS"
        const val ACTION_SYSTEM_STATUS = "local.figma.consolemonitor.SYSTEM_STATUS"
        const val EXTRA_JSON = "json"
        const val EXTRA_TITLE = "title"
        const val EXTRA_DETAIL = "detail"
        private const val CHANNEL_HEALTH = "health"
        private const val CHANNEL_ONGOING = "ongoing"
        private const val NOTIF_ONGOING = 42

        fun start(context: Context) {
            val i = Intent(context, MonitorService::class.java)
            context.startForegroundService(i)
        }

        fun stop(context: Context) {
            val i = Intent(context, MonitorService::class.java).setAction(ACTION_STOP)
            context.startService(i)
        }
    }
}
