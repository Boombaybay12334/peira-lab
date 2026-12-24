package lab.peira.tab

import android.content.Context
import android.os.Build
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.OutOfQuotaPolicy
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import java.util.concurrent.TimeUnit

object Work {
    private const val SEND = "send"
    private const val SWEEP = "sweep"
    private const val SWEEP_ONCE = "sweep-once"

    /** Both ways of noticing screenshots: the content trigger and the 15 minute sweep. */
    fun watch(context: Context) {
        ScreenshotJob.ensure(context)
        WorkManager.getInstance(context).enqueueUniquePeriodicWork(
            SWEEP,
            ExistingPeriodicWorkPolicy.KEEP,
            PeriodicWorkRequestBuilder<SweepWorker>(15, TimeUnit.MINUTES).build(),
        )
    }

    fun sweepSoon(context: Context) {
        WorkManager.getInstance(context).enqueueUniqueWork(
            SWEEP_ONCE,
            ExistingWorkPolicy.REPLACE,
            OneTimeWorkRequestBuilder<SweepWorker>().build(),
        )
    }

    /** Replacing restarts the backoff; the laptop ignores a repeat of the same id. */
    fun send(context: Context) {
        val builder = OneTimeWorkRequestBuilder<SendWorker>()
            .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
            .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30L, TimeUnit.SECONDS)
        // Before Android 12, expedited work would need a foreground service.
        if (Build.VERSION.SDK_INT >= 31) {
            builder.setExpedited(OutOfQuotaPolicy.RUN_AS_NON_EXPEDITED_WORK_REQUEST)
        }
        WorkManager.getInstance(context).enqueueUniqueWork(SEND, ExistingWorkPolicy.REPLACE, builder.build())
    }

    fun stop(context: Context) {
        ScreenshotJob.cancel(context)
        val manager = WorkManager.getInstance(context)
        manager.cancelUniqueWork(SEND)
        manager.cancelUniqueWork(SWEEP)
        manager.cancelUniqueWork(SWEEP_ONCE)
    }
}

class SendWorker(context: Context, params: WorkerParameters) : Worker(context, params) {
    override fun doWork(): Result {
        val done = Sender.sendPending(applicationContext)
        return if (done) Result.success() else Result.retry()
    }
}

class SweepWorker(context: Context, params: WorkerParameters) : Worker(context, params) {
    override fun doWork(): Result {
        if (!Prefs(applicationContext).paired) return Result.success()
        ScreenshotJob.ensure(applicationContext)
        Screenshots.sweep(applicationContext)
        if (Store.get(applicationContext).pending().isNotEmpty()) Work.send(applicationContext)
        return Result.success()
    }
}
