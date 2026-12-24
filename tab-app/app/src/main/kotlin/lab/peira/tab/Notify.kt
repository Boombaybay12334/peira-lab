package lab.peira.tab

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent

/** One quiet notification, replaced each time, gone after four seconds. */
object Notify {
    private const val CHANNEL = "kept"
    private const val ID = 1

    fun createChannel(context: Context) {
        val manager = context.getSystemService(NotificationManager::class.java) ?: return
        val channel = NotificationChannel(CHANNEL, "Kept", NotificationManager.IMPORTANCE_LOW)
        channel.description = "Says where a screenshot went"
        channel.setShowBadge(false)
        manager.createNotificationChannel(channel)
    }

    /** Says once per new item that it is waiting; retries stay silent. */
    fun waiting(context: Context) {
        val prefs = Prefs(context)
        val newest = Store.get(context).pending().maxOfOrNull { it.created } ?: return
        if (newest <= prefs.announced) return
        prefs.announced = newest
        kept(context, "Kept, waiting for your laptop")
    }

    fun kept(context: Context, line: String) {
        val manager = context.getSystemService(NotificationManager::class.java) ?: return
        val open = PendingIntent.getActivity(
            context,
            0,
            Intent(context, MainActivity::class.java),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        val notification = Notification.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat)
            .setContentTitle(line)
            .setContentIntent(open)
            .setOnlyAlertOnce(true)
            .setAutoCancel(true)
            .setTimeoutAfter(4_000L)
            .build()
        manager.notify(ID, notification)
    }
}
