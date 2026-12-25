package lab.peira.tab

import android.content.ContentUris
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.provider.MediaStore
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileNotFoundException
import java.io.IOException
import lab.peira.tab.core.Messages

object Sender {
    private const val BIG = 4 * 1024 * 1024

    /** Sends what is waiting. Returns false if something should be tried again later. */
    @Synchronized
    fun sendPending(context: Context): Boolean {
        val prefs = Prefs(context)
        val store = Store.get(context)
        if (!prefs.paired) return true
        val waiting = store.pending().filter { prefs.reading || it.manual }
        if (waiting.isEmpty()) return true
        val key = prefs.key() ?: return true // the app screen says to pair again
        val link = Link(context, prefs, key)
        val found = link.hello()
        if (found == null) {
            Notify.waiting(context)
            return false
        }
        var allDone = true
        for (item in waiting) {
            // paused or unpaired while we were busy
            if (!prefs.paired || (!prefs.reading && !item.manual)) break
            try {
                val picture = picture(context, item)
                val plain = Messages.plain(
                    System.currentTimeMillis(), item.uuid, item.name, item.app, item.taken,
                    item.text, picture,
                )
                val kept = Messages.kept(link.post(found.first, "/tab/keep", plain), item.uuid)
                val line = Messages.keptLine(kept)
                store.set(item.key, if (kept.placed) State.KEPT else State.TRAY, line)
                item.file?.let { File(it).delete() } // our own copy of a shared picture
                Notify.kept(context, line)
            } catch (e: FileNotFoundException) {
                // without full photo access a file can look missing when it is only hidden
                if (item.mediaId == null || Screenshots.access(context) == PhotoAccess.FULL) {
                    store.set(item.key, State.GONE)
                } else {
                    allDone = false
                }
            } catch (e: Refused) {
                if (e.code in 400..499) {
                    store.set(item.key, State.REFUSED, "Your laptop would not take this (${e.code})")
                } else {
                    allDone = false
                }
            } catch (e: SecurityException) {
                allDone = false // photo access was taken away; keep it for later
            } catch (e: IOException) {
                allDone = false
                break
            } catch (e: Exception) {
                allDone = false
            }
        }
        return allDone
    }

    private fun picture(context: Context, item: Item): ByteArray {
        val bytes = when {
            item.mediaId != null -> {
                val uri = ContentUris.withAppendedId(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, item.mediaId)
                context.contentResolver.openInputStream(uri)?.use { it.readBytes() }
                    ?: throw FileNotFoundException()
            }
            item.file != null -> File(item.file).readBytes()
            else -> return ByteArray(0)
        }
        return if (bytes.size > BIG) smaller(bytes) else bytes
    }

    private fun smaller(bytes: ByteArray): ByteArray {
        val bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.size) ?: return bytes
        val out = ByteArrayOutputStream()
        val ok = bitmap.compress(Bitmap.CompressFormat.JPEG, 90, out)
        bitmap.recycle()
        return if (ok && out.size() < bytes.size) out.toByteArray() else bytes
    }
}
