package local.figma.consolemonitor

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.net.Network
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
import java.net.InetSocketAddress
import java.net.Socket
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger

class MonitorService : Service() {
    /** Default client — replaced with a Wi‑Fi–bound client when possible. */
    @Volatile
    private var client: OkHttpClient = buildClient(null)

    private var call: Call? = null
    private var statusCall: Call? = null
    private var probeCall: Call? = null
    private val running = AtomicBoolean(false)
    private val generation = AtomicInteger(0)
    private var lastBridge: Boolean? = null
    private var apiMismatch = false
    private var lastSystemStatusFetch = 0L
    /** Last Bridge file/page/selection seen on the SSE stream — used to prioritize System Status. */
    private var lastActiveFileKey: String? = null
    private var lastActivePage: String? = null
    private var lastSelectionSig: String? = null
    private var wifiNetwork: Network? = null
    @Volatile private var lastStatusTitle: String? = null
    @Volatile private var lastStatusDetail: String? = null
    /** When true, skip “Connecting…” / retry chrome broadcasts so refresh doesn’t flash the UI. */
    private val quietUi = AtomicBoolean(false)
    private val statusHandler = android.os.Handler(android.os.Looper.getMainLooper())
    /** Coalesce rapid SSE ticks — desktop recomputes Check! on every snapshot; phones debounce. */
    private val statusDebounce = Runnable { fetchSystemStatus(force = true) }
    private val statusTick = object : Runnable {
        override fun run() {
            if (!running.get()) return
            fetchSystemStatus(force = false)
            statusHandler.postDelayed(this, 12_000)
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_STOP -> {
                stopMonitor()
                clearUiCache()
                stopForeground(STOP_FOREGROUND_REMOVE)
                stopSelf()
                return START_NOT_STICKY
            }
            ACTION_RESTART -> {
                // Fresh QR / host change — tear down and reconnect with connecting chrome.
                quietUi.set(false)
                stopMonitor()
                startForeground(NOTIF_ONGOING, buildOngoing("Connecting to your PC…"))
                startMonitor()
            }
            ACTION_REFRESH_QUIET -> {
                // Toolbar refresh — keep current UI; soft-resync stream + System Status.
                startForeground(
                    NOTIF_ONGOING,
                    buildOngoing(lastStatusTitle ?: "Connected to your PC")
                )
                quietSoftReconnect()
            }
            else -> {
                // ACTION_ENSURE / sticky restart / legacy start:
                // Keep the live SSE stream if already running (theme recreate must not drop Wi‑Fi sync).
                if (running.get()) {
                    startForeground(
                        NOTIF_ONGOING,
                        buildOngoing(lastStatusTitle ?: "Connected to your PC")
                    )
                    rebroadcastCachedUi()
                } else {
                    startForeground(NOTIF_ONGOING, buildOngoing("Connecting to your PC…"))
                    startMonitor()
                }
            }
        }
        return START_STICKY
    }

    private fun buildClient(network: Network?): OkHttpClient {
        val builder = OkHttpClient.Builder()
            .connectTimeout(3, TimeUnit.SECONDS)
            .readTimeout(0, TimeUnit.MILLISECONDS) // SSE stays open
            .writeTimeout(8, TimeUnit.SECONDS)
            .callTimeout(0, TimeUnit.MILLISECONDS)
            .retryOnConnectionFailure(true)
        if (network != null) {
            builder.socketFactory(network.socketFactory)
        }
        return builder.build()
    }

    private fun startMonitor() {
        val gen = generation.incrementAndGet()
        running.set(true)
        apiMismatch = false
        lastBridge = null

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
            "Reaching ${prefs.host}:${prefs.port} on Wi‑Fi. Keep the desktop monitor open."
        )

