package lab.peira.tab

import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import android.provider.MediaStore
import kotlin.concurrent.thread

/** Woken by the system when the picture collection changes. It runs once, so it sets itself again. */
class ScreenshotJob : JobService() {
    override fun onStartJob(params: JobParameters): Boolean {
        val app = applicationContext
        thread {
            Screenshots.sweep(app)
            jobFinished(params, false)
            if (Prefs(app).paired) {
                schedule(app)
                // anything that arrived between the two calls above
                Screenshots.sweep(app)
            }
        }
        return true
    }

    override fun onStopJob(params: JobParameters): Boolean = true

    companion object {
        private const val ID = 1001

        fun schedule(context: Context) {
            val scheduler = context.getSystemService(JobScheduler::class.java) ?: return
            val trigger = JobInfo.TriggerContentUri(
                MediaStore.Images.Media.EXTERNAL_CONTENT_URI,
                JobInfo.TriggerContentUri.FLAG_NOTIFY_FOR_DESCENDANTS,
            )
            val job = JobInfo.Builder(ID, ComponentName(context, ScreenshotJob::class.java))
                .addTriggerContentUri(trigger)
                .setTriggerContentUpdateDelay(500L)
                .setTriggerContentMaxDelay(3_000L)
                .build()
            scheduler.schedule(job)
        }

        fun isScheduled(context: Context): Boolean =
            context.getSystemService(JobScheduler::class.java)?.getPendingJob(ID) != null

        /** Scheduling again would replace a job that is running, so only fill the gap. */
        fun ensure(context: Context) {
            if (!isScheduled(context)) schedule(context)
        }

        fun cancel(context: Context) {
            context.getSystemService(JobScheduler::class.java)?.cancel(ID)
        }
    }
}
