package lab.peira.tab

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.OpenableColumns
import android.widget.Toast
import java.io.File
import java.time.ZoneId
import java.util.UUID
import kotlin.concurrent.thread
import lab.peira.tab.core.ScreenshotName

/** Puts something the person chose to keep into the queue. */
private object Keep {
    private const val MAX_TEXT = 100_000
    private const val MAX_PICTURE = 40L * 1024 * 1024

    fun text(context: Context, text: String) {
        add(context, UUID.randomUUID().toString(), name = "", file = null, text = text.take(MAX_TEXT))
    }

    /** Copies the picture now, while we are still allowed to read it. */
    fun picture(context: Context, uri: Uri): Boolean {
        val id = UUID.randomUUID().toString()
        val copy = File(Control.spool(context), id)
        return try {
            var total = 0L
            val input = context.contentResolver.openInputStream(uri) ?: return false
            input.use { from ->
                copy.outputStream().use { to ->
                    val buffer = ByteArray(64 * 1024)
                    while (true) {
                        val n = from.read(buffer)
                        if (n < 0) break
                        total += n
                        require(total <= MAX_PICTURE) { "too big" }
                        to.write(buffer, 0, n)
                    }
                }
            }
            add(context, id, displayName(context, uri), copy.absolutePath, null)
            true
        } catch (e: Exception) {
            copy.delete()
            false
        }
    }

    private fun displayName(context: Context, uri: Uri): String = try {
        context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use {
            if (it.moveToFirst()) it.getString(0) else null
        } ?: "shared picture"
    } catch (e: Exception) {
        "shared picture"
    }

    private fun add(context: Context, id: String, name: String, file: String?, text: String?) {
        val now = System.currentTimeMillis()
        Store.get(context).add(
            Item(
                key = "s:$id", mediaId = null, file = file, text = text, name = name,
                app = ScreenshotName.parse(name).app ?: "",
                taken = ScreenshotName.iso(now, ZoneId.systemDefault()),
                uuid = id, state = State.PENDING, detail = "", manual = true, created = now,
            ),
        )
        Work.send(context)
    }
}

private fun Activity.finishWith(message: String) {
    Toast.makeText(applicationContext, message, Toast.LENGTH_SHORT).show()
    finish()
}

/** "Keep in Peira Lab" in the share sheet. */
class ShareActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (!Prefs(this).paired) {
            finishWith("Open Peira Lab and pair it with your laptop first")
            return
        }
        val pictures = pictures(intent)
        val text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString()
        val app = applicationContext
        if (pictures.isNotEmpty()) {
            thread {
                val kept = pictures.count { Keep.picture(app, it) }
                runOnUiThread {
                    finishWith(
                        when (kept) {
                            0 -> "That could not be kept"
                            pictures.size -> "Kept"
                            else -> "Kept $kept of ${pictures.size}"
                        },
                    )
                }
            }
        } else if (!text.isNullOrBlank()) {
            Keep.text(app, text)
            finishWith("Kept")
        } else {
            finishWith("There was nothing to keep")
        }
    }

    @Suppress("DEPRECATION")
    private fun pictures(intent: Intent): List<Uri> {
        if (intent.type?.startsWith("image/") != true) return emptyList()
        val uris: List<Uri> = if (intent.action == Intent.ACTION_SEND_MULTIPLE) {
            if (Build.VERSION.SDK_INT >= 33) {
                intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri::class.java).orEmpty()
            } else {
                intent.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM).orEmpty()
            }
        } else {
            val one: Uri? = if (Build.VERSION.SDK_INT >= 33) {
                intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
            } else {
                intent.getParcelableExtra<Uri>(Intent.EXTRA_STREAM)
            }
            listOfNotNull(one)
        }
        // only content shared through a provider; never a path into our own files
        return uris.filter { it.scheme == "content" }
    }
}

/** "Keep" in the menu that appears over selected text. */
class ProcessTextActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val text = intent.getCharSequenceExtra(Intent.EXTRA_PROCESS_TEXT)?.toString()
        when {
            !Prefs(this).paired -> finishWith("Open Peira Lab and pair it with your laptop first")
            text.isNullOrBlank() -> finishWith("There was nothing to keep")
            else -> {
                Keep.text(applicationContext, text)
                finishWith("Kept")
            }
        }
    }
}
