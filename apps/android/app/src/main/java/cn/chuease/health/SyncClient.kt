package cn.chuease.health

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.aggregate.AggregateMetric
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.HeartRateRecord
import androidx.health.connect.client.records.SleepSessionRecord
import androidx.health.connect.client.records.StepsRecord
import androidx.health.connect.client.request.AggregateRequest
import androidx.health.connect.client.time.TimeRangeFilter
import java.net.URI
import java.security.KeyStore
import java.time.Instant
import java.time.temporal.ChronoUnit
import java.util.UUID
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import javax.net.ssl.HttpsURLConnection
import org.json.JSONObject

val readSteps = HealthPermission.getReadPermission(StepsRecord::class)
val readSleep = HealthPermission.getReadPermission(SleepSessionRecord::class)
val readHeart = HealthPermission.getReadPermission(HeartRateRecord::class)

class SyncClient(context: Context) {
    private val prefs = context.getSharedPreferences("chuease", Context.MODE_PRIVATE)
    val server: String get() = prefs.getString("server", "").orEmpty()
    private val alias = "chuease_pairing"

    private fun key(): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (store.getKey(alias, null) as? SecretKey)?.let { return it }
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        val purposes = KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
        generator.init(KeyGenParameterSpec.Builder(alias, purposes)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build())
        return generator.generateKey()
    }

    private fun credential(): String {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        val iv = Base64.decode(prefs.getString("iv", ""), Base64.NO_WRAP)
        cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, iv))
        cipher.updateAAD(server.toByteArray())
        val encrypted = Base64.decode(prefs.getString("encrypted", ""), Base64.NO_WRAP)
        return String(cipher.doFinal(encrypted), Charsets.UTF_8)
    }

    fun pair(address: String, code: String) {
        val base = address.trim().trimEnd('/')
        val uri = URI(base)
        require(uri.scheme == "https" && uri.host != null && uri.userInfo == null &&
            uri.query == null && uri.fragment == null && uri.path.isNullOrEmpty()) {
            "请填写与网页一致的 HTTPS 根地址。"
        }
        require(code.isNotBlank()) { "请粘贴网页生成的一次性配对码。" }
        val token = if (base == server) credential() else {
            val device = JSONObject().put("type", "android").put("profile_mode", "real")
                .put("name", "Android 健康同步")
            post(base, "/devices", device).getString("access_token").also { saveCredential(base, it) }
        }
        val identity = post(base, "/pairings/redeem",
            JSONObject().put("token", code.trim()).put("confirm_switch", true), token)
        val real = identity.getString("profile_mode") == "real"
        prefs.edit().putBoolean("real", real).apply()
        require(real) { "已连接演示档案。请重新配对真实档案后再读取健康摘要。" }
    }

    private fun saveCredential(base: String, token: String) {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, key())
        cipher.updateAAD(base.toByteArray())
        val encrypted = cipher.doFinal(token.toByteArray())
        prefs.edit().putString("server", base)
            .putString("iv", Base64.encodeToString(cipher.iv, Base64.NO_WRAP))
            .putString("encrypted", Base64.encodeToString(encrypted, Base64.NO_WRAP))
            .putBoolean("real", false).apply()
    }

    fun canSync() = server.isNotEmpty() && prefs.getBoolean("real", false)

    private fun post(base: String, path: String, body: JSONObject, token: String? = null): JSONObject {
        val connection = URI(base + "/v1" + path).toURL().openConnection() as HttpsURLConnection
        try {
            connection.requestMethod = "POST"
            connection.instanceFollowRedirects = false
            connection.connectTimeout = 8000
            connection.readTimeout = 12000
            connection.doOutput = true
            connection.setRequestProperty("Content-Type", "application/json")
            connection.setRequestProperty("Idempotency-Key", UUID.randomUUID().toString())
            if (token != null) connection.setRequestProperty("Authorization", "Bearer $token")
            connection.outputStream.use { it.write(body.toString().toByteArray()) }
            val status = connection.responseCode
            if (status == 401 && base == server) {
                prefs.edit().clear().apply()
                error("配对已失效，请重新配对。")
            }
            if (status !in 200..299) {
                val reason = connection.errorStream?.bufferedReader()?.use { it.readText() }
                error(reason?.let { JSONObject(it).optString("message") } ?: "服务不可用 ($status)")
            }
            return JSONObject(connection.inputStream.bufferedReader().use { it.readText() })
        } finally {
            connection.disconnect()
        }
    }

    suspend fun sync(client: HealthConnectClient, selected: Set<String>): List<String> {
        check(canSync()) { "请先配对真实档案。" }
        val granted = client.permissionController.getGrantedPermissions().intersect(selected)
        require(granted.isNotEmpty()) { "尚未授予所选数据的读取权限。" }
        val token = credential()
        val end = Instant.now().truncatedTo(ChronoUnit.HOURS)
        val start = end.minus(24, ChronoUnit.HOURS)
        val window = TimeRangeFilter.between(start, end)
        val saved = mutableListOf<String>()

        suspend fun <T : Any> upload(
            metric: AggregateMetric<T>, kind: String, unit: String, label: String, value: (T) -> Long,
        ) {
            val result = client.aggregate(AggregateRequest(setOf(metric), window))
            val raw = result[metric] ?: return
            val origins = result.dataOrigins.map { it.packageName }.sorted().joinToString(",")
            val source = origins.ifEmpty { "Health Connect" }.take(150)
            val record = JSONObject().put("kind", kind).put("unit", unit).put("value", value(raw))
                .put("start", start.toString()).put("end", end.toString())
                .put("source", "health_connect").put("origin", source)
                .put("source_key", "$kind:${end.epochSecond}").put("recording_method", "unknown")
                .put("quality_note", "Health Connect 聚合 · $label")
            post(server, "/observations", record, token)
            saved.add(label)
        }
        if (readSteps in granted) upload(StepsRecord.COUNT_TOTAL, "steps", "count", "步数") { it }
        if (readSleep in granted) upload(SleepSessionRecord.SLEEP_DURATION_TOTAL,
            "sleep_min", "min", "睡眠记录时段") { it.toMinutes() }
        if (readHeart in granted) upload(HeartRateRecord.BPM_AVG,
            "heart_avg", "bpm", "心率样本均值") { it }
        return saved
    }
}
