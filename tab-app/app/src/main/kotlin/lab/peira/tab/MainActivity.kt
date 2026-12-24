package lab.peira.tab

import android.Manifest
import android.app.NotificationManager
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.provider.Settings
import android.text.format.DateUtils
import android.view.View
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import com.google.android.material.switchmaterial.SwitchMaterial
import com.journeyapps.barcodescanner.ScanContract
import com.journeyapps.barcodescanner.ScanOptions
import kotlin.concurrent.thread
import lab.peira.tab.core.Messages
import lab.peira.tab.core.PairUri

class MainActivity : AppCompatActivity() {
    private val handler = Handler(Looper.getMainLooper())
    private val refresh = object : Runnable {
        override fun run() {
            render()
            handler.postDelayed(this, 3_000)
        }
    }

    private var shownApps: List<String>? = null
    private var shownRecent: List<String>? = null

    private val scan = registerForActivityResult(ScanContract()) { result ->
        val contents = result.contents
        if (contents != null) scanned(contents)
    }

    private val camera = registerForActivityResult(ActivityResultContracts.RequestPermission()) { ok ->
        if (ok) startScan() else say("The camera is needed once, to read the code on your laptop")
    }

    private val permissions = registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
        render()
        sweepInBackground()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)
        // Android 15 draws apps behind the system bars; keep our content clear of them.
        ViewCompat.setOnApplyWindowInsetsListener(findViewById<View>(R.id.root)) { view, insets ->
            val bars = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout(),
            )
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            insets
        }

        click(R.id.pair) {
            if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
                startScan()
            } else {
                camera.launch(Manifest.permission.CAMERA)
            }
        }
        click(R.id.grant) { askPermissions() }
        click(R.id.photo_settings) { openAppSettings() }
        click(R.id.battery) { openAppSettings() }
        click(R.id.check) { checkSetup() }
        click(R.id.unpair) { confirmUnpair() }

        findViewById<SwitchMaterial>(R.id.reading).setOnCheckedChangeListener { button, on ->
            if (button.isPressed) {
                val app = applicationContext
                thread {
                    Control.setReading(app, on)
                    handler.post { render() }
                }
            }
        }
        findViewById<SwitchMaterial>(R.id.send_all).setOnCheckedChangeListener { button, on ->
            if (button.isPressed) {
                Prefs(this).sendAll = on
                render()
            }
        }
    }

    override fun onResume() {
        super.onResume()
        handler.post(refresh)
        if (Prefs(this).paired) {
            Work.watch(this)
            sweepInBackground()
            helloInBackground()
        }
    }

    override fun onPause() {
        super.onPause()
        handler.removeCallbacks(refresh)
    }

    private fun click(id: Int, action: () -> Unit) {
        findViewById<View>(id).setOnClickListener { action() }
    }

    private fun say(message: String) {
        Toast.makeText(this, message, Toast.LENGTH_LONG).show()
    }

    private fun startScan() {
        val options = ScanOptions()
        options.setDesiredBarcodeFormats(ScanOptions.QR_CODE)
        options.setPrompt("Point at the code on your laptop")
        options.setBeepEnabled(false)
        options.setOrientationLocked(false)
        scan.launch(options)
    }

    private fun scanned(contents: String) {
        val uri = PairUri.parse(contents)
        if (uri == null) {
            say("That is not a Peira Lab pairing code")
            return
        }
        val app = applicationContext
        thread {
            try {
                Control.pair(app, uri)
                Prefs(app).key()?.let { Link(app, Prefs(app), it).hello() }
                handler.post {
                    render()
                    if (Screenshots.access(app) != PhotoAccess.FULL) askPermissions()
                }
            } catch (e: Exception) {
                handler.post { say("Pairing did not work. Show the code again and retry.") }
            }
        }
    }

    private fun askPermissions() {
        val wanted = when {
            Build.VERSION.SDK_INT >= 34 -> arrayOf(
                Manifest.permission.READ_MEDIA_IMAGES,
                Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED,
                Manifest.permission.POST_NOTIFICATIONS,
            )
            Build.VERSION.SDK_INT >= 33 -> arrayOf(
                Manifest.permission.READ_MEDIA_IMAGES,
                Manifest.permission.POST_NOTIFICATIONS,
            )
            else -> arrayOf(Manifest.permission.READ_EXTERNAL_STORAGE)
        }
        permissions.launch(wanted)
    }

    private fun openAppSettings() {
        try {
            startActivity(
                Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", packageName, null)),
            )
        } catch (e: ActivityNotFoundException) {
            say("Open Settings, then Apps, then Peira Lab")
        }
    }

    private fun sweepInBackground() {
        val app = applicationContext
        thread {
            Screenshots.sweep(app)
            if (Prefs(app).paired && Store.get(app).pending().isNotEmpty()) Work.send(app)
            handler.post { render() }
        }
    }

    private fun helloInBackground(after: (Boolean) -> Unit = {}) {
        val app = applicationContext
        thread {
            val prefs = Prefs(app)
            val answered = prefs.key()?.let { Link(app, prefs, it).hello() } != null
            handler.post {
                render()
                after(answered)
            }
        }
    }

    private fun batteryUnrestricted(): Boolean =
        getSystemService(PowerManager::class.java)?.isIgnoringBatteryOptimizations(packageName) == true

    private fun show(id: Int, visible: Boolean) {
        findViewById<View>(id).visibility = if (visible) View.VISIBLE else View.GONE
    }

    private fun text(id: Int, value: String) {
        findViewById<TextView>(id).text = value
    }

    private fun render() {
        val prefs = Prefs(this)
        val paired = prefs.paired
        show(R.id.welcome, !paired)
        show(R.id.main, paired)
        if (!paired) return

        text(
            R.id.laptop,
            when {
                prefs.key() == null -> "The pairing key can no longer be read. Unpair and scan the code again."
                prefs.lastAnswered == 0L -> "${prefs.laptopName} has not answered yet"
                else -> "${prefs.laptopName} answered ${Messages.ago(prefs.lastAnswered, System.currentTimeMillis())}"
            },
        )
        val reading = findViewById<SwitchMaterial>(R.id.reading)
        reading.isChecked = prefs.reading
        reading.text = if (prefs.reading) "Reading" else "Paused"
        findViewById<SwitchMaterial>(R.id.send_all).isChecked = prefs.sendAll

        val access = Screenshots.access(this)
        show(R.id.photos_box, access != PhotoAccess.FULL)
        text(
            R.id.photos_text,
            if (access == PhotoAccess.SELECTED_ONLY) {
                "You allowed only selected photos. New screenshots are not among them, so nothing can be " +
                    "kept by itself. Open the setting, choose Permissions, then Photos and videos, then Allow all."
            } else {
                "To notice a new screenshot, Peira Lab needs to see all photos. It only reads files in the " +
                    "Screenshots folder."
            },
        )
        show(R.id.battery_box, !batteryUnrestricted())

        renderApps(prefs)
        renderRecent()
    }

    private fun renderApps(prefs: Prefs) {
        val fromLaptop = prefs.laptopApps.joinToString(", ")
        val everything = if (prefs.laptopSendsAll) "\nYour laptop asks for screenshots from every app." else ""
        text(R.id.apps, fromLaptop + everything)
        val extra = prefs.extraApps.sorted()
        if (extra == shownApps) return
        shownApps = extra
        val box = findViewById<LinearLayout>(R.id.extra_apps)
        box.removeAllViews()
        for (app in extra) {
            box.addView(
                row("$app · added on this tab, tap to remove") {
                    prefs.extraApps = prefs.extraApps - app
                    render()
                },
            )
        }
    }

    private fun renderRecent() {
        val items = Store.get(this).recent(50)
        show(R.id.nothing, items.isEmpty())
        val rows = items.map { item ->
            val what = when {
                item.text != null -> "Text: " + item.text.take(60).replace('\n', ' ')
                item.app.isNotEmpty() -> item.app
                else -> item.name
            }
            val time = DateUtils.getRelativeTimeSpanString(
                item.created, System.currentTimeMillis(), DateUtils.MINUTE_IN_MILLIS,
            )
            item to "$what · $time\n${status(item)}"
        }
        val signature = rows.map { (item, label) -> "${item.key} ${item.state} $label" }
        if (signature == shownRecent) return
        shownRecent = signature
        val box = findViewById<LinearLayout>(R.id.recent)
        box.removeAllViews()
        for ((item, label) in rows) {
            box.addView(row(label) { tapped(item) })
        }
    }

    private fun status(item: Item): String = when (item.state) {
        State.PENDING ->
            if (item.manual || Prefs(this).reading) "Waiting for your laptop" else "Waiting until you switch to Reading"
        State.KEPT, State.TRAY -> item.detail
        State.UNKNOWN_APP -> "Not sent: this tab doesn't say which app it came from"
        State.NOT_ALLOWED -> "Not sent: ${item.app} is not a reading app. Tap to allow it."
        State.PAUSED -> "Not sent: taken while paused"
        State.REFUSED -> item.detail + ". Tap to try again."
        State.GONE -> "Not sent: the picture was deleted first"
    }

    private fun row(label: String, action: () -> Unit): TextView {
        val view = layoutInflater.inflate(R.layout.row, findViewById<LinearLayout>(R.id.recent), false) as TextView
        view.text = label
        view.setOnClickListener { action() }
        return view
    }

    private fun tapped(item: Item) {
        val question = when (item.state) {
            State.NOT_ALLOWED -> "Keep screenshots from ${item.app} from now on, and send this one?"
            State.UNKNOWN_APP, State.PAUSED, State.REFUSED -> "Send this one now?"
            else -> return
        }
        AlertDialog.Builder(this)
            .setMessage(question)
            .setNegativeButton("Not now", null)
            .setPositiveButton("Yes") { _, _ ->
                if (item.state == State.NOT_ALLOWED) {
                    val prefs = Prefs(this)
                    prefs.extraApps = prefs.extraApps + item.app
                }
                Store.get(this).sendNow(item.key)
                Work.send(this)
                render()
            }
            .show()
    }

    private fun confirmUnpair() {
        AlertDialog.Builder(this)
            .setMessage("Unpair this tab? Anything still waiting will not be sent. Your screenshots stay where they are.")
            .setNegativeButton("Keep pairing", null)
            .setPositiveButton("Unpair") { _, _ ->
                val app = applicationContext
                thread {
                    Control.unpair(app)
                    handler.post { render() }
                }
            }
            .show()
    }

    private fun checkSetup() {
        helloInBackground { answered ->
            if (isFinishing || isDestroyed) return@helloInBackground
            val prefs = Prefs(this)
            val notifications = getSystemService(NotificationManager::class.java)?.areNotificationsEnabled() == true
            val lines = listOf(
                line(prefs.paired, "Paired with ${prefs.laptopName}", "Scan the code on your laptop"),
                line(
                    answered,
                    "The laptop answers",
                    "The laptop does not answer. Open Peira Lab on it and use the same Wi-Fi",
                ),
                line(
                    Screenshots.access(this) == PhotoAccess.FULL,
                    "All photos can be read",
                    "Allow all photos, not only selected ones",
                ),
                line(notifications, "Notifications are on", "Turn notifications on to see \"Kept\""),
                line(
                    ScreenshotJob.isScheduled(this),
                    "Watching for new screenshots",
                    "Close this app and open it again",
                ),
                line(
                    batteryUnrestricted(),
                    "Battery is unrestricted",
                    "Set this app's battery use to Unrestricted",
                ),
            )
            val samsung = "\n\nOn a Samsung tab, also add Peira Lab to \"Never sleeping apps\" (Settings, Battery, " +
                "Background usage limits). The app cannot check that itself."
            AlertDialog.Builder(this)
                .setTitle("Check setup")
                .setMessage(lines.joinToString("\n") + samsung)
                .setPositiveButton("Close", null)
                .show()
        }
    }

    private fun line(ok: Boolean, good: String, todo: String) = if (ok) "✓ $good" else "→ $todo"
}
