package local.figma.consolemonitor

import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.TimeUnit

object PhoneActions {
    private val jsonMedia = "application/json; charset=utf-8".toMediaType()
    private val client = OkHttpClient.Builder()
        .connectTimeout(8, TimeUnit.SECONDS)
        .readTimeout(60, TimeUnit.SECONDS)
        .writeTimeout(30, TimeUnit.SECONDS)
        .build()

    data class Result(
        val ok: Boolean,
        val message: String,
        val statusJson: JSONObject?,
    )

    fun dismissUntracked(
        baseHttp: String,
        token: String,
        entries: List<JSONObject>,
    ): Result {
        val body = JSONObject().put("entries", JSONArray(entries))
        return post("$baseHttp/system-status/dismiss-untracked", token, body)
    }

    fun fixLiveDrifts(
        baseHttp: String,
        token: String,
        drifts: List<JSONObject>,
    ): Result {
        val body = JSONObject().put("drifts", JSONArray(drifts))
        return post("$baseHttp/system-status/fix-live-drifts", token, body)
    }

    private fun post(url: String, token: String, body: JSONObject): Result {
        return try {
            val req = Request.Builder()
                .url(url)
                .header("Authorization", "Bearer $token")
                .post(body.toString().toRequestBody(jsonMedia))
                .build()
            client.newCall(req).execute().use { res ->
                val text = res.body?.string().orEmpty()
                val json = runCatching { JSONObject(text) }.getOrNull()
                val status = json?.optJSONObject("status")
                if (!res.isSuccessful) {
                    return Result(
                        ok = false,
                        message = json?.optString("message")
                            ?: json?.optString("error")
                            ?: "HTTP ${res.code}",
                        statusJson = status,
                    )
                }
                val repaired = json?.optJSONArray("repaired")?.length() ?: 0
                val failed = json?.optJSONArray("failed")?.length() ?: 0
                val count = json?.optInt("count", -1) ?: -1
                val message = when {
                    count >= 0 -> "Cleared $count"
                    failed > 0 -> "Repaired $repaired · could not repair $failed"
                    repaired > 0 -> "Repaired $repaired"
                    else -> "Done"
                }
                Result(ok = json?.optBoolean("ok", true) != false, message = message, statusJson = status)
            }
        } catch (e: Exception) {
            Result(ok = false, message = e.message ?: "request failed", statusJson = null)
        }
    }
}
