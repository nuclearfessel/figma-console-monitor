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
        runCatching {
            val uri = Uri.parse(text)
            if (uri.scheme.equals("fcm", ignoreCase = true)) {
                val host = uri.host?.takeIf { it.isNotBlank() } ?: return@runCatching null
                val port = if (uri.port != -1) uri.port else 9323
                val token = uri.getQueryParameter("token").orEmpty()
                return PairingTarget(host, port, token).takeIf { it.isValid() }
            }
        }

        // Fallback: http://host:port/monitor?token=...
        runCatching {
            val uri = Uri.parse(text)
            if (uri.scheme.equals("http", ignoreCase = true) || uri.scheme.equals("https", ignoreCase = true)) {
                val host = uri.host?.takeIf { it.isNotBlank() } ?: return@runCatching null
                val port = if (uri.port != -1) uri.port else 9323
                val token = uri.getQueryParameter("token").orEmpty()
                return PairingTarget(host, port, token).takeIf { it.isValid() }
            }
        }

        return null
    }
}
