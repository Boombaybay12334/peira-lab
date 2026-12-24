package lab.peira.tab

import android.content.Context
import java.io.File
import lab.peira.tab.core.PairUri

/** The few actions shared by the screen and the tile. Call off the main thread. */
object Control {
    fun setReading(context: Context, on: Boolean) {
        // Sort what is already there under the old setting first, so that screenshots taken
        // while paused are never sent by surprise later.
        Screenshots.sweep(context)
        Prefs(context).reading = on
        if (on) Work.send(context)
    }

    fun pair(context: Context, uri: PairUri) {
        unpair(context)
        Prefs(context).pair(uri)
        Work.watch(context)
    }

    fun unpair(context: Context) {
        Work.stop(context)
        Prefs(context).forget()
        Store.get(context).clear()
        spool(context).listFiles()?.forEach { it.delete() }
    }

    /** Where shared pictures wait until they are sent. */
    fun spool(context: Context): File = File(context.filesDir, "spool").apply { mkdirs() }
}
