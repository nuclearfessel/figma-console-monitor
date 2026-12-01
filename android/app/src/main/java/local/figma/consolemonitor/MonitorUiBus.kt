package local.figma.consolemonitor

import org.json.JSONArray
import org.json.JSONObject

/**
 * Holds the latest monitor payloads for the Activity.
 *
 * Snapshots from MCP include library inventories that can be hundreds of KB —
 * stuffing those into Broadcast Intent extras hits Binder's ~1MB limit
 * (TransactionTooLargeException), so the UI stops updating after the first
 * fat event. The service writes here and broadcasts a light "poke" instead.
 */
object MonitorUiBus {
    @Volatile
    var lastSnapshotJson: String? = null
        private set

    @Volatile
    var lastSystemStatusJson: String? = null
        private set

    fun publishSnapshot(json: JSONObject): String {
        slimSnapshotInPlace(json)
        val slim = json.toString()
        lastSnapshotJson = slim
        return slim
    }

    fun publishSnapshot(raw: String): String {
        return try {
            publishSnapshot(JSONObject(raw))
        } catch (_: Exception) {
            lastSnapshotJson = raw
            raw
        }
    }

    fun publishSystemStatus(raw: String): String {
        lastSystemStatusJson = raw
        return raw
    }

    fun clear() {
        lastSnapshotJson = null
        lastSystemStatusJson = null
    }

    /**
     * Keep only what the phone UI renders. Drop inventory blobs used for
     * desktop Fix/live-audit — those stay on the PC.
     */
    fun slimSnapshotInPlace(json: JSONObject) {
        for (key in INVENTORY_KEYS) {
            json.remove(key)
        }
        // connectedFiles only needs names/flags for the “Also open” line
        val connected = json.optJSONArray("connectedFiles") ?: return
        val slimConnected = JSONArray()
        for (i in 0 until connected.length()) {
            val item = connected.optJSONObject(i) ?: continue
            slimConnected.put(
                JSONObject()
                    .put("fileKey", item.optString("fileKey"))
                    .put("fileName", item.optString("fileName"))
                    .put("isActive", item.optBoolean("isActive", false))
                    .put("currentPage", item.optString("currentPage", ""))
            )
        }
        json.put("connectedFiles", slimConnected)
    }

    private val INVENTORY_KEYS = listOf(
        "libraryInventories",
        "componentsInventory",
        "variablesInventory",
        "stylesInventory",
        "designInventory",
        "codeConnectInventory",
    )
}
