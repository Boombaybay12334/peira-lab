package lab.peira.tab.core

/** What goes to the laptop and what comes back. */
object Messages {
    /** The JSON header line, then the raw picture bytes. */
    fun plain(
        timeMs: Long,
        id: String,
        name: String,
        app: String,
        taken: String,
        text: String? = null,
        picture: ByteArray = ByteArray(0),
    ): ByteArray {
        val header = LinkedHashMap<String, Any?>()
        header["t"] = timeMs
        header["id"] = id
        header["name"] = name
        header["app"] = app
        header["taken"] = taken
        if (text != null) header["text"] = text
        return (Json.write(header) + "\n").toByteArray(Charsets.UTF_8) + picture
    }

    data class Hello(val name: String, val apps: List<String>, val sendAllApps: Boolean)

    data class Kept(val placed: Boolean, val title: String?, val page: Long?)

    fun hello(answer: ByteArray): Hello {
        val o = Json.parseObject(String(answer, Charsets.UTF_8).trim())
        require(o["ok"] == true) { "the laptop did not say ok" }
        return Hello(
            name = o["name"] as? String ?: "your laptop",
            apps = (o["apps"] as? List<*>)?.filterIsInstance<String>() ?: emptyList(),
            sendAllApps = o["send_all_apps"] == true,
        )
    }

    /** The answer must be about this very picture: an old one, played back by someone on the network, is not. */
    fun kept(answer: ByteArray, id: String): Kept {
        val o = Json.parseObject(String(answer, Charsets.UTF_8).trim())
        require(o["ok"] == true) { "the laptop did not say ok" }
        require(o["id"] == id) { "this answer is about something else" }
        return Kept(
            placed = o["placed"] == true,
            title = o["title"] as? String,
            page = (o["page"] as? Number)?.toLong(),
        )
    }

    fun keptLine(kept: Kept): String {
        if (!kept.placed) return "Kept, waiting in the tray"
        val title = kept.title?.takeIf { it.isNotBlank() }
        return when {
            kept.page != null && title != null -> "Kept, page ${kept.page} · $title"
            kept.page != null -> "Kept, page ${kept.page}"
            title != null -> "Kept · $title"
            else -> "Kept"
        }
    }

    fun ago(thenMs: Long, nowMs: Long): String {
        val minutes = (nowMs - thenMs).coerceAtLeast(0) / 60_000
        return when {
            minutes < 1 -> "just now"
            minutes == 1L -> "a minute ago"
            minutes < 60 -> "$minutes minutes ago"
            minutes < 120 -> "an hour ago"
            minutes < 48 * 60 -> "${minutes / 60} hours ago"
            else -> "${minutes / (24 * 60)} days ago"
        }
    }
}
