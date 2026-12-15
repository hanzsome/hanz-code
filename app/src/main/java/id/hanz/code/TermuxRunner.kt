package id.hanz.code

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import org.json.JSONObject
import java.io.IOException
import java.util.concurrent.CompletableFuture
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.ExecutionException
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException
import java.util.concurrent.atomic.AtomicInteger

/**
 * Jalanin perintah di Termux lewat intent RUN_COMMAND (butuh allow-external-apps=true di
 * ~/.termux/termux.properties + izin "Run commands in Termux environment" buat app ini).
 * Hasil (stdout/stderr/exitCode) balik lewat PendingIntent ke TermuxResultReceiver.
 */
object TermuxRunner {
    const val PERM = "com.termux.permission.RUN_COMMAND"
    private val waiters = ConcurrentHashMap<Int, CompletableFuture<Bundle?>>()
    private val byId = ConcurrentHashMap<String, CompletableFuture<Bundle?>>()
    private val counter = AtomicInteger(1000)

    @Suppress("DEPRECATION")
    fun installed(ctx: Context): Boolean = try {
        ctx.packageManager.getPackageInfo("com.termux", 0)
        true
    } catch (e: Exception) {
        false
    }

    fun permitted(ctx: Context): Boolean = ctx.checkSelfPermission(PERM) == PackageManager.PERMISSION_GRANTED

    fun cancel(id: String) {
        byId.remove(id)?.completeExceptionally(IOException("dibatalkan"))
    }

    fun deliver(rc: Int, b: Bundle?) {
        waiters.remove(rc)?.complete(b)
    }

    fun run(ctx: Context, id: String, command: String, cwd: String, timeoutSec: Long): JSONObject {
        if (!installed(ctx)) throw IOException("Termux belum terpasang")
        if (!permitted(ctx)) {
            throw IOException("Izin 'Run commands in Termux' belum diberikan (Pengaturan > Izin & akses)")
        }
        val rc = counter.incrementAndGet()
        val fut = CompletableFuture<Bundle?>()
        waiters[rc] = fut
        byId[id] = fut
        try {
            val flags = PendingIntent.FLAG_UPDATE_CURRENT or
                (if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0)
            val pi = PendingIntent.getBroadcast(
                ctx, rc, Intent(ctx, TermuxResultReceiver::class.java).putExtra("rc", rc), flags
            )
            val i = Intent("com.termux.RUN_COMMAND")
            i.setClassName("com.termux", "com.termux.app.RunCommandService")
            i.putExtra("com.termux.RUN_COMMAND_PATH", "/data/data/com.termux/files/usr/bin/bash")
            i.putExtra(
                "com.termux.RUN_COMMAND_ARGUMENTS",
                arrayOf("-c", "timeout -k 5 $timeoutSec bash -c \"\$1\"", "_", command)
            )
            if (cwd.isNotEmpty()) i.putExtra("com.termux.RUN_COMMAND_WORKDIR", cwd)
            i.putExtra("com.termux.RUN_COMMAND_BACKGROUND", true)
            i.putExtra("com.termux.RUN_COMMAND_PENDING_INTENT", pi)
            try {
                ctx.startForegroundService(i)
            } catch (e: Exception) {
                throw IOException("Gagal memanggil Termux: " + (e.message ?: e.javaClass.simpleName))
            }
            val b: Bundle? = try {
                fut.get(timeoutSec + 20, TimeUnit.SECONDS)
            } catch (e: TimeoutException) {
                throw IOException("Termux nggak merespons. Pastikan allow-external-apps=true di ~/.termux/termux.properties, lalu tutup-buka Termux.")
            } catch (e: ExecutionException) {
                throw IOException(e.cause?.message ?: "dibatalkan")
            }
            if (b == null) throw IOException("Termux nggak ngirim hasil (versi Termux terlalu lama?)")
            val has = b.containsKey("exitCode") || b.containsKey("stdout") || b.containsKey("stderr")
            if (!has) {
                val msg = b.getString("errmsg") ?: ""
                throw IOException("Termux: " + (if (msg.isNotEmpty()) msg else "hasil tidak lengkap"))
            }
            return JSONObject()
                .put("out", b.getString("stdout") ?: "")
                .put("err", b.getString("stderr") ?: "")
                .put("code", if (b.containsKey("exitCode")) b.getInt("exitCode") else 0)
        } finally {
            waiters.remove(rc)
            byId.remove(id)
        }
    }
}

class TermuxResultReceiver : BroadcastReceiver() {
    override fun onReceive(c: Context, i: Intent) {
        TermuxRunner.deliver(i.getIntExtra("rc", -1), i.getBundleExtra("result"))
    }
}
