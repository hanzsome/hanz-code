package id.hanz.code

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock

/** Foreground service biar agent tetap jalan saat app di latar / layar mati. */
class AgentService : Service() {
    private var wl: PowerManager.WakeLock? = null

    override fun onBind(i: Intent?): IBinder? = null

    override fun onStartCommand(i: Intent?, flags: Int, startId: Int): Int {
        val text = i?.getStringExtra("text") ?: "Agent bekerja…"
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (nm.getNotificationChannel(CH) == null) {
            nm.createNotificationChannel(NotificationChannel(CH, "Agent berjalan", NotificationManager.IMPORTANCE_LOW))
        }
        val pi = PendingIntent.getActivity(
            this, 0,
            Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_REORDER_TO_FRONT),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
        val n = Notification.Builder(this, CH)
            .setSmallIcon(R.drawable.ic_stat)
            .setContentTitle("HANZ CODE")
            .setContentText(text)
            .setContentIntent(pi)
            .setOngoing(true)
            .build()
        startForeground(1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
        if (wl == null) {
            val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
            wl = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "hanz:agent").apply {
                setReferenceCounted(false)
                acquire(4 * 60 * 60 * 1000L)
            }
        }
        return START_NOT_STICKY
    }

    override fun onDestroy() {
        try {
            wl?.release()
        } catch (_: Exception) {
        }
        wl = null
        super.onDestroy()
    }

    companion object {
        private const val CH = "agent"
        private val handler = Handler(Looper.getMainLooper())
        @Volatile private var gen = 0
        @Volatile private var lastStart = 0L

        fun start(c: Context, text: String) {
            gen++
            lastStart = SystemClock.elapsedRealtime()
            c.startForegroundService(Intent(c, AgentService::class.java).putExtra("text", text))
        }

        /** Ditunda sedikit supaya service sempat memanggil startForeground() (kalau nggak, Android crash-in app). */
        fun stop(c: Context) {
            val g = gen
            val wait = 1500L - (SystemClock.elapsedRealtime() - lastStart)
            val act = Runnable { if (g == gen) c.stopService(Intent(c, AgentService::class.java)) }
            if (wait > 0) handler.postDelayed(act, wait) else handler.post(act)
        }
    }
}
