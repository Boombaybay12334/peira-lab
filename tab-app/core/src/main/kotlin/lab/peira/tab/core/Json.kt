package lab.peira.tab.core

/** A very small JSON reader and writer, so this module needs no library. */
object Json {
    fun write(value: Any?): String = StringBuilder().also { write(it, value) }.toString()

    private fun write(out: StringBuilder, value: Any?) {
        when (value) {
            null -> out.append("null")
            is String -> quote(out, value)
            is Boolean, is Int, is Long -> out.append(value.toString())
            is Map<*, *> -> {
                out.append('{')
                value.entries.forEachIndexed { i, entry ->
                    if (i > 0) out.append(',')
                    quote(out, entry.key.toString())
                    out.append(':')
                    write(out, entry.value)
                }
                out.append('}')
            }
            is Iterable<*> -> {
                out.append('[')
                value.forEachIndexed { i, item ->
                    if (i > 0) out.append(',')
                    write(out, item)
                }
                out.append(']')
            }
            else -> throw IllegalArgumentException("cannot write this as JSON")
        }
    }

    private fun quote(out: StringBuilder, text: String) {
        out.append('"')
        for (c in text) {
            when (c) {
                '"' -> out.append("\\\"")
                '\\' -> out.append("\\\\")
                '\n' -> out.append("\\n")
                '\r' -> out.append("\\r")
                '\t' -> out.append("\\t")
                else -> if (c < ' ') out.append("\\u%04x".format(c.code)) else out.append(c)
            }
        }
        out.append('"')
    }

    /** Objects become Map, arrays List, numbers Long or Double. Throws IllegalArgumentException. */
    fun parse(text: String): Any? {
        val reader = Reader(text)
        val value = reader.value(0)
        reader.space()
        require(reader.done()) { "text after JSON" }
        return value
    }

    fun parseObject(text: String): Map<String, Any?> {
        val value = parse(text)
        require(value is Map<*, *>) { "not a JSON object" }
        return value.entries.associate { it.key.toString() to it.value }
    }

    private class Reader(private val s: String) {
        private var i = 0

        fun done() = i >= s.length

        fun space() {
            while (i < s.length && s[i].isWhitespace()) i++
        }

        private fun next(): Char {
            require(i < s.length) { "JSON ended early" }
            return s[i++]
        }

        private fun peek(): Char {
            require(i < s.length) { "JSON ended early" }
            return s[i]
        }

        fun value(depth: Int): Any? {
            require(depth < 32) { "JSON too deep" }
            space()
            return when (peek()) {
                '{' -> obj(depth)
                '[' -> array(depth)
                '"' -> string()
                't' -> word("true", true)
                'f' -> word("false", false)
                'n' -> word("null", null)
                else -> number()
            }
        }

        private fun word(word: String, value: Any?): Any? {
            require(s.startsWith(word, i)) { "bad JSON" }
            i += word.length
            return value
        }

        private fun number(): Any {
            val start = i
            while (i < s.length && s[i] in "+-.eE0123456789") i++
            val text = s.substring(start, i)
            return text.toLongOrNull() ?: requireNotNull(text.toDoubleOrNull()) { "bad JSON number" }
        }

        private fun string(): String {
            require(next() == '"') { "expected a string" }
            val out = StringBuilder()
            while (true) {
                val c = next()
                if (c == '"') return out.toString()
                if (c != '\\') {
                    out.append(c)
                    continue
                }
                when (val e = next()) {
                    'n' -> out.append('\n')
                    'r' -> out.append('\r')
                    't' -> out.append('\t')
                    'b' -> out.append('\b')
                    'f' -> out.append('\u000c')
                    'u' -> {
                        require(i + 4 <= s.length) { "bad JSON escape" }
                        out.append(s.substring(i, i + 4).toInt(16).toChar())
                        i += 4
                    }
                    else -> out.append(e)
                }
            }
        }

        private fun obj(depth: Int): Map<String, Any?> {
            next()
            val out = LinkedHashMap<String, Any?>()
            space()
            if (peek() == '}') {
                i++
                return out
            }
            while (true) {
                space()
                val key = string()
                space()
                require(next() == ':') { "expected :" }
                out[key] = value(depth + 1)
                space()
                when (next()) {
                    ',' -> continue
                    '}' -> return out
                    else -> throw IllegalArgumentException("expected , or }")
                }
            }
        }

        private fun array(depth: Int): List<Any?> {
            next()
            val out = ArrayList<Any?>()
            space()
            if (peek() == ']') {
                i++
                return out
            }
            while (true) {
                out.add(value(depth + 1))
                space()
                when (next()) {
                    ',' -> continue
                    ']' -> return out
                    else -> throw IllegalArgumentException("expected , or ]")
                }
            }
        }
    }
}
