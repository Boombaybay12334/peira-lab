package lab.peira.tab

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** The content trigger does not survive a restart, so set it again. */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val action = intent.action
        if (action != Intent.ACTION_BOOT_COMPLETED && action != Intent.ACTION_MY_PACKAGE_REPLACED) return
        if (Prefs(context).paired) {
            Work.watch(context)
            Work.sweepSoon(context)
        }
    }
}
