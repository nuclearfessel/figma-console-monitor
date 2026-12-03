package local.figma.consolemonitor

import android.Manifest
import android.content.BroadcastReceiver
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.content.res.ColorStateList
import android.content.res.Configuration
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.text.SpannableStringBuilder
import android.text.Spanned
import android.text.style.ForegroundColorSpan
import android.text.style.StyleSpan
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import android.widget.CheckBox
import android.widget.GridLayout
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import java.util.concurrent.Executors
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import local.figma.consolemonitor.databinding.ActivityMainBinding
import org.json.JSONArray
import org.json.JSONObject
import java.text.DateFormat
import java.util.Date

class MainActivity : AppCompatActivity() {
    private enum class DotState { RED, YELLOW, GREEN }

    private lateinit var binding: ActivityMainBinding
    private lateinit var prefs: Prefs
    private var pendingPairing: PairingTarget? = null
    private val mainHandler = Handler(Looper.getMainLooper())
    /** True after the phone is receiving live monitor snapshots from the PC. */
    private var liveConnected = false
    /** Last Bridge share flag from /monitor — drives offline Status/File heroes. */
    private var lastBridgeConnected = false

    private val bridgeOfflineTitle = "Nothing connected via Desktop Bridge."
    private val bridgeOfflineBody =
        "Open a Figma file, run Desktop Bridge, then press refresh. There is nothing to monitor until Bridge is sharing."
    /** Last connection-dot color; restored across theme recreate. */
    private var lastDotState = DotState.YELLOW
    /** Hide activity / message items at or before these wall-clock millis after Clear. */
    private var activityClearedAtMs = 0L
    private var messagesClearedAtMs = 0L
    /** Bottom-nav page to show; restored after theme recreate. */
    private var currentNavId = R.id.nav_status
    /** True when window width ≥960dp — desktop multi-pane board (tablet landscape). */
    private var wideLayoutActive = false
    /** Wide-mode settings overlay open (pageSettings on top of the dashboard). */
    private var wideSettingsOpen = false
    private val actionExecutor = Executors.newSingleThreadExecutor()
    private var lastUntracked: List<JSONObject> = emptyList()
    private var lastLiveFixable: List<JSONObject> = emptyList()
    /** Skip full view rebuilds when quiet refresh rebroadcasts identical payloads. */
    private var lastRenderedSnapshotJson: String? = null
    private var lastRenderedSystemStatusJson: String? = null

    companion object {
        private const val STATE_NAV_ID = "nav_id"
        private const val STATE_ACTIVITY_CLEARED = "activity_cleared_at"
        private const val STATE_MESSAGES_CLEARED = "messages_cleared_at"
        private const val STATE_LIVE = "live_connected"
        private const val STATE_DOT = "dot_state"
        private const val STATE_BRIDGE = "bridge_label"
        private const val STATE_PORT = "port_label"
        private const val STATE_HELPER = "helper_label"
        private const val STATE_SETUP_DETAIL = "setup_detail"
        private const val STATE_WIDE_SETTINGS = "wide_settings_open"
    }

    private val notifPermission = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { /* ignore */ }

