package lab.peira.tab.core

import java.time.DateTimeException
import java.time.Instant
import java.time.LocalDateTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.temporal.ChronoUnit

/** What a screenshot's file name says, for example Screenshot_20260622-121052_Samsung Notes.jpg */
data class ScreenshotName(val taken: LocalDateTime?, val app: String?) {
    companion object {
        private val pattern = Regex(
            """^screenshot[ _-](\d{4})(\d{2})(\d{2})[ _-](\d{2})(\d{2})(\d{2})(.*)\.(?:jpe?g|png|webp|heic)$""",
            RegexOption.IGNORE_CASE,
        )

        /** Copy and edit marks some systems add at the end: (1), ~2, _1 */
        private val suffix = Regex("""(?:\s*\(\d+\)|~\d+|[_-]\d{1,3})$""")

        fun parse(fileName: String): ScreenshotName {
            val match = pattern.matchEntire(fileName.trim()) ?: return ScreenshotName(null, null)
            val g = match.groupValues
            val taken = try {
                LocalDateTime.of(g[1].toInt(), g[2].toInt(), g[3].toInt(), g[4].toInt(), g[5].toInt(), g[6].toInt())
            } catch (e: DateTimeException) {
                null
            }
            var rest = g[7]
            while (true) {
                val shorter = suffix.replace(rest, "")
                if (shorter == rest) break
                rest = shorter
            }
            val app = rest.trim(' ', '_', '-').takeIf { name -> name.any { it.isLetter() } }
            return ScreenshotName(taken, app)
        }

        fun iso(taken: LocalDateTime, zone: ZoneId): String =
            taken.atZone(zone).format(DateTimeFormatter.ISO_OFFSET_DATE_TIME)

        fun iso(epochMs: Long, zone: ZoneId): String =
            Instant.ofEpochMilli(epochMs).truncatedTo(ChronoUnit.SECONDS)
                .atZone(zone).format(DateTimeFormatter.ISO_OFFSET_DATE_TIME)
    }
}
