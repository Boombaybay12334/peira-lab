package lab.peira.tab.core

import java.security.SecureRandom
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

/** Every body on the tab link is nonce(12) then AES-256-GCM ciphertext and tag. */
object Envelope {
    const val NONCE_BYTES = 12
    private const val TAG_BITS = 128
    private val random = SecureRandom()

    fun requestAad(deviceId: String, path: String) = "$deviceId|$path"

    fun answerAad(deviceId: String, path: String) = "$deviceId|$path|answer"

    fun newNonce(): ByteArray = ByteArray(NONCE_BYTES).also { random.nextBytes(it) }

    /** The nonce is a parameter only so tests can use a fixed one. */
    fun seal(key: ByteArray, aad: String, plain: ByteArray, nonce: ByteArray = newNonce()): ByteArray {
        require(key.size == 32) { "the key must be 32 bytes" }
        require(nonce.size == NONCE_BYTES) { "the nonce must be 12 bytes" }
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, SecretKeySpec(key, "AES"), GCMParameterSpec(TAG_BITS, nonce))
        cipher.updateAAD(aad.toByteArray(Charsets.UTF_8))
        return nonce + cipher.doFinal(plain)
    }

    /** Throws if the body was made with another key or other additional data, or was changed. */
    fun open(key: ByteArray, aad: String, body: ByteArray): ByteArray {
        require(key.size == 32) { "the key must be 32 bytes" }
        require(body.size >= NONCE_BYTES + TAG_BITS / 8) { "the body is too short" }
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        val spec = GCMParameterSpec(TAG_BITS, body, 0, NONCE_BYTES)
        cipher.init(Cipher.DECRYPT_MODE, SecretKeySpec(key, "AES"), spec)
        cipher.updateAAD(aad.toByteArray(Charsets.UTF_8))
        return cipher.doFinal(body, NONCE_BYTES, body.size - NONCE_BYTES)
    }
}