    private val scanLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        if (result.resultCode != RESULT_OK) return@registerForActivityResult
        val data = result.data ?: return@registerForActivityResult
        val host = data.getStringExtra(ScanActivity.EXTRA_HOST).orEmpty()
        val port = data.getIntExtra(ScanActivity.EXTRA_PORT, 9323)
        val token = data.getStringExtra(ScanActivity.EXTRA_TOKEN).orEmpty()
        val pairing = PairingTarget(host, port, token)
        if (!pairing.isValid()) {
            Toast.makeText(this, "That QR code is not a Figma Console Monitor link", Toast.LENGTH_LONG).show()
            return@registerForActivityResult
        }
        beginPairing(pairing, fromScan = true)
    }

    private val wifiPanelLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) {
        val pairing = pendingPairing
        if (pairing == null) return@registerForActivityResult
        if (WifiHelper.isWifiEnabled(this)) {
            applyPairingAndWatch(pairing)
        } else {
            setConnectionChrome(
                state = DotState.RED,
                bridge = "Wi‑Fi is still off",
                port = if (prefs.isPaired()) "PC link saved" else "PC link —",
                helper = binding.versionLabel.text?.toString() ?: "Helper —",
            )
            binding.setupDetail.text =
                "Turn Wi‑Fi on, join the same network as your PC, then scan again or open Settings."
            Toast.makeText(this, "Turn Wi‑Fi on to reach your PC", Toast.LENGTH_LONG).show()
            pendingPairing = null
            refreshSetupVisibility()
        }
    }

    private val snapshotReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            when (intent?.action) {
                MonitorService.ACTION_SNAPSHOT -> {
                    val raw = MonitorUiBus.lastSnapshotJson ?: return
                    renderSnapshot(JSONObject(raw))
                }
                MonitorService.ACTION_STATUS -> {
                    val title = intent.getStringExtra(MonitorService.EXTRA_TITLE).orEmpty()
                    val detail = intent.getStringExtra(MonitorService.EXTRA_DETAIL).orEmpty()
                    if (title.isNotBlank()) {
                        val liveFigma = title.contains("Connected to Figma", ignoreCase = true)
                        val linking = title.contains("Connecting", ignoreCase = true) ||
                            title.contains("Waiting", ignoreCase = true) ||
                            title.contains("paused", ignoreCase = true) ||
                            title.contains("Connected to relay", ignoreCase = true) ||
                            title.contains("Reached your PC", ignoreCase = true)
                        val failed = title.contains("Can't reach", ignoreCase = true) ||
                            title.contains("refused", ignoreCase = true) ||
                            title.contains("doesn't match", ignoreCase = true) ||
                            title.contains("Need setup", ignoreCase = true) ||
                            title.contains("Need the PC", ignoreCase = true) ||
                            title.contains("Stopped", ignoreCase = true) ||
                            title.contains("out of date", ignoreCase = true)
                        // Only a real snapshot sets liveConnected; chrome titles must not stick it true.
                        if (failed || linking || !liveFigma) {
                            liveConnected = false
                        }
                        val state = when {
                            liveFigma -> DotState.GREEN
                            linking -> DotState.YELLOW
                            failed -> DotState.RED
                            else -> DotState.YELLOW
                        }
                        setConnectionChrome(
                            state = state,
                            bridge = title,
                            port = if (prefs.isPaired()) "PC link ready" else "PC link —",
                            helper = binding.versionLabel.text?.toString() ?: "Helper —",
                        )
                        refreshSetupVisibility()
                    }
                    if (detail.isNotBlank() && !liveConnected) {
                        binding.setupDetail.text = detail
                    }
                }
                MonitorService.ACTION_SYSTEM_STATUS -> {
                    val raw = MonitorUiBus.lastSystemStatusJson ?: return
                    renderSystemStatus(JSONObject(raw))
                }
            }
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        WindowCompat.setDecorFitsSystemWindows(window, false)
        binding = ActivityMainBinding.inflate(layoutInflater)
        setContentView(binding.root)
        prefs = Prefs(this)

        ViewCompat.setOnApplyWindowInsetsListener(binding.chrome) { view, insets ->
            val bars = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()
            )
            view.setPadding(0, bars.top, 0, 0)
            insets
        }
        ViewCompat.setOnApplyWindowInsetsListener(binding.bottomNav) { view, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars())
            view.setPadding(0, 0, 0, bars.bottom)
            insets
        }

        binding.inputHost.setText(prefs.host)
        binding.inputPort.setText(prefs.port.toString())
        binding.inputToken.setText(prefs.token)
        binding.aboutVersion.text = getString(R.string.about_version, BuildConfig.VERSION_NAME)
        binding.activeFileName.typeface = weightTypeface(600)
        showEmptyIn(binding.selectionBody, "Nothing selected in Figma")
        showEmptyIn(binding.changesBody, "No edits recorded yet")
        showEmptyIn(binding.consoleBody, "No messages yet")
        refreshThemeButtons()
        // Theme switches recreate the Activity; keep the user on Settings (or whichever tab)
        // and restore connection chrome so we never flash a fake disconnect.
        currentNavId = savedInstanceState?.getInt(STATE_NAV_ID, R.id.nav_status) ?: R.id.nav_status
        activityClearedAtMs = savedInstanceState?.getLong(STATE_ACTIVITY_CLEARED, 0L) ?: 0L
        messagesClearedAtMs = savedInstanceState?.getLong(STATE_MESSAGES_CLEARED, 0L) ?: 0L
        wideSettingsOpen = savedInstanceState?.getBoolean(STATE_WIDE_SETTINGS, false) ?: false
        binding.bottomNav.selectedItemId = currentNavId
        applyLayoutMode(force = true)
        if (savedInstanceState != null && prefs.isPaired()) {
            liveConnected = savedInstanceState.getBoolean(STATE_LIVE, false)
            val dots = DotState.values()
            val dotIdx = savedInstanceState.getInt(STATE_DOT, DotState.YELLOW.ordinal)
            val dot = dots.getOrElse(dotIdx) { DotState.YELLOW }
            lastDotState = dot
            setConnectionChrome(
                state = dot,
                bridge = savedInstanceState.getString(STATE_BRIDGE) ?: "Connected",
                port = savedInstanceState.getString(STATE_PORT) ?: "PC link ready",
                helper = savedInstanceState.getString(STATE_HELPER) ?: "Helper —",
            )
            val setupDetail = savedInstanceState.getString(STATE_SETUP_DETAIL)
            if (!setupDetail.isNullOrBlank()) binding.setupDetail.text = setupDetail
        } else if (prefs.isPaired()) {
            setConnectionChrome(DotState.YELLOW, "Connecting to your PC…", "PC link ready", "Helper —")
        } else {
            setConnectionChrome(DotState.RED, "Not connected", "PC link —", "Helper —")
        }
        if (!liveConnected || !lastBridgeConnected) {
            showBridgeOfflineBoard()
        }
        refreshSetupVisibility()

        binding.bottomNav.setOnItemSelectedListener { item ->
            showPage(item.itemId)
            true
        }

        binding.btnThemeLight.setOnClickListener { setThemePreference(ThemeHelper.SDS_LIGHT) }
        binding.btnThemeDark.setOnClickListener { setThemePreference(ThemeHelper.SDS_DARK) }
        binding.btnThemeSystem.setOnClickListener { setThemePreference(ThemeHelper.SDS_SYSTEM) }

        val openScanner = {
            scanLauncher.launch(Intent(this, ScanActivity::class.java))
        }
        binding.btnScanQr.setOnClickListener { openScanner() }
        binding.btnScanQrSettings.setOnClickListener { openScanner() }
        binding.btnClearActivity.setOnClickListener { clearActivity() }
        binding.btnClearMessages.setOnClickListener { clearMessages() }
        binding.btnSettings.setOnClickListener {
            if (wideLayoutActive) {
                if (wideSettingsOpen) closeWideSettings() else openWideSettings()
            }
        }
        onBackPressedDispatcher.addCallback(
            this,
            object : OnBackPressedCallback(true) {
                override fun handleOnBackPressed() {
                    if (wideLayoutActive && wideSettingsOpen) {
                        closeWideSettings()
                    } else {
                        isEnabled = false
                        onBackPressedDispatcher.onBackPressed()
                        isEnabled = true
                    }
                }
            },
        )
        binding.btnRefresh.setOnClickListener {
            if (prefs.isPaired()) {
                // Silent: keep chrome, pills, and status content; soft-resync in the background.
                MonitorService.refreshQuiet(this)
            } else {
                if (wideLayoutActive) {
                    openWideSettings()
                } else {
                    binding.bottomNav.selectedItemId = R.id.nav_status
                }
                refreshSetupVisibility()
                Toast.makeText(this, "Scan the QR from the desktop monitor first", Toast.LENGTH_SHORT).show()
            }
        }
        binding.btnSaveStart.setOnClickListener {
            val saved = saveFromFields() ?: return@setOnClickListener
            beginPairing(saved, fromScan = false)
            if (wideLayoutActive) {
                closeWideSettings()
            } else {
                binding.bottomNav.selectedItemId = R.id.nav_status
            }
        }
        binding.btnStop.setOnClickListener {
            MonitorService.stop(this)
            pendingPairing = null
            liveConnected = false
            lastBridgeConnected = false
            setConnectionChrome(
                state = DotState.RED,
                bridge = "Stopped watching",
                port = if (prefs.isPaired()) "PC link ready" else "PC link —",
                helper = binding.versionLabel.text?.toString() ?: "Helper —",
            )
            showBridgeOfflineBoard()
            refreshSetupVisibility()
        }

        handlePairIntent(intent)
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        outState.putInt(STATE_NAV_ID, currentNavId)
        outState.putLong(STATE_ACTIVITY_CLEARED, activityClearedAtMs)
        outState.putLong(STATE_MESSAGES_CLEARED, messagesClearedAtMs)
        outState.putBoolean(STATE_LIVE, liveConnected)
        outState.putInt(STATE_DOT, lastDotState.ordinal)
        outState.putString(STATE_BRIDGE, binding.bridgeLabel.text?.toString())
        outState.putString(STATE_PORT, binding.portLabel.text?.toString())
        outState.putString(STATE_HELPER, binding.versionLabel.text?.toString())
        outState.putString(STATE_SETUP_DETAIL, binding.setupDetail.text?.toString())
        outState.putBoolean(STATE_WIDE_SETTINGS, wideSettingsOpen)
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        applyLayoutMode(force = false)
    }

    private fun applyLayoutMode(force: Boolean) {
        val wantWide = MonitorLayout.prefersWideDashboard(resources.configuration)
        if (!force && wantWide == wideLayoutActive) return
        if (wantWide) enterWideLayout() else enterPhoneLayout()
        if (wideLayoutActive && (wideSettingsOpen || currentNavId == R.id.nav_settings)) {
            openWideSettings()
        } else if (wideLayoutActive) {
            closeWideSettings()
        }
    }

    private fun enterWideLayout() {
        if (!wideLayoutActive) {
            moveChild(binding.setupPanel, binding.wideLeftColumn)
            moveChild(binding.sectionSystem, binding.wideLeftColumn)
            moveChild(binding.sectionFile, binding.wideFileHost)
            moveChild(binding.sectionSelection, binding.wideSelectionHost)
            moveChild(binding.phoneActivityHeader, binding.wideEditsHost)
            moveChild(binding.phoneActivityDivider, binding.wideEditsHost)
            moveChild(binding.sectionEdits, binding.wideEditsHost)
            moveChild(binding.phoneMessagesHeader, binding.wideMessagesHost)
            moveChild(binding.phoneMessagesDivider, binding.wideMessagesHost)
            moveChild(binding.sectionMessages, binding.wideMessagesHost)
            binding.phoneSpacerFile.visibility = View.GONE
            binding.phoneSpacerSelection.visibility = View.GONE
        }
        wideLayoutActive = true
        binding.pageStatus.visibility = View.GONE
        binding.pageActivity.visibility = View.GONE
        binding.pageMessages.visibility = View.GONE
        binding.wideDashboard.visibility = View.VISIBLE
        binding.bottomNav.visibility = View.GONE
        binding.bottomNavDivider.visibility = View.GONE
        binding.btnSettings.visibility = View.VISIBLE
        if (!wideSettingsOpen) {
            binding.pageSettings.visibility = View.GONE
        }
    }

    private fun enterPhoneLayout() {
        if (wideLayoutActive) {
            moveChild(binding.setupPanel, binding.phoneStatusColumn)
            moveChild(binding.sectionSystem, binding.phoneStatusColumn)
            moveChild(binding.phoneSpacerFile, binding.phoneStatusColumn)
            moveChild(binding.sectionFile, binding.phoneStatusColumn)
            moveChild(binding.phoneSpacerSelection, binding.phoneStatusColumn)
            moveChild(binding.sectionSelection, binding.phoneStatusColumn)
            moveChild(binding.phoneActivityHeader, binding.phoneActivityColumn)
            moveChild(binding.phoneActivityDivider, binding.phoneActivityColumn)
            moveChild(binding.sectionEdits, binding.phoneActivityColumn)
            moveChild(binding.phoneMessagesHeader, binding.phoneMessagesColumn)
            moveChild(binding.phoneMessagesDivider, binding.phoneMessagesColumn)
            moveChild(binding.sectionMessages, binding.phoneMessagesColumn)
            binding.phoneSpacerFile.visibility = View.VISIBLE
            binding.phoneSpacerSelection.visibility = View.VISIBLE
        }
        wideLayoutActive = false
        wideSettingsOpen = false
        binding.wideDashboard.visibility = View.GONE
        binding.bottomNav.visibility = View.VISIBLE
        binding.bottomNavDivider.visibility = View.VISIBLE
        binding.btnSettings.visibility = View.GONE
        // Keep Settings tab if that was the restored page; otherwise Status for dashboard context.
        if (currentNavId != R.id.nav_settings) {
            currentNavId = R.id.nav_status
            binding.bottomNav.selectedItemId = R.id.nav_status
        }
        showPage(currentNavId)
    }

    private fun openWideSettings() {
        if (!wideLayoutActive) return
        wideSettingsOpen = true
        currentNavId = R.id.nav_settings
        binding.wideDashboard.visibility = View.GONE
        binding.pageSettings.visibility = View.VISIBLE
        binding.themeToggle.post { syncThemeThumb(animate = false) }
    }

    private fun closeWideSettings() {
        wideSettingsOpen = false
        if (!wideLayoutActive) return
        binding.pageSettings.visibility = View.GONE
        binding.wideDashboard.visibility = View.VISIBLE
        currentNavId = R.id.nav_status
    }

    private fun moveChild(child: View, newParent: ViewGroup) {
        val oldParent = child.parent as? ViewGroup
        if (oldParent === newParent) return
        oldParent?.removeView(child)
        newParent.addView(
            child,
            ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
            ),
        )
    }

    private fun showPage(itemId: Int) {
        currentNavId = itemId
        if (wideLayoutActive) {
            if (itemId == R.id.nav_settings) openWideSettings() else closeWideSettings()
            return
        }
        binding.pageStatus.visibility = if (itemId == R.id.nav_status) View.VISIBLE else View.GONE
        binding.pageActivity.visibility = if (itemId == R.id.nav_activity) View.VISIBLE else View.GONE
        binding.pageMessages.visibility = if (itemId == R.id.nav_messages) View.VISIBLE else View.GONE
        binding.pageSettings.visibility = if (itemId == R.id.nav_settings) View.VISIBLE else View.GONE
        if (itemId == R.id.nav_settings) {
            binding.themeToggle.post { syncThemeThumb(animate = false) }
        }
    }

    private fun refreshSetupVisibility() {
        // Show Scan QR whenever the phone is not live with the desktop monitor
        // (unpaired, stopped, or can't reach PC) — not only when prefs are empty.
        val needsPairing = !liveConnected
        binding.setupPanel.visibility = if (needsPairing) View.VISIBLE else View.GONE
        binding.btnScanQrSettings.visibility = if (needsPairing) View.VISIBLE else View.GONE
        if (needsPairing && binding.setupDetail.text.isNullOrBlank()) {
            binding.setupDetail.text =
                "On your PC, open the desktop monitor and turn on phone sharing. Then scan the QR code."
        }
    }

    private fun clearActivity() {
        activityClearedAtMs = System.currentTimeMillis()
        showEmptyIn(binding.changesBody, "No edits recorded yet")
        refreshClearVisibility(binding.btnClearActivity, hasContent = false)
        Toast.makeText(this, "Activity cleared", Toast.LENGTH_SHORT).show()
    }

    private fun clearMessages() {
        messagesClearedAtMs = System.currentTimeMillis()
        showEmptyIn(binding.consoleBody, "No messages yet")
        refreshClearVisibility(binding.btnClearMessages, hasContent = false)
        Toast.makeText(this, "Messages cleared", Toast.LENGTH_SHORT).show()
    }

    private fun refreshClearVisibility(button: View, hasContent: Boolean) {
        // INVISIBLE (not GONE) so the Activity/Messages header row keeps a stable height.
        button.visibility = if (hasContent) View.VISIBLE else View.INVISIBLE
        button.isClickable = hasContent
        button.isEnabled = hasContent
    }

    private fun setDotColor(view: View, state: DotState) {
        val color = when (state) {
            DotState.GREEN -> R.color.sds_green_500
            DotState.YELLOW -> R.color.sds_yellow_500
            DotState.RED -> R.color.sds_red_500
        }
        view.backgroundTintList = ColorStateList.valueOf(ContextCompat.getColor(this, color))
    }

    private fun setConnectionChrome(
        state: DotState,
        bridge: String,
        port: String,
        helper: String,
    ) {
        lastDotState = state
        setDotColor(binding.titleDot, state)
        setDotColor(binding.bridgeDot, state)
        binding.bridgeLabel.text = bridge
        binding.portLabel.text = port
        binding.versionLabel.text = helper
    }

    override fun onBackPressed() {
        if (binding.bottomNav.selectedItemId != R.id.nav_status) {
            binding.bottomNav.selectedItemId = R.id.nav_status
        } else {
            @Suppress("DEPRECATION")
            super.onBackPressed()
        }
    }

    private var themeThumbReady = false
    private var pendingThemeApply: String? = null
    private val themeThumbDurationMs = 220L
    private val applyThemeAfterThumb = Runnable {
        val next = pendingThemeApply ?: return@Runnable
        pendingThemeApply = null
        // Night-mode apply may recreate the Activity — run after the thumb slide
        // so interaction matches desktop/iOS (slide, then theme).
        ThemeHelper.apply(next)
    }

    private fun setThemePreference(theme: String) {
        val next = ThemeHelper.normalize(theme)
        if (prefs.theme == next) {
            refreshThemeButtons(animate = true)
            return
        }
        prefs.theme = next
        // Desktop/iOS: update selection + slide thumb immediately, then resolve colors.
        // Applying AppCompat night mode first recreates the Activity and skips the slide.
        binding.themeToggle.removeCallbacks(applyThemeAfterThumb)
        pendingThemeApply = next
        refreshThemeButtons(animate = true)
        binding.themeToggle.postDelayed(applyThemeAfterThumb, themeThumbDurationMs + 10L)
    }

    private fun refreshThemeButtons(animate: Boolean = false) {
        val pref = ThemeHelper.normalize(prefs.theme)
        val light = pref == ThemeHelper.SDS_LIGHT
        val dark = pref == ThemeHelper.SDS_DARK
        val system = pref == ThemeHelper.SDS_SYSTEM
        binding.btnThemeLight.isSelected = light
        binding.btnThemeDark.isSelected = dark
        binding.btnThemeSystem.isSelected = system
        binding.btnThemeLight.contentDescription = if (light) "Light, selected" else "Light"
        binding.btnThemeDark.contentDescription = if (dark) "Dark, selected" else "Dark"
        binding.btnThemeSystem.contentDescription = if (system) "System, selected" else "System"
        binding.themeToggle.post { syncThemeThumb(animate = animate && themeThumbReady) }
    }

    private fun syncThemeThumb(animate: Boolean) {
        val active = when (ThemeHelper.normalize(prefs.theme)) {
            ThemeHelper.SDS_DARK -> binding.btnThemeDark
            ThemeHelper.SDS_LIGHT -> binding.btnThemeLight
            else -> binding.btnThemeSystem
        }
        if (active.width <= 0) return
        val thumb = binding.themeThumb
        val targetX = active.left.toFloat()
        val targetW = active.width
        val lp = thumb.layoutParams
        val widthChanged = lp.width != targetW
        if (widthChanged) {
            lp.width = targetW
            thumb.layoutParams = lp
        }
        if (!animate || !themeThumbReady) {
            thumb.animate().cancel()
            thumb.translationX = targetX
            themeThumbReady = true
            return
        }
        val interpolator = android.view.animation.PathInterpolator(0.2f, 0.8f, 0.2f, 1f)
        thumb.animate()
            .translationX(targetX)
            .setDuration(themeThumbDurationMs)
            .setInterpolator(interpolator)
            .start()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handlePairIntent(intent)
    }

    override fun onStart() {
        super.onStart()
        val filter = IntentFilter().apply {
            addAction(MonitorService.ACTION_SNAPSHOT)
            addAction(MonitorService.ACTION_STATUS)
            addAction(MonitorService.ACTION_SYSTEM_STATUS)
        }
        ContextCompat.registerReceiver(
            this, snapshotReceiver, filter, ContextCompat.RECEIVER_NOT_EXPORTED
        )
        // After the receiver is live: keep an existing SSE stream (theme recreate) or start one.
        // Never restart from here — that caused the connection flash on theme switches.
        if (prefs.isPaired()) {
            MonitorService.ensure(this)
        }
    }

    override fun onStop() {
        // Flush a pending theme apply if we leave mid-thumb-slide (e.g. process pause).
        binding.themeToggle.removeCallbacks(applyThemeAfterThumb)
        pendingThemeApply?.let {
            ThemeHelper.apply(it)
            pendingThemeApply = null
        }
        unregisterReceiver(snapshotReceiver)
        super.onStop()
    }

    private fun maybeRequestNotifPermission() {
        if (Build.VERSION.SDK_INT >= 33) {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED
            ) {
                notifPermission.launch(Manifest.permission.POST_NOTIFICATIONS)
            }
        }
    }

    private fun beginPairing(pairing: PairingTarget, fromScan: Boolean) {
        pendingPairing = pairing
        fillFields(pairing)

        if (WifiHelper.isWifiEnabled(this)) {
            applyPairingAndWatch(pairing)
            return
        }

        setConnectionChrome(DotState.YELLOW, "Turning Wi‑Fi on…", "PC link —", "Helper —")
        binding.setupDetail.text = if (fromScan) {
            "QR scanned. Wi‑Fi is off — enabling it so the phone can reach your PC."
        } else {
            "Wi‑Fi is off — enabling it so the phone can reach your PC."
        }
        refreshSetupVisibility()

        val enabled = WifiHelper.tryEnableWifi(this)
        if (enabled) {
            waitForWifiThenWatch(pairing)
            return
        }

        // Android 10+: apps cannot silently enable Wi‑Fi — open the system panel.
        Toast.makeText(this, "Turn Wi‑Fi on, then return to this app", Toast.LENGTH_LONG).show()
        wifiPanelLauncher.launch(WifiHelper.wifiSettingsIntent())
    }

    private fun waitForWifiThenWatch(pairing: PairingTarget, attempt: Int = 0) {
        if (WifiHelper.isWifiEnabled(this) || attempt >= 10) {
            if (WifiHelper.isWifiEnabled(this)) {
                applyPairingAndWatch(pairing)
            } else {
                Toast.makeText(this, "Turn Wi‑Fi on, then return to this app", Toast.LENGTH_LONG).show()
                wifiPanelLauncher.launch(WifiHelper.wifiSettingsIntent())
            }
            return
        }
        mainHandler.postDelayed({ waitForWifiThenWatch(pairing, attempt + 1) }, 400)
    }

    private fun applyPairingAndWatch(pairing: PairingTarget) {
        pendingPairing = null
        // Commit before the service reads prefs — apply() can race and look "unpaired".
        prefs.savePairing(pairing.host, pairing.port, pairing.token)
        fillFields(pairing)
        maybeRequestNotifPermission()
        refreshSetupVisibility()
        setConnectionChrome(
            DotState.YELLOW,
            "Connecting to your PC…",
            "PC link ready",
            "Helper —",
        )
        Toast.makeText(this, "Linked to ${pairing.host}. Watching now.", Toast.LENGTH_SHORT).show()
        // Bind to Wi‑Fi before the service starts so the first connect isn't tried on cellular.
        WifiHelper.bindProcessToWifi(this, timeoutMs = 4_000L) {
            setConnectionChrome(
                DotState.YELLOW,
                "Connecting to your PC…",
                "PC link ready",
                "Helper —",
            )
            MonitorService.restart(this)
        }
    }

    private fun fillFields(pairing: PairingTarget) {
        binding.inputHost.setText(pairing.host)
        binding.inputPort.setText(pairing.port.toString())
        binding.inputToken.setText(pairing.token)
    }

    private fun saveFromFields(): PairingTarget? {
        var host = binding.inputHost.text?.toString()?.trim().orEmpty()
        host = host.removePrefix("http://").removePrefix("https://")
        host = host.substringBefore("/").substringBefore(":")
        val port = binding.inputPort.text?.toString()?.toIntOrNull() ?: 9323
        var token = binding.inputToken.text?.toString()?.trim().orEmpty()
        token = token.removePrefix("Access code:").removePrefix("Access code").trim()

        binding.inputHost.setText(host)
        binding.inputToken.setText(token)

        val pairing = PairingTarget(host, port, token)
        if (!pairing.isValid()) {
            setConnectionChrome(DotState.RED, "Need the PC details", "PC link —", "Helper —")
            binding.setupDetail.text =
                "Scan the QR on the desktop monitor, or enter the Wi‑Fi address and access code. Copy carefully — 0 and O look alike."
            refreshSetupVisibility()
            Toast.makeText(this, "Scan the QR or enter address and access code", Toast.LENGTH_SHORT).show()
            return null
        }
        return pairing
    }

    private fun handlePairIntent(intent: Intent?) {
        val data: Uri = intent?.data ?: return
        val pairing = Pairing.parse(data.toString()) ?: return
        beginPairing(pairing, fromScan = true)
    }

    private fun renderSnapshot(json: JSONObject) {
        val raw = json.toString()
        if (raw == lastRenderedSnapshotJson && liveConnected) return
        lastRenderedSnapshotJson = raw
        val api = json.optInt("monitorApiVersion", -1)
        val helper = json.optString("version", "").ifBlank { "—" }
        // Accept expected API and one prior — not app marketing version.
        if (!MonitorContract.isCompatible(api, BuildConfig.MONITOR_API_VERSION)) {
            liveConnected = false
            lastBridgeConnected = false
            setConnectionChrome(
                DotState.RED,
                "Phone app is out of date",
                "PC link ready",
                "Helper $helper · API $api (phone expects ${MonitorContract.EXPECTED_API_VERSION})",
            )
            showBridgeOfflineBoard()
            refreshSetupVisibility()
            return
        }
        liveConnected = true
        refreshSetupVisibility()
        val bridge = json.optBoolean("bridgeConnected", false)
        val bridgeWasLive = lastBridgeConnected
        lastBridgeConnected = bridge
        if (bridge) {
            setConnectionChrome(DotState.GREEN, "Connected to Figma", "PC link ready", "Helper $helper")
        } else {
            setConnectionChrome(DotState.YELLOW, "Waiting on Figma", "PC link ready", "Helper $helper")
        }

        if (!bridge) {
            showBridgeOfflineBoard()
        } else {
            if (!bridgeWasLive) {
                // Force System Status to redraw after leaving the offline hero.
                lastRenderedSystemStatusJson = null
                MonitorUiBus.lastSystemStatusJson?.let { raw ->
                    try {
                        renderSystemStatus(JSONObject(raw))
                    } catch (_: Exception) {
                        // next fetch will fill in
                    }
                }
            }
            binding.activeFileName.textSize = 16f
            binding.systemImpactTitle.textSize = 13f
            renderActiveFile(json)
        }
        renderSelection(json)
        val hasChanges = renderChanges(json)
        val hasConsole = renderConsole(json)
        refreshClearVisibility(binding.btnClearActivity, hasContent = hasChanges)
        refreshClearVisibility(binding.btnClearMessages, hasContent = hasConsole)
    }

    private fun showBridgeOfflineBoard() {
        binding.activeFileName.text = bridgeOfflineTitle
        binding.activeFileName.textSize = 18f
        binding.activeFileName.typeface = weightTypeface(600)
        binding.activeFileMeta.visibility = View.VISIBLE
        binding.activeFileMeta.text = bridgeOfflineBody
        showSystemStatusOffline()
    }

    private fun showSystemStatusOffline() {
        lastRenderedSystemStatusJson = "bridge-offline"
        binding.systemImpactCard.setBackgroundResource(R.drawable.bg_impact_default)
        binding.systemImpactTitle.typeface = weightTypeface(600)
        binding.systemImpactTitle.textSize = 18f
        binding.systemImpactTitle.text = bridgeOfflineTitle
        binding.systemImpactWhere.visibility = View.GONE
        binding.systemImpactBody.visibility = View.VISIBLE
        binding.systemImpactBody.text = bridgeOfflineBody
        binding.systemImpactNextLabel.visibility = View.GONE
        binding.systemImpactNext.visibility = View.GONE
        setSystemDetailsVisible(false)
    }

    private fun setSystemDetailsVisible(visible: Boolean) {
        val v = if (visible) View.VISIBLE else View.GONE
        binding.systemHealthMeta.visibility = View.GONE
        binding.systemHealth.visibility = v
        binding.systemHealthExtra.visibility = v
        binding.systemInspectionMeta.visibility = View.GONE
        binding.systemDriftsMeta.visibility = v
        binding.systemDrifts.visibility = v
        binding.systemCatalogLabel.visibility = v
        binding.systemSummary.visibility = v
        binding.systemLanes.visibility = v
        binding.systemAreas.visibility = v
        binding.systemCatalogDrifts.visibility = v
        if (!visible) {
            binding.systemHealth.removeAllViews()
            binding.systemHealthExtra.removeAllViews()
            binding.systemLanes.removeAllViews()
            binding.systemAreas.removeAllViews()
            binding.systemDrifts.removeAllViews()
            binding.systemCatalogDrifts.removeAllViews()
            binding.systemDriftsMeta.text = ""
            binding.systemSummary.text = ""
        }
    }

    private fun weightTypeface(weight: Int): Typeface {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            Typeface.create(Typeface.SANS_SERIF, weight, false)
        } else if (weight >= 600) {
            Typeface.create("sans-serif-medium", Typeface.BOLD)
        } else if (weight >= 500) {
            Typeface.create("sans-serif-medium", Typeface.NORMAL)
        } else {
            Typeface.SANS_SERIF
        }
    }

    private fun monoTypeface(): Typeface =
        Typeface.create("monospace", Typeface.NORMAL)

    private fun showEmptyIn(container: LinearLayout, message: String) {
        container.removeAllViews()
        container.addView(TextView(this).apply {
            text = message
            setTextColor(ContextCompat.getColor(this@MainActivity, R.color.sds_muted))
            textSize = 13f
            setTypeface(typeface, Typeface.ITALIC)
        })
    }

    private fun renderActiveFile(json: JSONObject) {
        val active = json.optJSONObject("activeFile")
        if (active == null) {
            binding.activeFileName.text = "No Figma file is sharing yet"
            binding.activeFileName.typeface = weightTypeface(600)
            binding.activeFileMeta.visibility = View.GONE
            return
        }
        binding.activeFileName.text = active.optString("fileName", "—")
        binding.activeFileName.typeface = weightTypeface(600)
        val page = active.optString("currentPage", "—")
        val extras = buildString {
            val connected = json.optJSONArray("connectedFiles")
            if (connected != null) {
                val names = mutableListOf<String>()
                for (i in 0 until connected.length()) {
                    val item = connected.optJSONObject(i) ?: continue
                    if (item.optBoolean("isActive", false)) continue
                    val name = item.optString("fileName")
                    if (name.isNotBlank()) names.add(name)
                }
                if (names.isNotEmpty()) append("\nAlso open with Bridge: ${names.joinToString(", ")}")
            }
        }
        binding.activeFileMeta.text = "Page: $page$extras"
        binding.activeFileMeta.visibility = View.VISIBLE
    }

    private fun renderSelection(json: JSONObject) {
        binding.selectionBody.removeAllViews()
        val sel = json.optJSONObject("selection")
        val nodes = sel?.optJSONArray("nodes")
        if (nodes == null || nodes.length() == 0) {
            showEmptyIn(binding.selectionBody, "Nothing selected in Figma")
            return
        }
        for (i in 0 until nodes.length()) {
            val n = nodes.optJSONObject(i) ?: continue
            val name = n.optString("name", "—")
            val type = n.optString("type", "")
            val id = n.optString("id", "")
            val w = if (n.has("width") && !n.isNull("width")) Math.round(n.optDouble("width")).toString() else null
            val h = if (n.has("height") && !n.isNull("height")) Math.round(n.optDouble("height")).toString() else null
            val dims = if (w != null && h != null) " · ${w}×${h}" else ""

            val row = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                background = ContextCompat.getDrawable(this@MainActivity, R.drawable.bg_node)
                setPadding(10.dp, 8.dp, 10.dp, 8.dp)
                setOnClickListener {
                    if (id.isBlank()) return@setOnClickListener
                    val cm = getSystemService(CLIPBOARD_SERVICE) as ClipboardManager
                    cm.setPrimaryClip(ClipData.newPlainText("Figma node id", id))
                    Toast.makeText(this@MainActivity, "Copied node id", Toast.LENGTH_SHORT).show()
                }
            }
            val left = LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
            }
            left.addView(TextView(this).apply {
                text = name
                setTextColor(ContextCompat.getColor(this@MainActivity, R.color.sds_text))
                textSize = 13f
            })
            left.addView(TextView(this).apply {
                text = "$type$dims"
                setTextColor(ContextCompat.getColor(this@MainActivity, R.color.sds_muted))
                textSize = 12f
            })
            row.addView(left)
            row.addView(TextView(this).apply {
                text = id
                setTextColor(ContextCompat.getColor(this@MainActivity, R.color.sds_blue_500))
                textSize = 11f
                typeface = monoTypeface()
                gravity = Gravity.END
            })
            val lp = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            ).apply { bottomMargin = 6.dp }
            binding.selectionBody.addView(row, lp)
        }
    }

    private fun renderChanges(json: JSONObject): Boolean {
        binding.changesBody.removeAllViews()
        val items = json.optJSONArray("documentChanges")
        if (items == null || items.length() == 0) {
            showEmptyIn(binding.changesBody, "No edits recorded yet")
            return false
        }
        var added = 0
        val start = (items.length() - 40).coerceAtLeast(0)
        for (i in items.length() - 1 downTo start) {
            val c = items.optJSONObject(i) ?: continue
            val ts = toMillis(c.optLong("timestamp", 0L))
            if (activityClearedAtMs > 0L && (ts <= 0L || ts <= activityClearedAtMs)) continue
            val parts = mutableListOf<String>()
            if (c.optBoolean("hasNodeChanges")) parts += "layers"
            if (c.optBoolean("hasStyleChanges")) parts += "look & style"
            val what = if (parts.isEmpty()) "the design" else parts.joinToString(" and ")
            val count = c.optInt("changeCount", 0)
            val ids = c.optJSONArray("changedNodeIds")
            val where = buildString {
                if (ids != null && ids.length() > 0) {
                    val shown = (0 until minOf(4, ids.length())).map { ids.optString(it) }
                    append(" Where: ${shown.joinToString(", ")}")
                }
            }
            val time = formatTs(c.optLong("timestamp", 0L))
            addLogCard(
                container = binding.changesBody,
                accent = ContextCompat.getColor(this, R.color.sds_gray_400),
                fill = ContextCompat.getColor(this, R.color.sds_gray_100),
                time = time,
                body = "Changed $what in Figma ($count).$where",
            )
            added++
        }
        if (added == 0) {
            showEmptyIn(binding.changesBody, "No edits recorded yet")
            return false
        }
        return true
    }

    private fun renderConsole(json: JSONObject): Boolean {
        binding.consoleBody.removeAllViews()
        val items = json.optJSONArray("consoleLogs")
        if (items == null || items.length() == 0) {
            showEmptyIn(binding.consoleBody, "No messages yet")
            return false
        }
        var added = 0
        val start = (items.length() - 50).coerceAtLeast(0)
        for (i in items.length() - 1 downTo start) {
            val l = items.optJSONObject(i) ?: continue
            val ts = toMillis(l.optLong("timestamp", 0L))
            if (messagesClearedAtMs > 0L && (ts <= 0L || ts <= messagesClearedAtMs)) continue
            val level = l.optString("level", "log").lowercase()
            val msg = l.optString("message", "")
            val time = formatTs(l.optLong("timestamp", 0L))
            val (accent, fill) = when (level) {
                "error" -> ContextCompat.getColor(this, R.color.sds_red_500) to
                    ContextCompat.getColor(this, R.color.sds_red_100)
                "warn", "warning" -> ContextCompat.getColor(this, R.color.sds_yellow_500) to
                    ContextCompat.getColor(this, R.color.sds_yellow_100)
                "info", "log" -> ContextCompat.getColor(this, R.color.sds_blue_500) to
                    ContextCompat.getColor(this, R.color.sds_blue_100)
                else -> ContextCompat.getColor(this, R.color.sds_gray_400) to
                    ContextCompat.getColor(this, R.color.sds_gray_100)
            }
            addLogCard(
                container = binding.consoleBody,
                accent = accent,
                fill = fill,
                time = time,
                body = "[$level] $msg",
            )
            added++
        }
        if (added == 0) {
            showEmptyIn(binding.consoleBody, "No messages yet")
            return false
        }
        return true
    }

    private fun addLogCard(
        container: LinearLayout,
        accent: Int,
        fill: Int,
        time: String,
        body: String,
    ) {
        val card = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            background = GradientDrawable().apply {
                shape = GradientDrawable.RECTANGLE
                cornerRadius = 4.dp.toFloat()
                setColor(fill)
            }
        }
        card.addView(View(this).apply {
            layoutParams = LinearLayout.LayoutParams(3.dp, ViewGroup.LayoutParams.MATCH_PARENT)
            setBackgroundColor(accent)
        })
        val text = SpannableStringBuilder()
        if (time.isNotBlank()) {
            val start = text.length
            text.append(time)
            text.setSpan(
                ForegroundColorSpan(ContextCompat.getColor(this, R.color.sds_muted)),
                start,
                text.length,
                Spanned.SPAN_EXCLUSIVE_EXCLUSIVE
            )
            text.append(' ')
        }
        text.append(body)
        card.addView(TextView(this).apply {
            this.text = text
            setTextColor(ContextCompat.getColor(this@MainActivity, R.color.sds_gray_700))
            textSize = 11f
            typeface = monoTypeface()
            setPadding(10.dp, 8.dp, 10.dp, 8.dp)
            setLineSpacing(0f, 1.35f)
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        })
        val lp = LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        ).apply { bottomMargin = 6.dp }
        container.addView(card, lp)
    }

    private fun renderSystemStatus(json: JSONObject) {
        if (!liveConnected || !lastBridgeConnected) {
            showSystemStatusOffline()
            return
        }
        val raw = json.toString()
        if (raw == lastRenderedSystemStatusJson) return
        lastRenderedSystemStatusJson = raw
        binding.systemImpactTitle.textSize = 13f
        setSystemDetailsVisible(true)
        if (!json.optBoolean("ok", false)) {
            binding.systemImpactCard.setBackgroundResource(R.drawable.bg_impact_default)
            binding.systemImpactTitle.typeface = weightTypeface(600)
            binding.systemImpactTitle.text = "System Status not loaded on PC"
            binding.systemImpactWhere.visibility = View.GONE
            binding.systemImpactBody.text =
                "This monitor needs a synced status pack before it can mirror Check!."
            binding.systemImpactNextLabel.visibility = View.VISIBLE
            binding.systemImpactNext.visibility = View.VISIBLE
            binding.systemImpactNext.text =
                "On the PC run npm run sync-system-status (or update-mcp) after Check!, then refresh."
            binding.systemSummary.text = "—"
            binding.systemLanes.removeAllViews()
            binding.systemHealth.removeAllViews()
            binding.systemHealthExtra.removeAllViews()
            binding.systemHealthMeta.visibility = View.GONE
            binding.systemInspectionMeta.visibility = View.GONE
            binding.systemAreas.removeAllViews()
            binding.systemDriftsMeta.text = ""
            binding.systemDrifts.removeAllViews()
            binding.systemCatalogDrifts.removeAllViews()
            binding.systemCatalogLabel.visibility = View.GONE
            return
        }
        val impl = json.optJSONObject("implication")
        val level = impl?.optString("level").orEmpty().lowercase()
        binding.systemImpactCard.setBackgroundResource(
            when (level) {
                "drift" -> R.drawable.bg_impact_drift
                "watch", "unchecked" -> R.drawable.bg_impact_watch
                else -> R.drawable.bg_impact_default
            }
        )
        binding.systemImpactTitle.typeface = weightTypeface(600)
        binding.systemImpactTitle.text = impl?.optString("title") ?: "System Status"
        val where = impl?.optString("where").orEmpty()
        if (where.isNotBlank()) {
            binding.systemImpactWhere.visibility = View.VISIBLE
            binding.systemImpactWhere.text = where
        } else {
            binding.systemImpactWhere.visibility = View.GONE
        }
        val meaning = impl?.optString("meaning").orEmpty()
        val impactSummary = impl?.optString("summary").orEmpty()
        binding.systemImpactBody.text = when {
            meaning.isNotBlank() -> meaning
            where.isBlank() && impl?.optString("next").orEmpty().isBlank() -> impactSummary
            else -> ""
        }
        binding.systemImpactBody.visibility =
            if (binding.systemImpactBody.text.isNullOrBlank()) View.GONE else View.VISIBLE
        val next = impl?.optString("next").orEmpty()
        if (next.isNotBlank()) {
            binding.systemImpactNextLabel.visibility = View.VISIBLE
            binding.systemImpactNext.visibility = View.VISIBLE
            binding.systemImpactNext.text = next
        } else {
            binding.systemImpactNextLabel.visibility = View.GONE
            binding.systemImpactNext.visibility = View.GONE
        }
        val summary = json.optJSONObject("summary")
        val agree = summary?.optInt("agreeCount") ?: 0
        val total = summary?.optInt("total") ?: 0
        val drift = summary?.optInt("driftCount") ?: 0
        val notChecked = summary?.optInt("notCheckedCount") ?: 0
        val checkedAt = json.optString("checkedAt", "")
        val checkedLabel = if (checkedAt.isNotBlank()) {
            try {
                DateFormat.getDateTimeInstance(DateFormat.SHORT, DateFormat.MEDIUM)
                    .format(Date(java.time.Instant.parse(checkedAt).toEpochMilli()))
            } catch (_: Exception) {
                checkedAt
            }
        } else {
            "—"
        }
        val liveDrifts = json.optJSONArray("liveDrifts")
        val liveCount = liveDrifts?.length() ?: 0
        val head = "$agree of $total"
        val rest = buildString {
            append(" surfaces agree")
            if (drift > 0) append(" · $drift with drift")
            if (notChecked > 0) append(" · some checks not checked")
            append(" · last Check $checkedLabel")
            if (liveCount > 0) append(" · live $liveCount")
        }
        binding.systemCatalogLabel.visibility = View.VISIBLE
        binding.systemSummary.text = SpannableStringBuilder().apply {
            append(head)
            setSpan(StyleSpan(Typeface.BOLD), 0, head.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
            append(rest)
        }
        // Stacked phone order mirrors desktop info: Health → inspection → Attention → Catalog.
        renderSystemHealth(json.optJSONObject("health") ?: json.optJSONObject("healthSlim"))
        renderInspectionMeta(
            json.optJSONObject("inspection"),
            json.optJSONObject("gapPolicy"),
            json.optJSONArray("inspectionHints"),
        )
        renderSystemLanes(json.optJSONObject("lanes"))
        renderSystemAreas(json)
        binding.systemDrifts.removeAllViews()
        binding.systemCatalogDrifts.removeAllViews()
        val drifts = summary?.optJSONArray("drifts") ?: json.optJSONArray("drifts")
        val phoneActions = json.optJSONObject("phoneActions")
        val canClear = phoneActions?.optBoolean("clearUntracked", true) != false
        val canFix = phoneActions?.optBoolean("fixLiveDrifts", true) != false
        val allLive = mutableListOf<JSONObject>()
        if (liveDrifts != null) {
            for (i in 0 until liveDrifts.length()) {
                liveDrifts.optJSONObject(i)?.let { allLive.add(it) }
            }
        }
        val untracked = allLive.filter { it.optString("ruleId") == "untracked-component" }
        val candidates = allLive.filter { it.optString("ruleId") != "untracked-component" }
        val fixable = candidates.filter {
            if (it.has("fixable")) it.optBoolean("fixable", true) else true
        }
        val manual = candidates.filter {
            if (it.has("fixable")) !it.optBoolean("fixable", true) else false
        }
        lastUntracked = untracked
        lastLiveFixable = fixable

        if (fixable.isNotEmpty() || manual.isNotEmpty() || untracked.isNotEmpty()) {
            binding.systemDriftsMeta.text = "Attention"
            binding.systemDrifts.addView(
                TextView(this).apply {
                    text = "Live drift (libraries · design · code · Storybook · docs)"
                    setTextColor(ContextCompat.getColor(this@MainActivity, R.color.sds_muted))
                    textSize = 12f
                    setPadding(0, 0, 0, 4.dp)
                }
            )
            if (fixable.isNotEmpty()) {
                binding.systemDrifts.addView(
                    buildActionSection(
                        title = "Fixable · ${fixable.size}",
                        hint = "Fix repairs contracts/stubs on the PC.",
                        items = fixable,
                        selectAllId = "live",
                        actionLabel = "Fix selected",
                        enabled = canFix,
                        onAction = { selected -> runFixSelected(selected) },
                    )
                )
            }
            if (manual.isNotEmpty()) {
                binding.systemDrifts.addView(
                    TextView(this).apply {
                        text = "Needs Figma or sync · ${manual.size}"
                        typeface = weightTypeface(600)
                        setTextColor(ContextCompat.getColor(this@MainActivity, R.color.sds_text))
                        textSize = 12f
                        setPadding(0, 10.dp, 0, 2.dp)
                    }
                )
                binding.systemDrifts.addView(
                    TextView(this).apply {
                        text = "Library publish/subscribe or token export — Fix cannot repair these."
                        setTextColor(ContextCompat.getColor(this@MainActivity, R.color.sds_muted))
                        textSize = 11f
                        setPadding(0, 0, 0, 6.dp)
                    }
                )
                for (d in manual) {
                    val hint = d.optString("repairHint").ifBlank {
                        if (d.optBoolean("figmaOnly", false)) {
                            "Fix in Figma (publish / update library)"
                        } else {
                            "Manual sync — not auto-repairable"
                        }
                    }
                    binding.systemDrifts.addView(buildDriftHeadRow(d, d.optString("summary").ifBlank { hint }))
                }
            }
            if (untracked.isNotEmpty()) {
                binding.systemDrifts.addView(
                    buildActionSection(
                        title = "Untracked · ${untracked.size}",
                        hint = "In the Components file, but not in a contract. Clear hides them on this PC.",
                        items = untracked,
                        selectAllId = "untracked",
                        actionLabel = "Clear selected",
                        enabled = canClear,
                        onAction = { selected -> runClearSelected(selected) },
                    )
                )
            }
        } else {
            binding.systemDriftsMeta.text = "Attention"
            binding.systemDrifts.addView(
                TextView(this).apply {
                    text = "No live drift across design, code, Storybook, or docs."
                    setTextColor(ContextCompat.getColor(this@MainActivity, R.color.sds_muted))
                    textSize = 12f
                    setPadding(0, 0, 0, 4.dp)
                }
            )
        }

        if (drifts != null && drifts.length() > 0) {
            binding.systemCatalogDrifts.addView(
                TextView(this).apply {
                    text = "Check! lane drift (${minOf(8, drifts.length())})"
                    typeface = weightTypeface(600)
                    setTextColor(ContextCompat.getColor(this@MainActivity, R.color.sds_text))
                    textSize = 12f
                    setPadding(0, 4.dp, 0, 4.dp)
                }
            )
            for (i in 0 until minOf(8, drifts.length())) {
                val d = drifts.optJSONObject(i) ?: continue
                val checks = d.optJSONArray("checks")
                val labels = buildString {
                    if (checks != null) {
                        for (j in 0 until checks.length()) {
                            if (j > 0) append(", ")
                            append(checks.optJSONObject(j)?.optString("label") ?: "")
                        }
                    }
                }
                val line = SpannableStringBuilder().apply {
                    val label = "${d.optString("area")} / ${d.optString("name")}"
                    append(label)
                    setSpan(StyleSpan(Typeface.BOLD), 0, label.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
                    append(" — ${labels.ifBlank { "Drift" }}")
                }
                binding.systemCatalogDrifts.addView(TextView(this).apply {
                    text = line
                    setTextColor(ContextCompat.getColor(this@MainActivity, R.color.sds_gray_700))
                    textSize = 12f
                    setPadding(0, 2.dp, 0, 2.dp)
                })
            }
        }
    }

    private fun liveDriftLabel(d: JSONObject): String {
        val area = d.optString("area")
        val page = d.optString("page")
        val name = d.optString("name")
        val ruleId = d.optString("ruleId")
        return when {
            ruleId == "untracked-component" -> {
                val pagePart = if (page.isNotBlank()) page else "—"
                if (area.isNotBlank()) "$area / $pagePart / $name" else "$pagePart / $name"
            }
            area.isNotBlank() -> "$area / $name"
            else -> name
        }
    }

    private fun remActionLabel(d: JSONObject): String {
        val rem = d.optJSONObject("remediation") ?: return ""
        return rem.optString("actionLabel").trim()
    }

    private fun buildDriftHeadRow(d: JSONObject, detail: String): LinearLayout {
        val rem = remActionLabel(d)
        val badge = when {
            rem.isNotBlank() -> rem
            d.optBoolean("figmaOnly", false) -> "Figma"
            else -> "Manual"
        }
        val col = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(0, 4.dp, 0, 4.dp)
        }
        val head = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        head.addView(
            TextView(this).apply {
                text = liveDriftLabel(d)
                typeface = weightTypeface(600)
                setTextColor(ContextCompat.getColor(this@MainActivity, R.color.sds_text))
                textSize = 12f
            },
            LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f),
        )
        if (badge.isNotBlank()) {
            head.addView(TextView(this).apply {
                text = badge
                textSize = 11f
                typeface = weightTypeface(500)
                setTextColor(ContextCompat.getColor(this@MainActivity, R.color.chip_drift_fg))
                background = ContextCompat.getDrawable(this@MainActivity, R.drawable.bg_chip_drift)
                setPadding(6.dp, 2.dp, 6.dp, 2.dp)
                includeFontPadding = false
            })
        }
        col.addView(head)
        if (detail.isNotBlank()) {
            col.addView(TextView(this).apply {
                text = detail
                setTextColor(ContextCompat.getColor(this@MainActivity, R.color.sds_muted))
                textSize = 11f
                setPadding(0, 2.dp, 0, 0)
            })
        }
        return col
    }

    private fun buildActionSection(
        title: String,
        hint: String,
        items: List<JSONObject>,
        selectAllId: String,
        actionLabel: String,
        enabled: Boolean,
        onAction: (List<JSONObject>) -> Unit,
    ): LinearLayout {
        val section = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(0, 8.dp, 0, 8.dp)
        }
        section.addView(TextView(this).apply {
            text = title
            typeface = weightTypeface(600)
            setTextColor(ContextCompat.getColor(this@MainActivity, R.color.sds_text))
            textSize = 13f
        })
        section.addView(TextView(this).apply {
            text = hint
            setTextColor(ContextCompat.getColor(this@MainActivity, R.color.sds_muted))
            textSize = 12f
            setPadding(0, 2.dp, 0, 6.dp)
        })

        val itemChecks = mutableListOf<CheckBox>()
        val master = CheckBox(this).apply {
            text = "Select all"
            isEnabled = enabled
            setTextColor(ContextCompat.getColor(this@MainActivity, R.color.sds_text))
            textSize = 13f
            tag = selectAllId
        }
        val actionBtn = Button(this, null, android.R.attr.buttonStyleSmall).apply {
            text = actionLabel
            isEnabled = enabled
            isAllCaps = false
        }
        val row = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        row.addView(master, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        row.addView(actionBtn)
        section.addView(row)

        fun syncMaster() {
            val checked = itemChecks.count { it.isChecked }
            master.setOnCheckedChangeListener(null)
            master.isChecked = checked == itemChecks.size && itemChecks.isNotEmpty()
            master.setOnCheckedChangeListener { _, isChecked ->
                itemChecks.forEach { it.isChecked = isChecked }
            }
        }

        master.setOnCheckedChangeListener { _, isChecked ->
            itemChecks.forEach { it.isChecked = isChecked }
        }

        items.forEach { d ->
            val rem = remActionLabel(d)
            val box = CheckBox(this).apply {
                isEnabled = enabled
                tag = d
                text = buildString {
                    append(liveDriftLabel(d))
                    if (rem.isNotBlank()) append(" · $rem")
                    val rule = d.optString("ruleId")
                    if (rule.isNotBlank()) append(" · $rule")
                }
                setTextColor(ContextCompat.getColor(this@MainActivity, R.color.sds_gray_700))
                textSize = 12f
                setOnCheckedChangeListener { _, _ -> syncMaster() }
            }
            itemChecks.add(box)
            section.addView(box)
            val detail = d.optString("summary")
            if (detail.isNotBlank()) {
                section.addView(TextView(this).apply {
                    text = detail
                    setTextColor(ContextCompat.getColor(this@MainActivity, R.color.sds_muted))
                    textSize = 11f
                    setPadding(40.dp, 0, 0, 6.dp)
                })
            }
        }

        actionBtn.setOnClickListener {
            val selected = itemChecks.filter { it.isChecked }.mapNotNull { it.tag as? JSONObject }
            if (selected.isEmpty()) {
                Toast.makeText(this, "Select items first", Toast.LENGTH_SHORT).show()
                return@setOnClickListener
            }
            onAction(selected)
        }
        return section
    }

    private fun runClearSelected(selected: List<JSONObject>) {
        val base = prefs.baseHttp() ?: return
        Toast.makeText(this, "Clearing ${selected.size}…", Toast.LENGTH_SHORT).show()
        actionExecutor.execute {
            val entries = selected.map { d ->
                JSONObject()
                    .put("fileKey", d.optString("fileKey").ifBlank { JSONObject.NULL })
                    .put("nodeId", d.optString("nodeId").ifBlank { JSONObject.NULL })
                    .put("name", d.optString("name").ifBlank { JSONObject.NULL })
            }
            val result = PhoneActions.dismissUntracked(base, prefs.token, entries)
            mainHandler.post {
                Toast.makeText(this, result.message, Toast.LENGTH_LONG).show()
                result.statusJson?.let { renderSystemStatus(it) }
                    ?: MonitorService.restart(this)
            }
        }
    }

    private fun runFixSelected(selected: List<JSONObject>) {
        val base = prefs.baseHttp() ?: return
        Toast.makeText(this, "Fixing ${selected.size}…", Toast.LENGTH_SHORT).show()
        actionExecutor.execute {
            val drifts = selected.map { d ->
                JSONObject()
                    .put("ruleId", d.optString("ruleId"))
                    .put("fileKey", d.optString("fileKey"))
                    .put("nodeId", d.optString("nodeId"))
                    .put("name", d.optString("name"))
                    .put("area", d.optString("area"))
            }
            val result = PhoneActions.fixLiveDrifts(base, prefs.token, drifts)
            mainHandler.post {
                Toast.makeText(this, result.message, Toast.LENGTH_LONG).show()
                result.statusJson?.let { renderSystemStatus(it) }
                    ?: MonitorService.restart(this)
            }
        }
    }

    private fun renderSystemLanes(lanes: JSONObject?) {
        binding.systemLanes.removeAllViews()
        if (lanes == null || lanes.length() == 0) return
        val preferred = listOf(
            "contracts", "lintTokens", "docs", "figma",
            "storybookLinks", "interactions", "accessibility"
        )
        val keys = preferred.filter { lanes.has(it) } +
            lanes.keys().asSequence().filter { !preferred.contains(it) }.sorted()
        for (key in keys) {
            val value = lanes.optString(key, "")
            val tone = value.lowercase()
            val pass = tone == "pass"
            val fail = tone == "fail"
            // Desktop .chip: 12px / weight 500, 2×6 pad, 4px radius, min-height 18.
            val chip = TextView(this).apply {
                text = "$key: $value"
                textSize = 12f
                typeface = weightTypeface(500)
                setTextColor(
                    ContextCompat.getColor(
                        this@MainActivity,
                        when {
                            pass -> R.color.chip_agree_fg
                            fail -> R.color.chip_drift_fg
                            else -> R.color.sds_muted
                        }
                    )
                )
                background = ContextCompat.getDrawable(
                    this@MainActivity,
                    when {
                        pass -> R.drawable.bg_chip_agree
                        fail -> R.drawable.bg_chip_drift
                        else -> R.drawable.bg_area_card
                    }
                )
                setPadding(6.dp, 2.dp, 6.dp, 2.dp)
                minHeight = 18.dp
                gravity = Gravity.CENTER_VERTICAL
                includeFontPadding = false
            }
            binding.systemLanes.addView(
                chip,
                ViewGroup.MarginLayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT
                )
            )
        }
    }

    private fun renderInspectionMeta(
        inspection: JSONObject?,
        gapPolicy: JSONObject?,
        hints: JSONArray?,
    ) {
        if (inspection == null && gapPolicy == null) {
            binding.systemInspectionMeta.visibility = View.GONE
            return
        }
        val placeholder = inspection == null || inspection.optBoolean("placeholder", false)
        val gap = gapPolicy?.optString("uncovered").orEmpty()
        val body = SpannableStringBuilder()
        fun appendMuted(line: String) {
            if (body.isNotEmpty()) body.append('\n')
            val start = body.length
            body.append(line)
            body.setSpan(
                ForegroundColorSpan(ContextCompat.getColor(this, R.color.sds_muted)),
                start,
                body.length,
                Spanned.SPAN_EXCLUSIVE_EXCLUSIVE,
            )
        }
        fun appendBold(line: String) {
            if (body.isNotEmpty()) body.append('\n')
            val start = body.length
            body.append(line)
            body.setSpan(StyleSpan(Typeface.BOLD), start, body.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
        }

        appendBold("Last inspection")
        if (placeholder) {
            appendMuted("No deep inspection on pack yet")
            appendMuted(
                "Episodic ds-inspection — not live System Health. Fixture/placeholder only until you run a deep pass and sync into the pack."
            )
            if (gap.isNotBlank()) appendMuted("Pack gap policy → $gap")
        } else {
            val headline = mutableListOf<String>()
            if (inspection != null && !inspection.isNull("overall")) {
                headline.add("${inspection.optInt("overall")}/100")
            }
            inspection?.optString("status")?.takeIf { it.isNotBlank() }?.let {
                headline.add(if (it == "needs-work") "Needs work" else it)
            }
            if (inspection?.optBoolean("due", false) == true) {
                val overdue = inspection.optInt("daysOverdue", 0)
                headline.add(if (overdue > 0) "${overdue}d overdue" else "Due")
            }
            appendMuted(headline.joinToString(" · ").ifBlank { "Deep inspection on pack" })

            val meta = mutableListOf<String>()
            inspection?.optString("date")?.takeIf { it.isNotBlank() }?.let { meta.add(it) }
            if (inspection?.optBoolean("due", false) != true) {
                val age = if (inspection != null && !inspection.isNull("ageDays")) inspection.optInt("ageDays") else null
                val cadence = inspection?.optInt("cadenceDays", 0) ?: 0
                if (age != null && cadence > 0) meta.add("$age/${cadence}d cadence")
            }
            inspection?.optString("source")?.takeIf { it.isNotBlank() }?.let { meta.add(it) }
            if (gap.isNotBlank()) meta.add("gaps → $gap")
            appendMuted(
                "Episodic deep pass — not live System Health" +
                    if (meta.isNotEmpty()) " · ${meta.joinToString(" · ")}" else ""
            )

            val stations = mutableListOf<String>()
            if (hints != null && hints.length() > 0) {
                for (i in 0 until hints.length()) {
                    val h = hints.optJSONObject(i) ?: continue
                    val label = h.optString("label").ifBlank { h.optString("id") }
                    val bits = listOfNotNull(
                        h.optString("status").takeIf { it.isNotBlank() },
                        if (!h.isNull("score")) h.optInt("score").toString() else null,
                        h.optString("actionLabel").takeIf { it.isNotBlank() },
                    ).joinToString(" · ")
                    stations.add(if (bits.isBlank()) label else "$label — $bits")
                }
            } else {
                val arr = inspection?.optJSONArray("stations")
                if (arr != null) {
                    for (i in 0 until arr.length()) {
                        val s = arr.optJSONObject(i) ?: continue
                        val st = s.optString("status")
                        if (st != "red" && st != "yellow") continue
                        val label = s.optString("label").ifBlank { s.optString("id") }
                        val bits = listOfNotNull(
                            st.takeIf { it.isNotBlank() },
                            if (!s.isNull("score")) s.optInt("score").toString() else null,
                            s.optString("actionLabel").takeIf { it.isNotBlank() },
                        ).joinToString(" · ")
                        stations.add(if (bits.isBlank()) label else "$label — $bits")
                    }
                }
            }
            if (stations.isNotEmpty()) {
                appendMuted(
                    "${stations.size} station gap${if (stations.size == 1) "" else "s"}:\n" +
                        stations.joinToString("\n")
                )
            }
        }
        binding.systemInspectionMeta.visibility = View.VISIBLE
        binding.systemInspectionMeta.setTextColor(ContextCompat.getColor(this, R.color.sds_text))
        binding.systemInspectionMeta.text = body
    }

    private data class HealthFindingRow(
        val severity: String,
        val label: String,
        val cat: String,
        val details: String,
    )

    private fun partitionHealthFindings(health: JSONObject): Triple<
        List<HealthFindingRow>,
        List<HealthFindingRow>,
        List<HealthFindingRow>,
    > {
        fun rowFrom(obj: JSONObject, fallbackCat: String = ""): HealthFindingRow? {
            if (obj.optBoolean("unavailable", false)) return null
            val sev = obj.optString("severity")
            val label = obj.optString("label")
            if (label.isBlank()) return null
            return HealthFindingRow(
                severity = sev,
                label = label,
                cat = obj.optString("cat").ifBlank { fallbackCat },
                details = obj.optString("details"),
            )
        }

        val display = health.optJSONObject("display")
        if (display != null) {
            fun list(key: String): List<HealthFindingRow> {
                val arr = display.optJSONArray(key) ?: return emptyList()
                val out = mutableListOf<HealthFindingRow>()
                for (i in 0 until arr.length()) {
                    rowFrom(arr.optJSONObject(i) ?: continue)?.let { out.add(it) }
                }
                return out
            }
            return Triple(list("priority"), list("other"), list("notes"))
        }

        val priority = mutableListOf<HealthFindingRow>()
        val other = mutableListOf<HealthFindingRow>()
        val notes = mutableListOf<HealthFindingRow>()
        val categories = health.optJSONArray("categories") ?: return Triple(priority, other, notes)
        for (i in 0 until categories.length()) {
            val c = categories.optJSONObject(i) ?: continue
            val cat = c.optString("shortLabel").ifBlank {
                c.optString("label").ifBlank { c.optString("id") }
            }
            val findings = c.optJSONArray("findings") ?: continue
            for (j in 0 until findings.length()) {
                val f = findings.optJSONObject(j) ?: continue
                if (f.optBoolean("unavailable", false)) continue
                val sev = f.optString("severity")
                if (sev == "pass") continue
                val score = if (f.isNull("score")) 100 else f.optInt("score", 100)
                if (sev == "info" && score >= 100) {
                    rowFrom(f, cat)?.let { notes.add(it) }
                    continue
                }
                val row = rowFrom(f, cat) ?: continue
                if (sev == "fail" || sev == "warning") priority.add(row) else other.add(row)
            }
        }
        return Triple(priority, other, notes)
    }

    private fun renderSystemHealth(health: JSONObject?) {
        binding.systemHealth.removeAllViews()
        binding.systemHealthExtra.removeAllViews()
        if (health == null) {
            binding.systemHealthMeta.visibility = View.VISIBLE
            binding.systemHealthMeta.text = "System Health · unavailable"
            binding.systemHealthExtra.addView(
                TextView(this).apply {
                    text = "Waiting on Foundations Bridge inventory."
                    setTextColor(ContextCompat.getColor(this@MainActivity, R.color.sds_muted))
                    textSize = 12f
                }
            )
            return
        }
        val overall = if (health.isNull("overall")) null else health.optInt("overall", -1).takeIf { it >= 0 }
        val statusRaw = health.optString("status", "unavailable")
        val status = if (statusRaw == "needs-work") "Needs work" else statusRaw
        val label = if (overall != null) "System Health · $overall/100 · $status" else "System Health · $status"
        binding.systemHealthMeta.visibility = View.VISIBLE
        binding.systemHealthMeta.text = label

        val sourceBits = mutableListOf<String>()
        health.optString("fileName").ifBlank { health.optString("fileKey") }
            .takeIf { it.isNotBlank() }?.let { sourceBits.add(it) }
        val meta = health.optJSONObject("meta")
        if (meta != null && !meta.isNull("variableCount")) {
            sourceBits.add("${meta.optInt("variableCount")} vars")
        }
        if (sourceBits.isNotEmpty()) {
            binding.systemHealthExtra.addView(
                TextView(this).apply {
                    text = sourceBits.joinToString(" · ")
                    setTextColor(ContextCompat.getColor(this@MainActivity, R.color.sds_muted))
                    textSize = 12f
                    setPadding(0, 0, 0, 4.dp)
                }
            )
        }
        if (!health.optBoolean("available", true)) {
            val wait = health.optJSONArray("summary")?.optString(0)
                ?.takeIf { it.isNotBlank() }
                ?: "Waiting on Foundations Bridge inventory."
            binding.systemHealthExtra.addView(
                TextView(this).apply {
                    text = wait
                    setTextColor(ContextCompat.getColor(this@MainActivity, R.color.sds_muted))
                    textSize = 12f
                    setPadding(0, 0, 0, 4.dp)
                }
            )
        }

        val categories = health.optJSONArray("categories")
        if (categories != null) {
            for (i in 0 until categories.length()) {
                val row = categories.optJSONObject(i) ?: continue
                val short = row.optString("shortLabel").ifBlank { row.optString("id") }
                val unavailable = row.optBoolean("unavailable", false)
                val score = if (unavailable || row.isNull("score")) "n/a" else row.optInt("score").toString()
                val pass = !unavailable && row.optInt("score", 0) >= 90
                val fail = !unavailable && row.optInt("score", 0) < 50
                val chip = TextView(this).apply {
                    text = "$short: $score"
                    textSize = 12f
                    typeface = weightTypeface(500)
                    setTextColor(
                        ContextCompat.getColor(
                            this@MainActivity,
                            when {
                                pass -> R.color.chip_agree_fg
                                fail -> R.color.chip_drift_fg
                                else -> R.color.sds_muted
                            }
                        )
                    )
                    background = ContextCompat.getDrawable(
                        this@MainActivity,
                        when {
                            pass -> R.drawable.bg_chip_agree
                            fail -> R.drawable.bg_chip_drift
                            else -> R.drawable.bg_area_card
                        }
                    )
                    setPadding(6.dp, 2.dp, 6.dp, 2.dp)
                    minHeight = 18.dp
                    gravity = Gravity.CENTER_VERTICAL
                    includeFontPadding = false
                }
                binding.systemHealth.addView(
                    chip,
                    ViewGroup.MarginLayoutParams(
                        ViewGroup.LayoutParams.WRAP_CONTENT,
                        ViewGroup.LayoutParams.WRAP_CONTENT
                    )
                )
            }
        }

        val (priority, other, notes) = partitionHealthFindings(health)
        fun addFinding(f: HealthFindingRow) {
            binding.systemHealthExtra.addView(
                TextView(this).apply {
                    text = SpannableStringBuilder().apply {
                        val sev = f.severity.ifBlank { "note" }
                        append(sev)
                        setSpan(StyleSpan(Typeface.BOLD), 0, sev.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
                        append("  ${f.label}")
                    }
                    setTextColor(ContextCompat.getColor(this@MainActivity, R.color.sds_text))
                    textSize = 12f
                    setPadding(0, 6.dp, 0, 0)
                }
            )
            val detail = buildString {
                if (f.cat.isNotBlank()) append(f.cat)
                if (f.details.isNotBlank()) {
                    if (isNotEmpty()) append(" · ")
                    append(f.details)
                }
            }
            if (detail.isNotBlank()) {
                binding.systemHealthExtra.addView(
                    TextView(this).apply {
                        text = detail
                        setTextColor(ContextCompat.getColor(this@MainActivity, R.color.sds_muted))
                        textSize = 11f
                        setPadding(0, 2.dp, 0, 0)
                    }
                )
            }
        }
        for (f in priority) addFinding(f)
        if (other.isNotEmpty()) {
            val otherLabel = if (priority.isEmpty()) {
                "${other.size} note${if (other.size == 1) "" else "s"}"
            } else {
                "${other.size} more finding${if (other.size == 1) "" else "s"}"
            }
            binding.systemHealthExtra.addView(
                TextView(this).apply {
                    text = otherLabel
                    typeface = weightTypeface(600)
                    setTextColor(ContextCompat.getColor(this@MainActivity, R.color.sds_muted))
                    textSize = 12f
                    setPadding(0, 8.dp, 0, 0)
                }
            )
            for (f in other) addFinding(f)
        }

        binding.systemHealthExtra.addView(
            TextView(this).apply {
                text =
                    "About this score — continuous Bridge score for the publisher / Foundations (tokens) library — not Last inspection, and not the focused file. Observe only; burn fail/warning with Check! / Console MCP in the DS."
                setTextColor(ContextCompat.getColor(this@MainActivity, R.color.sds_muted))
                textSize = 11f
                setPadding(0, 10.dp, 0, 0)
                setLineSpacing(0f, 1.35f)
            }
        )
        if (notes.isNotEmpty()) {
            binding.systemHealthExtra.addView(
                TextView(this).apply {
                    text = "Profile notes"
                    typeface = weightTypeface(600)
                    setTextColor(ContextCompat.getColor(this@MainActivity, R.color.sds_text))
                    textSize = 12f
                    setPadding(0, 8.dp, 0, 2.dp)
                }
            )
            for (n in notes) {
                binding.systemHealthExtra.addView(
                    TextView(this).apply {
                        text = n.label
                        typeface = weightTypeface(500)
                        setTextColor(ContextCompat.getColor(this@MainActivity, R.color.sds_text))
                        textSize = 12f
                        setPadding(0, 4.dp, 0, 0)
                    }
                )
                if (n.details.isNotBlank()) {
                    binding.systemHealthExtra.addView(
                        TextView(this).apply {
                            text = n.details
                            setTextColor(ContextCompat.getColor(this@MainActivity, R.color.sds_muted))
                            textSize = 11f
                            setPadding(0, 2.dp, 0, 0)
                        }
                    )
                }
            }
        }
    }

    /** Area cards from the loaded status pack — never a fixed Forms/Sections skeleton. */
    private fun renderSystemAreas(status: JSONObject?) {
        binding.systemAreas.removeAllViews()
        if (status == null) return
        val cards = mutableListOf<Pair<String, Pair<Int, Int>>>()
        val areasArr = status.optJSONArray("areas")
        if (areasArr != null && areasArr.length() > 0) {
            for (i in 0 until areasArr.length()) {
                val row = areasArr.optJSONObject(i) ?: continue
                val name = row.optString("name").orEmpty()
                val total = row.optInt("total", 0)
                if (name.isBlank() || total <= 0) continue
                cards.add(name to (row.optInt("agreeCount", 0) to total))
            }
        } else {
            val byArea = status.optJSONObject("summary")?.optJSONObject("byArea")
                ?: status.optJSONObject("byArea")
            if (byArea != null && byArea.length() > 0) {
                val soft = listOf("Foundations", "Components", "Patterns", "Recipes", "Guidelines")
                val order = status.optJSONObject("summary")?.optJSONArray("areaOrder")
                val preferred = mutableListOf<String>()
                if (order != null) {
                    for (i in 0 until order.length()) {
                        order.optString(i)?.takeIf { it.isNotBlank() }?.let { preferred.add(it) }
                    }
                }
                if (preferred.isEmpty()) preferred.addAll(soft)
                val present = byArea.keys().asSequence()
                    .filter { (byArea.optJSONObject(it)?.optInt("total") ?: 0) > 0 }
                    .toList()
                val names = preferred.filter { present.contains(it) } +
                    present.filter { !preferred.contains(it) }.sorted()
                for (area in names) {
                    val stats = byArea.optJSONObject(area) ?: continue
                    cards.add(area to (stats.optInt("agreeCount") to stats.optInt("total")))
                }
            }
        }
        if (cards.isEmpty()) return
        val gap = 8.dp
        cards.forEachIndexed { index, (area, counts) ->
            val (a, t) = counts
            val card = LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                background = ContextCompat.getDrawable(this@MainActivity, R.drawable.bg_area_card)
                setPadding(10.dp, 8.dp, 10.dp, 8.dp)
            }
            card.addView(TextView(this).apply {
                text = area
                setTextColor(ContextCompat.getColor(this@MainActivity, R.color.sds_muted))
                textSize = 11f
                typeface = weightTypeface(500)
            })
            card.addView(TextView(this).apply {
                text = "$a/$t"
                setTextColor(ContextCompat.getColor(this@MainActivity, R.color.sds_text))
                textSize = 16f
                typeface = weightTypeface(600)
                letterSpacing = -0.02f
            })
            val params = GridLayout.LayoutParams().apply {
                width = 0
                height = ViewGroup.LayoutParams.WRAP_CONTENT
                columnSpec = GridLayout.spec(index % 2, 1f)
                rowSpec = GridLayout.spec(index / 2)
                setMargins(
                    if (index % 2 == 0) 0 else gap / 2,
                    if (index < 2) 0 else gap,
                    if (index % 2 == 0) gap / 2 else 0,
                    0
                )
            }
            binding.systemAreas.addView(card, params)
        }
    }

    private val Float.dp: Float
        get() = TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP, this, resources.displayMetrics
        )

    private val Int.dp: Int
        get() = TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP, this.toFloat(), resources.displayMetrics
        ).toInt()

    private fun toMillis(ts: Long): Long {
        if (ts <= 0L) return 0L
        return when {
            ts > 10_000_000_000_000L -> ts / 1_000_000L
            ts > 10_000_000_000L -> ts
            else -> ts * 1000L
        }
    }

    private fun formatTs(ts: Long): String {
        val millis = toMillis(ts)
        if (millis <= 0L) return ""
        return DateFormat.getTimeInstance().format(Date(millis))
    }
}
