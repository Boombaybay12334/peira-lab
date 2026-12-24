package lab.peira.tab.core

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test

class EnvelopeTest {
    private fun bytes(hex: Any?): ByteArray =
        (hex as String).chunked(2).map { it.toInt(16).toByte() }.toByteArray()

    private val file: Map<String, Any?> = Json.parseObject(
        javaClass.classLoader!!.getResourceAsStream("vectors.json")!!.use { it.readBytes().toString(Charsets.UTF_8) },
    )

    private val cases = (file["cases"] as List<*>).map { it as Map<*, *> }

    @Test
    fun matchesPythonVectors() {
        val key = bytes(file["key_hex"])
        for (case in cases) {
            val aad = case["aad"] as String
            val plain = bytes(case["plaintext_hex"])
            val body = Envelope.seal(key, aad, plain, bytes(case["nonce_hex"]))
            assertArrayEquals(bytes(case["body_hex"]), body)
            assertArrayEquals(plain, Envelope.open(key, aad, body))
        }
    }

    @Test
    fun aadFollowsContract() {
        val device = file["device_id"] as String
        assertEquals(cases[0]["aad"], Envelope.requestAad(device, "/tab/keep"))
        assertEquals(cases[1]["aad"], Envelope.answerAad(device, "/tab/keep"))
    }

    @Test
    fun headerLineMatchesVector() {
        val picture = byteArrayOf(-1, -40, -1, -32, 0, 10, -128, -2, -1, -39)
        val plain = Messages.plain(
            1798200000000L, "0f8fad5b-d9cb-469f-a165-70867728950e",
            "Screenshot_20261225-214012_Samsung Notes.jpg", "Samsung Notes",
            "2026-12-25T21:40:12+05:30", picture = picture,
        )
        assertArrayEquals(bytes(cases[0]["plaintext_hex"]), plain)
    }

    @Test
    fun wrongAadIsRefused() {
        val key = ByteArray(32) { 7 }
        val body = Envelope.seal(key, "d|/tab/hello", "x".toByteArray())
        assertThrows(Exception::class.java) { Envelope.open(key, "d|/tab/keep", body) }
    }
}