        // Bind to Wi‑Fi first — cellular default route is the usual “hangs forever” cause on LAN.
        WifiHelper.bindProcessToWifi(this, timeoutMs = 5_000L) { network ->
            if (generation.get() != gen || !running.get()) return@bindProcessToWifi
            wifiNetwork = network
            client = buildClient(network)
            if (network == null) {
                publishStatus(
                    "Connecting to your PC…",
                    "Wi‑Fi not confirmed yet — still trying ${prefs.host}:${prefs.port}."
                )
            }
            probeThenStream(gen, prefs, base)
        }
    }

    private fun probeThenStream(gen: Int, prefs: Prefs, base: String) {
        if (generation.get() != gen || !running.get()) return

        // Fast TCP reachability on the Wi‑Fi network (fails in ~1.5s, not a long HTTP hang).
        val network = wifiNetwork
        Thread {
            val reachable = tryTcp(network, prefs.host, prefs.port, 1_500)
            statusHandler.post {
                if (generation.get() != gen || !running.get()) return@post
                if (!reachable) {
                    val title = "Can't reach your PC yet"
                    val body =
                        "What changed: no answer from ${prefs.host}:${prefs.port}. Where: Wi‑Fi / firewall. Do this: same network as the PC, desktop monitor open, firewall allows 9323. Retrying…"
                    publishStatus(title, body)
                    scheduleRestart(gen, 1_200L)
                    return@post
                }
                // Public /pair is cheap auth-free proof the relay is up.
                val probeReq = Request.Builder()
                    .url("$base/pair")
                    .get()
                    .build()
                probeCall?.cancel()
                probeCall = client.newCall(probeReq)
                probeCall?.enqueue(object : Callback {
                    override fun onFailure(call: Call, e: IOException) {
                        if (generation.get() != gen || !running.get()) return
                        publishStatus(
                            "Can't reach your PC yet",
                            "What changed: probe failed (${e.message ?: "error"}). Where: Wi‑Fi to ${prefs.host}. Retrying…"
                        )
                        scheduleRestart(gen, 1_200L)
                    }

                    override fun onResponse(call: Call, response: Response) {
                        response.close()
                        if (generation.get() != gen || !running.get()) return
                        if (!response.isSuccessful) {
                            publishStatus(
                                "PC refused the probe",
                                "What changed: HTTP ${response.code} from the relay. Where: desktop monitor. Retrying…"
                            )
                            scheduleRestart(gen, 1_500L)
                            return
                        }
                        openSse(gen, prefs, base)
                    }
                })
            }
        }.start()
    }

    private fun tryTcp(network: Network?, host: String, port: Int, timeoutMs: Int): Boolean {
        return try {
            val socket = if (network != null) {
                network.socketFactory.createSocket()
            } else {
                Socket()
            }
            socket.use { s ->
                s.connect(InetSocketAddress(host, port), timeoutMs)
                true
            }
        } catch (_: Exception) {
            false
        }
    }

    private fun openSse(gen: Int, prefs: Prefs, base: String) {
        if (generation.get() != gen || !running.get()) return
        publishStatus(
            "Connected to relay — waiting for live data…",
            "PC link ${prefs.host}:${prefs.port}. Opening live stream…"
        )
        statusHandler.removeCallbacks(statusTick)
        statusHandler.post(statusTick)

        val url = "$base/monitor/stream"
        val req = Request.Builder()
            .url(url)
            .header("Authorization", "Bearer ${prefs.token}")
            .get()
            .build()
        call?.cancel()
        call = client.newCall(req)
        call?.enqueue(object : Callback {
            override fun onFailure(call: Call, e: IOException) {
                if (generation.get() != gen || !running.get()) return
                val title = "Can't reach your PC"
                val body =
                    "What changed: the phone lost contact. Where: your Wi‑Fi. Do this: keep the desktop monitor open and stay on the same network. (${e.message ?: "connection failed"})"
                publishStatus(title, body)
                notifyHealth(title, body)
                lastBridge = null
                scheduleRestart(gen, 1_500L)
            }

            override fun onResponse(call: Call, response: Response) {
                if (generation.get() != gen) {
                    response.close()
                    return
                }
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
                    // Don't hammer on bad token
                    val delay = if (response.code == 401) 5_000L else 1_500L
                    scheduleRestart(gen, delay)
                    return
                }
                val source = response.body?.source() ?: return
                try {
                    readSse(source)
                } catch (e: Exception) {
                    if (running.get() && generation.get() == gen) {
                        val title = "Live updates paused"
                        val body =
                            "What changed: the live link stopped. Where: Wi‑Fi to your PC. Do this: wait a moment or tap refresh. (${e.message ?: "disconnected"})"
                        publishStatus(title, body)
                        notifyHealth(title, body)
                    }
                } finally {
                    response.close()
                    if (running.get() && generation.get() == gen && !apiMismatch) {
                        scheduleRestart(gen, 1_200L)
                    }
                }
            }
        })
    }

    private fun scheduleRestart(gen: Int, delayMs: Long) {
        if (generation.get() != gen) return
        statusHandler.postDelayed({
            if (generation.get() != gen) return@postDelayed
            if (!running.get()) return@postDelayed
            // Soft restart without tearing down the foreground service.
            call?.cancel()
            probeCall?.cancel()
            statusCall?.cancel()
            val prefs = Prefs(this)
            val base = prefs.baseHttp() ?: return@postDelayed
            WifiHelper.bindProcessToWifi(this, timeoutMs = 3_000L) { network ->
                if (generation.get() != gen || !running.get()) return@bindProcessToWifi
                wifiNetwork = network
                client = buildClient(network)
                probeThenStream(gen, prefs, base)
            }
        }, delayMs)
    }

    private fun publishStatus(title: String, detail: String) {
        // Quiet refresh: keep the Activity chrome/pills stable while the stream resyncs.
        if (quietUi.get() && MonitorUiBus.lastSnapshotJson != null) {
            updateOngoing(lastStatusTitle ?: title)
            return
        }
        lastStatusTitle = title
        lastStatusDetail = detail
        updateOngoing(title)
        val i = Intent(ACTION_STATUS).apply {
            setPackage(packageName)
            putExtra(EXTRA_TITLE, title)
            putExtra(EXTRA_DETAIL, detail)
        }
        sendBroadcast(i)
    }

    /** Soft reconnect without flipping the Activity into “Get started / Connecting…”. */
    private fun quietSoftReconnect() {
        val prefs = Prefs(this)
        val base = prefs.baseHttp()
        if (base == null) {
            quietUi.set(false)
            startMonitor()
            return
        }
        quietUi.set(true)
        rebroadcastCachedUi()
        fetchSystemStatus(force = true)

        val gen = generation.incrementAndGet()
        running.set(true)
        apiMismatch = false
        call?.cancel()
        call = null
        probeCall?.cancel()
        probeCall = null
        statusCall?.cancel()
        statusCall = null
        statusHandler.removeCallbacks(statusTick)

        WifiHelper.bindProcessToWifi(this, timeoutMs = 3_000L) { network ->
            if (generation.get() != gen || !running.get()) return@bindProcessToWifi
            wifiNetwork = network
            client = buildClient(network)
            probeThenStream(gen, prefs, base)
        }
    }

    private fun rebroadcastCachedUi() {
        if (MonitorUiBus.lastSnapshotJson != null) {
            // Snapshot owns Connected chrome — don't replay a stale "Connecting…" status first.
            poke(ACTION_SNAPSHOT)
        } else {
            lastStatusTitle?.let { title ->
                sendBroadcast(
                    Intent(ACTION_STATUS).apply {
                        setPackage(packageName)
                        putExtra(EXTRA_TITLE, title)
                        putExtra(EXTRA_DETAIL, lastStatusDetail.orEmpty())
                    }
                )
            }
        }
        if (MonitorUiBus.lastSystemStatusJson != null) {
            poke(ACTION_SYSTEM_STATUS)
        }
    }

    private fun clearUiCache() {
        MonitorUiBus.clear()
        lastStatusTitle = null
        lastStatusDetail = null
        lastActiveFileKey = null
        lastActivePage = null
        lastSelectionSig = null
        statusHandler.removeCallbacks(statusDebounce)
    }

    /** Light poke — payloads live on [MonitorUiBus], not in Intent extras. */
    private fun poke(action: String) {
        sendBroadcast(Intent(action).setPackage(packageName))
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
                "Monitor link API mismatch (PC sends $api, phone expects ${MonitorContract.EXPECTED_API_VERSION}). " +
                    "This is not the app store version (0.0.x). Install a phone build that matches the PC release, then re-pair."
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
        quietUi.set(false)

        val fileKey = active?.optString("fileKey").orEmpty()
        val selectionSig = selectionSignature(json)
        val contextChanged =
            (fileKey.isNotBlank() && fileKey != lastActiveFileKey) ||
                (lastActivePage != null && page != lastActivePage) ||
                (lastSelectionSig != null && selectionSig != lastSelectionSig)
        if (fileKey.isNotBlank()) lastActiveFileKey = fileKey
        lastActivePage = page
        lastSelectionSig = selectionSig
        // Match desktop: refresh Check! when the live snapshot context moves.
        // Immediate on file/page/selection; otherwise short debounce for other SSE ticks.
        scheduleSystemStatusRefresh(immediate = contextChanged)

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
        // Slim in-place then store off-Intent — full inventory snapshots crash
        // via TransactionTooLargeException when stuffed into broadcast extras.
        MonitorUiBus.publishSnapshot(json)
        poke(ACTION_SNAPSHOT)
    }

    private fun selectionSignature(json: JSONObject): String {
        val nodes = json.optJSONObject("selection")?.optJSONArray("nodes") ?: return ""
        val out = StringBuilder()
        for (i in 0 until nodes.length()) {
            val n = nodes.optJSONObject(i) ?: continue
            out.append(n.optString("id")).append(':').append(n.optString("name")).append('|')
        }
        return out.toString()
    }

    private fun scheduleSystemStatusRefresh(immediate: Boolean) {
        statusHandler.removeCallbacks(statusDebounce)
        if (immediate) {
            fetchSystemStatus(force = true)
        } else {
            statusHandler.postDelayed(statusDebounce, 280L)
        }
    }

    private fun fetchSystemStatus(force: Boolean = false) {
        val prefs = Prefs(this)
        val base = prefs.baseHttp() ?: return
        // Backup poll stays gentle; snapshot-driven refreshes always run.
        if (!force && System.currentTimeMillis() - lastSystemStatusFetch < 8_000) return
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
                    MonitorUiBus.publishSystemStatus(body)
                    poke(ACTION_SYSTEM_STATUS)
                }
            }
        })
    }

    private fun stopMonitor() {
        generation.incrementAndGet() // invalidate in-flight callbacks
        running.set(false)
        statusHandler.removeCallbacksAndMessages(null)
        call?.cancel()
        call = null
        probeCall?.cancel()
        probeCall = null
        statusCall?.cancel()
        statusCall = null
        try {
            val cm = getSystemService(CONNECTIVITY_SERVICE) as android.net.ConnectivityManager
            cm.bindProcessToNetwork(null)
        } catch (_: Exception) {
        }
        wifiNetwork = null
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
            .setSmallIcon(R.drawable.ic_stat_monitor)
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
            .setSmallIcon(R.drawable.ic_stat_monitor)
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
        /** Keep stream if running; start if not. Safe for Activity recreates (theme). */
        const val ACTION_ENSURE = "local.figma.consolemonitor.ENSURE"
        /** Tear down and reconnect (new QR / host). */
        const val ACTION_RESTART = "local.figma.consolemonitor.RESTART"
        /** Soft resync without connecting chrome (toolbar refresh). */
        const val ACTION_REFRESH_QUIET = "local.figma.consolemonitor.REFRESH_QUIET"
        const val ACTION_SNAPSHOT = "local.figma.consolemonitor.SNAPSHOT"
        const val ACTION_STATUS = "local.figma.consolemonitor.STATUS"
        const val ACTION_SYSTEM_STATUS = "local.figma.consolemonitor.SYSTEM_STATUS"
        const val EXTRA_JSON = "json"
        const val EXTRA_TITLE = "title"
        const val EXTRA_DETAIL = "detail"
        private const val CHANNEL_HEALTH = "health"
        private const val CHANNEL_ONGOING = "ongoing"
        private const val NOTIF_ONGOING = 42

        /** Start if needed; do not drop an active Wi‑Fi sync (theme recreate path). */
        fun ensure(context: Context) {
            val i = Intent(context, MonitorService::class.java).setAction(ACTION_ENSURE)
            context.startForegroundService(i)
        }

        /** Force reconnect — use after QR scan or host/token change (shows connecting chrome). */
        fun restart(context: Context) {
            val i = Intent(context, MonitorService::class.java).setAction(ACTION_RESTART)
            context.startForegroundService(i)
        }

        /** Toolbar refresh — soft resync without flashing Get started / Connecting chrome. */
        fun refreshQuiet(context: Context) {
            val i = Intent(context, MonitorService::class.java).setAction(ACTION_REFRESH_QUIET)
            context.startForegroundService(i)
        }

        /** @deprecated Prefer ensure() or restart(); maps to ensure for compatibility. */
        fun start(context: Context) = ensure(context)

        fun stop(context: Context) {
            val i = Intent(context, MonitorService::class.java).setAction(ACTION_STOP)
            context.startService(i)
        }
    }
}
