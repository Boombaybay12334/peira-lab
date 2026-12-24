package lab.peira.tab.core

object AppRules {
    /** Used only until the laptop has answered once (the contract's default list). */
    val DEFAULT_APPS = listOf(
        "Samsung Notes", "Notes", "Chrome", "Samsung Internet", "Internet", "YouTube", "Coursera",
        "Udemy", "Kindle", "Readest", "Moon+ Reader", "Adobe Acrobat", "Drive",
    )

    enum class Verdict { SEND, UNKNOWN_APP, NOT_A_READING_APP }

    fun judge(app: String?, allowed: Collection<String>, sendAll: Boolean): Verdict {
        if (sendAll) return Verdict.SEND
        val name = app?.trim()
        if (name.isNullOrEmpty()) return Verdict.UNKNOWN_APP
        return if (allowed.any { it.trim().equals(name, ignoreCase = true) }) {
            Verdict.SEND
        } else {
            Verdict.NOT_A_READING_APP
        }
    }

    /**
     * Only screenshots taken after pairing count. File name times have whole seconds, so a little
     * slack is allowed; the time the file was added must pass too.
     */
    fun afterPairing(pairedAtMs: Long, addedMs: Long, takenMs: Long?): Boolean =
        addedMs >= pairedAtMs - 1_000 && (takenMs == null || takenMs >= pairedAtMs - 1_000)
}
