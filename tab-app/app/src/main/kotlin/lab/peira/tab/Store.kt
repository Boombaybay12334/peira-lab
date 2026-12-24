package lab.peira.tab

import android.content.ContentValues
import android.content.Context
import android.database.Cursor
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper

enum class State { PENDING, KEPT, TRAY, UNKNOWN_APP, NOT_ALLOWED, PAUSED, REFUSED, GONE }

/** One thing to keep: a screenshot (mediaId), a shared picture (file) or selected text. */
data class Item(
    val key: String,
    val mediaId: Long?,
    val file: String?,
    val text: String?,
    val name: String,
    val app: String,
    val taken: String,
    val uuid: String,
    val state: State,
    val detail: String,
    val manual: Boolean,
    val created: Long,
)

class Store private constructor(context: Context) : SQLiteOpenHelper(context, "queue.db", null, 1) {
    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL(
            "CREATE TABLE items (k TEXT PRIMARY KEY, media_id INTEGER, file TEXT, body TEXT, name TEXT NOT NULL, " +
                "app TEXT NOT NULL, taken TEXT NOT NULL, uuid TEXT NOT NULL, state TEXT NOT NULL, " +
                "detail TEXT NOT NULL, manual INTEGER NOT NULL, created INTEGER NOT NULL)",
        )
    }

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) = Unit

    /** Returns false if this key is already known. */
    fun add(item: Item): Boolean {
        val values = ContentValues().apply {
            put("k", item.key)
            put("media_id", item.mediaId)
            put("file", item.file)
            put("body", item.text)
            put("name", item.name)
            put("app", item.app)
            put("taken", item.taken)
            put("uuid", item.uuid)
            put("state", item.state.name)
            put("detail", item.detail)
            put("manual", if (item.manual) 1 else 0)
            put("created", item.created)
        }
        return writableDatabase.insertWithOnConflict("items", null, values, SQLiteDatabase.CONFLICT_IGNORE) != -1L
    }

    fun set(key: String, state: State, detail: String = "") {
        val values = ContentValues().apply {
            put("state", state.name)
            put("detail", detail)
        }
        writableDatabase.update("items", values, "k = ?", arrayOf(key))
    }

    /** The person asked for this one, so it goes even while paused. */
    fun sendNow(key: String) {
        val values = ContentValues().apply {
            put("state", State.PENDING.name)
            put("detail", "")
            put("manual", 1)
        }
        writableDatabase.update("items", values, "k = ?", arrayOf(key))
    }

    fun recent(limit: Int): List<Item> =
        read("SELECT * FROM items ORDER BY created DESC LIMIT $limit", emptyArray())

    fun pending(): List<Item> =
        read("SELECT * FROM items WHERE state = ? ORDER BY created ASC", arrayOf(State.PENDING.name))

    fun prune() {
        writableDatabase.execSQL(
            "DELETE FROM items WHERE state != 'PENDING' AND k NOT IN " +
                "(SELECT k FROM items ORDER BY created DESC LIMIT 500)",
        )
    }

    fun clear() {
        writableDatabase.delete("items", null, null)
    }

    private fun read(sql: String, args: Array<String>): List<Item> =
        readableDatabase.rawQuery(sql, args).use { c ->
            val out = ArrayList<Item>()
            while (c.moveToNext()) out.add(item(c))
            out
        }

    private fun item(c: Cursor): Item {
        fun col(name: String) = c.getColumnIndexOrThrow(name)
        fun optional(name: String): String? = if (c.isNull(col(name))) null else c.getString(col(name))
        return Item(
            key = c.getString(col("k")),
            mediaId = if (c.isNull(col("media_id"))) null else c.getLong(col("media_id")),
            file = optional("file"),
            text = optional("body"),
            name = c.getString(col("name")),
            app = c.getString(col("app")),
            taken = c.getString(col("taken")),
            uuid = c.getString(col("uuid")),
            state = State.valueOf(c.getString(col("state"))),
            detail = c.getString(col("detail")),
            manual = c.getInt(col("manual")) == 1,
            created = c.getLong(col("created")),
        )
    }

    companion object {
        @Volatile
        private var instance: Store? = null

        fun get(context: Context): Store =
            instance ?: synchronized(this) {
                instance ?: Store(context.applicationContext).also { instance = it }
            }
    }
}
