package lab.peira.tab

import android.app.Application

class PeiraApp : Application() {
    override fun onCreate() {
        super.onCreate()
        Notify.createChannel(this)
        if (Prefs(this).paired) Work.watch(this)
    }
}
