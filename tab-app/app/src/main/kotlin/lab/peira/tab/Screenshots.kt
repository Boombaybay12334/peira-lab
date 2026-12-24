package lab.peira.tab

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.net.ConnectivityManager
import android.os.Build
import android.provider.MediaStore
import android.util.Log
import java.time.ZoneId
import java.util.UUID
import lab.peira.tab.core.AppRules
import lab.peira.tab.core.ScreenshotName

enum class PhotoAccess { FULL, SELECTED_ONLY, NONE }

object Screenshots {
    fun access(context: Context): PhotoAccess {
        fun granted(permission: String) =
            context.checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED
        if (Build.VERSION.SDK_INT >= 33) {
            if (granted(Manifest.permission.READ_MEDIA_IMAGES)) return PhotoAccess.FULL
            if (Build.VERSION.SDK_INT >= 34 && granted(Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED)) {
                return PhotoAccess.SELECTED_ONLY
            }
            return PhotoAccess.NONE
        }
        return if (granted(Manifest.permission.READ_EXTERNAL_STORAGE)) PhotoAccess.FULL else PhotoAccess.NONE
    }

    /**
     * Looks for screenshots not seen yet and puts each in the queue or the "not sent" list.
     * Safe to call often and from several places. Call off the main thread.
     */
    @Synchronized
    fun sweep(context: Context) {
        val prefs = Prefs(context)
        if (!prefs.paired || access(context) == PhotoAccess.NONE) return
        val added = try {
            look(context, prefs)
        } catch (e: Exception) {
            Log.w("Peira", "could not look for screenshots", e)
            return
        }
        if (added > 0) {
            Store.get(context).prune()
            Work.send(context)
            val network = context.getSystemService(ConnectivityManager::class.java)?.activeNetwork
            if (network == null && prefs.reading) Notify.waiting(context)
        }
    }

    private fun look(context: Context, prefs: Prefs): Int {
        val store = Store.get(context)
        val zone = ZoneId.systemDefault()
        // A day of overlap catches files that were still being written last time.
        val since = maxOf(prefs.pairedAt / 1000 - 2, prefs.lastSeen - 86_400)
        val projection = arrayOf(
            MediaStore.Images.Media._ID,
            MediaStore.Images.Media.DISPLAY_NAME,
            MediaStore.Images.Media.DATE_ADDED,
            MediaStore.Images.Media.IS_PENDING,
        )
        val selection = "${MediaStore.Images.Media.DATE_ADDED} >= ? AND " +
            "${MediaStore.Images.Media.RELATIVE_PATH} LIKE ?"
        var newest = prefs.lastSeen
        var queued = 0
        context.contentResolver.query(
            MediaStore.Images.Media.EXTERNAL_CONTENT_URI,
            projection,
            selection,
            arrayOf(since.toString(), "%Screenshots%"),
            "${MediaStore.Images.Media.DATE_ADDED} ASC, ${MediaStore.Images.Media._ID} ASC",
        )?.use { c ->
            while (c.moveToNext()) {
                if (c.getInt(3) != 0) continue // still being written; the next change brings us back
                val id = c.getLong(0)
                val name = c.getString(1) ?: continue
                val addedSec = c.getLong(2)
                newest = maxOf(newest, addedSec)
                val parsed = ScreenshotName.parse(name)
                val takenMs = parsed.taken?.atZone(zone)?.toInstant()?.toEpochMilli()
                if (!AppRules.afterPairing(prefs.pairedAt, addedSec * 1000, takenMs)) continue
                val verdict = AppRules.judge(parsed.app, prefs.allowedApps(), prefs.sendAll || prefs.laptopSendsAll)
                val state = when {
                    !prefs.reading -> State.PAUSED
                    verdict == AppRules.Verdict.SEND -> State.PENDING
                    verdict == AppRules.Verdict.UNKNOWN_APP -> State.UNKNOWN_APP
                    else -> State.NOT_ALLOWED
                }
                val taken = parsed.taken?.let { ScreenshotName.iso(it, zone) }
                    ?: ScreenshotName.iso(addedSec * 1000, zone)
                val fresh = store.add(
                    Item(
                        key = "m:$id", mediaId = id, file = null, text = null, name = name,
                        app = parsed.app ?: "", taken = taken, uuid = UUID.randomUUID().toString(),
                        state = state, detail = "", manual = false, created = System.currentTimeMillis(),
                    ),
                )
                if (fresh && state == State.PENDING) queued++
            }
        }
        if (access(context) == PhotoAccess.FULL) prefs.lastSeen = newest
        return queued
    }
}
