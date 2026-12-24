package lab.peira.tab.core

data class Address(val host: String, val port: Int) {
    fun url(path: String): String {
        val h = if (host.contains(':')) "[$host]" else host
        return "http://$h:$port$path"
    }

    override fun toString() = "$host $port"

    companion object {
        fun from(text: String?): Address? {
            if (text == null) return null
            val host = text.substringBeforeLast(' ', "")
            val port = text.substringAfterLast(' ').toIntOrNull()
            return if (host.isEmpty() || port == null || port !in 1..65535) null else Address(host, port)
        }

        /** The address that answered last goes first. */
        fun order(last: Address?, hosts: List<String>, port: Int): List<Address> =
            (listOfNotNull(last) + hosts.map { Address(it, port) }).distinct()
    }
}
