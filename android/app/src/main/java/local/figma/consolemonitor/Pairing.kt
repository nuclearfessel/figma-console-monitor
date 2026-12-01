package local.figma.consolemonitor

import android.net.Uri

data class PairingTarget(
    val host: String,
    val port: Int,
    val token: String,
) {
    fun isValid(): Boolean = host.isNotBlank() && token.isNotBlank() && port in 1..65535
}

object Pairing {
    fun parse(raw: String?): PairingTarget? {
        if (raw.isNullOrBlank()) return null
        val text = raw.trim()

        // Preferred: fcm://10.0.0.249:9323?token=...
        parseUri(text, scheme = "fcm")?.let { return it }

        // Fallback: http://host:port/monitor?token=...
        parseUri(text, scheme = "http")?.let { return it }
        parseUri(text, scheme = "https")?.let { return it }

        // Some scanners return the query without a scheme when the QR is damaged —
        // reject clearly rather than pairing with a junk host.
        return null
    }

    private fun parseUri(text: String, scheme: String): PairingTarget? {
        return runCatching {
            val uri = Uri.parse(text)
            if (!uri.scheme.equals(scheme, ignoreCase = true)) return@runCatching null
            val host = uri.host?.takeIf { it.isNotBlank() } ?: return@runCatching null
            val port = if (uri.port != -1) uri.port else 9323
            // getQueryParameter already URL-decodes; trim in case of scanner whitespace.
            val token = uri.getQueryParameter("token")?.trim().orEmpty()
            if (token.equals("null", ignoreCase = true) || token.equals("undefined", ignoreCase = true)) {
                return@runCatching null
            }
            PairingTarget(host, port, token).takeIf { it.isValid() }
        }.getOrNull()
    }
}
