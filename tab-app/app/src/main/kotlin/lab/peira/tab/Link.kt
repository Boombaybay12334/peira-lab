package lab.peira.tab

import android.content.Context
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.net.HttpURLConnection
import java.net.Proxy
import java.net.URL
import java.util.concurrent.CountDownLatch
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import lab.peira.tab.core.Address
import lab.peira.tab.core.Envelope
import lab.peira.tab.core.Messages

/** The laptop answered with an HTTP error. */
class Refused(val code: Int) : IOException("HTTP $code")

/** The tab link: finds the laptop and speaks to it. All calls block; never use the main thread. */
class Link(private val context: Context, private val prefs: Prefs, private val key: ByteArray) {

    /** Says hello, trying every known address and then the network. Null if the laptop is not there. */
    fun hello(): Pair<Address, Messages.Hello>? {
        val known = Address.order(prefs.lastAddress, prefs.hosts, prefs.port)
        val found = firstHello(known) ?: firstHello(discover().filter { it !in known }) ?: return null
        prefs.lastAddress = found.first
        prefs.lastAnswered = System.currentTimeMillis()
        prefs.laptopName = found.second.name
        prefs.laptopApps = found.second.apps
        prefs.laptopSendsAll = found.second.sendAllApps
        return found
    }

    private fun firstHello(addresses: List<Address>): Pair<Address, Messages.Hello>? {
        for (address in addresses) {
            try {
                val plain = Messages.plain(System.currentTimeMillis(), newId(), "", "", "")
                return address to Messages.hello(post(address, "/tab/hello", plain))
            } catch (e: Exception) {
                // not there, or something else lives at that address; try the next
            }
        }
        return null
    }

    fun post(address: Address, path: String, plain: ByteArray): ByteArray {
        val body = Envelope.seal(key, Envelope.requestAad(prefs.deviceId, path), plain)
        val connection = URL(address.url(path)).openConnection(Proxy.NO_PROXY) as HttpURLConnection
        try {
            connection.connectTimeout = 3_000
            connection.readTimeout = 30_000
            connection.requestMethod = "POST"
            connection.instanceFollowRedirects = false
            connection.doOutput = true
            connection.setRequestProperty("Content-Type", "application/octet-stream")
            connection.setRequestProperty("X-Peira-Device", prefs.deviceId)
            connection.setFixedLengthStreamingMode(body.size)
            connection.outputStream.use { it.write(body) }
            val code = connection.responseCode
            if (code != 200) throw Refused(code)
            val answer = connection.inputStream.use { input ->
                val out = ByteArrayOutputStream()
                val buffer = ByteArray(4096)
                while (true) {
                    val n = input.read(buffer)
                    if (n < 0) break
                    out.write(buffer, 0, n)
                    if (out.size() > 65_536) throw IOException("answer too long")
                }
                out.toByteArray()
            }
            return Envelope.open(key, Envelope.answerAad(prefs.deviceId, path), answer)
        } finally {
            connection.disconnect()
        }
    }

    /** Looks for _peira._tcp services whose TXT record d is this pairing's device id. */
    @Suppress("DEPRECATION")
    private fun discover(): List<Address> {
        val nsd = context.getSystemService(NsdManager::class.java) ?: return emptyList()
        val seen = LinkedBlockingQueue<NsdServiceInfo>()
        val listener = object : NsdManager.DiscoveryListener {
            override fun onDiscoveryStarted(serviceType: String) = Unit
            override fun onDiscoveryStopped(serviceType: String) = Unit
            override fun onStartDiscoveryFailed(serviceType: String, errorCode: Int) = Unit
            override fun onStopDiscoveryFailed(serviceType: String, errorCode: Int) = Unit
            override fun onServiceLost(serviceInfo: NsdServiceInfo) = Unit
            override fun onServiceFound(serviceInfo: NsdServiceInfo) {
                seen.offer(serviceInfo)
            }
        }
        try {
            nsd.discoverServices("_peira._tcp", NsdManager.PROTOCOL_DNS_SD, listener)
        } catch (e: RuntimeException) {
            return emptyList()
        }
        val out = ArrayList<Address>()
        try {
            val end = System.currentTimeMillis() + 5_000
            while (out.isEmpty()) {
                val left = end - System.currentTimeMillis()
                if (left <= 0) break
                val service = seen.poll(left, TimeUnit.MILLISECONDS) ?: break
                resolve(nsd, service)?.let { out.add(it) }
            }
        } catch (e: InterruptedException) {
            Thread.currentThread().interrupt()
        } finally {
            try {
                nsd.stopServiceDiscovery(listener)
            } catch (e: IllegalArgumentException) {
                // it never started
            }
        }
        return out
    }

    @Suppress("DEPRECATION")
    private fun resolve(nsd: NsdManager, service: NsdServiceInfo): Address? {
        val latch = CountDownLatch(1)
        var result: Address? = null
        nsd.resolveService(
            service,
            object : NsdManager.ResolveListener {
                override fun onResolveFailed(serviceInfo: NsdServiceInfo, errorCode: Int) {
                    latch.countDown()
                }

                override fun onServiceResolved(serviceInfo: NsdServiceInfo) {
                    val device = serviceInfo.attributes["d"]?.let { String(it, Charsets.UTF_8) }
                    val host = serviceInfo.host?.hostAddress
                    if (device == prefs.deviceId && host != null) result = Address(host, serviceInfo.port)
                    latch.countDown()
                }
            },
        )
        latch.await(3, TimeUnit.SECONDS)
        return result
    }

    companion object {
        fun newId(): String = java.util.UUID.randomUUID().toString()
    }
}
