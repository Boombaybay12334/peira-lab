package lab.peira.tab

import android.content.Context
import android.content.SharedPreferences
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import lab.peira.tab.core.Address
import lab.peira.tab.core.AppRules
import lab.peira.tab.core.PairUri

/** Settings, and the pairing key wrapped by a key that never leaves the Android Keystore. */
class Prefs(context: Context) {
    private val p: SharedPreferences =
        context.applicationContext.getSharedPreferences("peira", Context.MODE_PRIVATE)

    val paired: Boolean get() = p.contains("key")
    val deviceId: String get() = p.getString("device", "") ?: ""
    val hosts: List<String> get() = (p.getString("hosts", "") ?: "").split(',').filter { it.isNotEmpty() }
    val port: Int get() = p.getInt("port", 4778)
    val pairedAt: Long get() = p.getLong("pairedAt", 0L)
    var laptopName: String
        get() = p.getString("name", "your laptop") ?: "your laptop"
        set(value) = p.edit().putString("name", value).apply()

    var reading: Boolean
        get() = p.getBoolean("reading", true)
        set(value) = p.edit().putBoolean("reading", value).apply()

    var sendAll: Boolean
        get() = p.getBoolean("sendAll", false)
        set(value) = p.edit().putBoolean("sendAll", value).apply()

    var laptopSendsAll: Boolean
        get() = p.getBoolean("laptopSendsAll", false)
        set(value) = p.edit().putBoolean("laptopSendsAll", value).apply()

    var laptopApps: List<String>
        get() = p.getString("laptopApps", null)?.split('\n')?.filter { it.isNotEmpty() } ?: AppRules.DEFAULT_APPS
        set(value) = p.edit().putString("laptopApps", value.joinToString("\n")).apply()

    var extraApps: Set<String>
        get() = HashSet(p.getStringSet("extraApps", emptySet()) ?: emptySet())
        set(value) = p.edit().putStringSet("extraApps", HashSet(value)).apply()

    var lastAddress: Address?
        get() = Address.from(p.getString("last", null))
        set(value) = p.edit().putString("last", value?.toString()).apply()

    var lastAnswered: Long
        get() = p.getLong("answered", 0L)
        set(value) = p.edit().putLong("answered", value).apply()

    /** Newest DATE_ADDED (seconds) already looked at. */
    var lastSeen: Long
        get() = p.getLong("lastSeen", 0L)
        set(value) = p.edit().putLong("lastSeen", value).apply()

    /** Newest waiting item already announced, so "waiting" is said once, not at every retry. */
    var announced: Long
        get() = p.getLong("announced", 0L)
        set(value) = p.edit().putLong("announced", value).apply()

    fun allowedApps(): List<String> = laptopApps + extraApps

    fun pair(uri: PairUri) {
        val cipher = Cipher.getInstance(TRANSFORM)
        cipher.init(Cipher.ENCRYPT_MODE, wrappingKey())
        val wrapped = cipher.iv + cipher.doFinal(uri.key)
        p.edit().clear()
            .putString("key", Base64.encodeToString(wrapped, Base64.NO_WRAP))
            .putString("device", uri.deviceId)
            .putString("hosts", uri.hosts.joinToString(","))
            .putInt("port", uri.port)
            .putString("name", uri.name)
            .putLong("pairedAt", System.currentTimeMillis())
            .commit()
    }

    /** The pairing key, or null if it cannot be read any more (then pair again). */
    fun key(): ByteArray? {
        val stored = p.getString("key", null) ?: return null
        return try {
            val wrapped = Base64.decode(stored, Base64.NO_WRAP)
            val cipher = Cipher.getInstance(TRANSFORM)
            cipher.init(Cipher.DECRYPT_MODE, wrappingKey(), GCMParameterSpec(128, wrapped, 0, 12))
            cipher.doFinal(wrapped, 12, wrapped.size - 12)
        } catch (e: Exception) {
            null
        }
    }

    fun forget() {
        p.edit().clear().commit()
    }

    private fun wrappingKey(): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore")
        store.load(null)
        (store.getKey(ALIAS, null) as? SecretKey)?.let { return it }
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        generator.init(
            KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build(),
        )
        return generator.generateKey()
    }

    private companion object {
        const val ALIAS = "peira_wrap"
        const val TRANSFORM = "AES/GCM/NoPadding"
    }
}
