package lab.peira.tab.core

import java.time.LocalDateTime
import java.time.ZoneId
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class LogicTest {
    private val when1 = LocalDateTime.of(2026, 6, 22, 12, 10, 52)

    @Test
    fun samsungNames() {
        for (name in listOf(
            "Screenshot_20260622-121052_Samsung Notes.jpg",
            "Screenshot_20260622_121052_Samsung Notes.jpg",
            "Screenshot_20260622_121052_Samsung Notes(1).png",
            "Screenshot_20260622-121052_Samsung Notes_1.jpg",
            "Screenshot_20260622-121052_Samsung Notes~2.jpg",
        )) {
            assertEquals(name, ScreenshotName(when1, "Samsung Notes"), ScreenshotName.parse(name))
        }
        assertEquals("Moon+ Reader", ScreenshotName.parse("Screenshot_20260622-121052_Moon+ Reader.jpg").app)
    }

    @Test
    fun namesWithoutAnApp() {
        assertEquals(ScreenshotName(when1, null), ScreenshotName.parse("Screenshot_20260622-121052.png"))
        assertEquals(ScreenshotName(when1, null), ScreenshotName.parse("Screenshot_20260622_121052(0).png"))
        assertEquals(ScreenshotName(when1, null), ScreenshotName.parse("Screenshot_20260622-121052~2.png"))
        assertEquals(ScreenshotName(null, null), ScreenshotName.parse("IMG_1234.jpg"))
        assertNull(ScreenshotName.parse("Screenshot_20261399-121052_Chrome.jpg").taken)
    }

    @Test
    fun isoTime() {
        assertEquals("2026-06-22T12:10:52+05:30", ScreenshotName.iso(when1, ZoneId.of("Asia/Kolkata")))
    }

    @Test
    fun appRules() {
        val allowed = listOf("Chrome")
        assertEquals(AppRules.Verdict.SEND, AppRules.judge(" chrome ", allowed, false))
        assertEquals(AppRules.Verdict.NOT_A_READING_APP, AppRules.judge("WhatsApp", allowed, false))
        assertEquals(AppRules.Verdict.UNKNOWN_APP, AppRules.judge(null, allowed, false))
        assertEquals(AppRules.Verdict.SEND, AppRules.judge(null, allowed, true))
        assertTrue(AppRules.afterPairing(10_000, 12_000, 11_000))
        assertFalse(AppRules.afterPairing(10_000, 12_000, 5_000))
        assertFalse(AppRules.afterPairing(10_000, 5_000, null))
    }

    @Test
    fun addresses() {
        val order = Address.order(Address("b", 4778), listOf("a", "b"), 4778)
        assertEquals(listOf("b", "a"), order.map { it.host })
        assertEquals(Address("10.0.0.2", 4778), Address.from(Address("10.0.0.2", 4778).toString()))
        assertNull(Address.from("nonsense"))
        assertEquals("http://[fe80::1]:4778/tab/hello", Address("fe80::1", 4778).url("/tab/hello"))
    }

    @Test
    fun pairUri() {
        val key = "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8"
        val pair = PairUri.parse("peira://pair?h=192.168.1.5,10.0.0.2&p=4778&d=abc123&k=$key&n=cachyos%20box")!!
        assertEquals(listOf("192.168.1.5", "10.0.0.2"), pair.hosts)
        assertEquals(4778, pair.port)
        assertEquals("abc123", pair.deviceId)
        assertEquals(31, pair.key[31].toInt())
        assertEquals("cachyos box", pair.name)
        assertNull(PairUri.parse("https://example.org"))
        assertNull(PairUri.parse("peira://pair?h=1.2.3.4&p=4778&d=abc&k=short&n=x"))
        assertNull(PairUri.parse("peira://pair?h=1.2.3.4&p=4778&d=abc&k=%%%&n=x"))
    }

    @Test
    fun replies() {
        val kept = Messages.kept("""{"ok":true,"id":"x","placed":true,"title":"Dive into Deep Learning","page":281}""".toByteArray(), "x")
        assertEquals("Kept, page 281 · Dive into Deep Learning", Messages.keptLine(kept))
        val tray = Messages.kept("""{"ok":true,"id":"x","placed":false}""".toByteArray(), "x")
        org.junit.Assert.assertThrows(Exception::class.java) { Messages.kept("""{"ok":true,"id":"older","placed":true}""".toByteArray(), "x") }
        assertEquals("Kept, waiting in the tray", Messages.keptLine(tray))
        val hello = Messages.hello("""{"ok":true,"name":"cachyos","apps":["Chrome"],"send_all_apps":false}""".toByteArray())
        assertEquals(Messages.Hello("cachyos", listOf("Chrome"), false), hello)
        assertEquals("5 minutes ago", Messages.ago(0, 5 * 60_000))
    }

    @Test
    fun jsonEscapes() {
        val text = "a \"quote\"\n\\ tab\t é \u0001"
        assertEquals(text, Json.parseObject(Json.write(mapOf("text" to text)))["text"])
    }
}
