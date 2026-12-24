package lab.peira.tab

import android.annotation.SuppressLint
import android.app.PendingIntent
import android.content.Intent
import android.os.Build
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService
import kotlin.concurrent.thread

class PeiraTile : TileService() {
    override fun onStartListening() {
        super.onStartListening()
        show()
    }

    override fun onClick() {
        super.onClick()
        val prefs = Prefs(this)
        if (!prefs.paired) {
            open()
            return
        }
        val next = !prefs.reading
        show(next)
        val app = applicationContext
        thread { Control.setReading(app, next) }
    }

    private fun show(reading: Boolean? = null) {
        val tile = qsTile ?: return
        val prefs = Prefs(this)
        val on = reading ?: prefs.reading
        tile.label = getString(R.string.tile_label)
        tile.state = if (prefs.paired && on) Tile.STATE_ACTIVE else Tile.STATE_INACTIVE
        tile.subtitle = when {
            !prefs.paired -> "Not paired"
            on -> "Reading"
            else -> "Paused"
        }
        tile.updateTile()
    }

    @SuppressLint("StartActivityAndCollapseDeprecated")
    @Suppress("DEPRECATION")
    private fun open() {
        val intent = Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        if (Build.VERSION.SDK_INT >= 34) {
            startActivityAndCollapse(PendingIntent.getActivity(this, 1, intent, PendingIntent.FLAG_IMMUTABLE))
        } else {
            startActivityAndCollapse(intent)
        }
    }
}
