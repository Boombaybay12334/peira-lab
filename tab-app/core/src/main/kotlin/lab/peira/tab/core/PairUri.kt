package lab.peira.tab.core

import java.net.URLDecoder
import java.util.Base64

/** peira://pair?h=ip,ip&p=4778&d=device&k=base64url key&n=laptop name */
class PairUri(
    val hosts: List<String>,
    val port: Int,
    val deviceId: String,
    val key: ByteArray,
    val name: String,
) {
    companion object {
        /** Returns null for anything that is not a complete Peira pairing code. */
        fun parse(text: String): PairUri? {
            val trimmed = text.trim()
            val prefix = "peira://pair?"
            if (!trimmed.startsWith(prefix)) return null
            return try {
                val query = trimmed.substring(prefix.length).split('&').associate { part ->
                    val key = part.substringBefore('=')
                    key to URLDecoder.decode(part.substringAfter('=', ""), "UTF-8")
                }
                val hosts = query["h"].orEmpty().split(',').map { it.trim() }.filter { it.isNotEmpty() }
                val port = query["p"]?.toIntOrNull() ?: return null
                val device = query["d"].orEmpty()
                val secret = Base64.getUrlDecoder().decode(query["k"].orEmpty())
                // the device id is sent as an HTTP header, so it must be plain printable text
                val deviceOk = device.isNotEmpty() && device.all { it in '!'..'~' }
                if (hosts.isEmpty() || port !in 1..65535 || !deviceOk || secret.size != 32) {
                    null
                } else {
                    PairUri(hosts, port, device, secret, query["n"]?.takeIf { it.isNotBlank() } ?: "your laptop")
                }
            } catch (e: IllegalArgumentException) {
                null
            }
        }
    }
}
