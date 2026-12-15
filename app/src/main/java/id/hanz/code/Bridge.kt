package id.hanz.code

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.net.Uri
import android.os.BatteryManager
import android.os.Build
import android.os.Environment
import android.os.PowerManager
import android.os.StatFs
import android.provider.Settings
import android.webkit.JavascriptInterface
import android.widget.Toast
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference

/** Sama persis dengan globToRegex di test/harness.js (sudah dites di sisi JS). */
fun globToRegex(g: String): Regex {
    val sb = StringBuilder("^")
    var i = 0
    var inBrace = false
    while (i < g.length) {
        val c = g[i]
        when {
            c == '*' -> {
                if (i + 1 < g.length && g[i + 1] == '*') {
                    i++
                    if (i + 1 < g.length && g[i + 1] == '/') {
                        i++
                        sb.append("(?:.*/)?")
                    } else {
                        sb.append(".*")
                    }
                } else {
                    sb.append("[^/]*")
                }
            }
            c == '?' -> sb.append("[^/]")
            c == '{' -> { sb.append("(?:"); inBrace = true }
            c == '}' && inBrace -> { sb.append(")"); inBrace = false }
            c == ',' && inBrace -> sb.append("|")
            ".()+|^\$\\@%".indexOf(c) >= 0 -> sb.append('\\').append(c)
            else -> sb.append(c)
        }
        i++
    }
    return Regex(sb.append("$").toString())
}

/**
 * Semua method dipanggil dari JS lewat HanzNative.call(id, method, jsonArgs).
 * Hasil dikirim balik asinkron: window.__hn.res / err / ev  (lihat util.js).
 */
class Bridge(private val a: MainActivity) {
    private val pool = Executors.newCachedThreadPool()
    private val conns = ConcurrentHashMap<String, HttpURLConnection>()
    private val procs = ConcurrentHashMap<String, Process>()
    private val skip = setOf(".git", "node_modules", ".gradle", "__pycache__", ".hanz")

    @JavascriptInterface
    fun call(id: String, method: String, args: String) {
        pool.execute {
            try {
                done(id, dispatch(id, method, JSONObject(args)))
            } catch (e: Throwable) {
                fail(id, e.message ?: e.javaClass.simpleName)
            }
        }
    }

    @JavascriptInterface
    fun cancel(id: String) {
        conns[id]?.let { c -> try { c.disconnect() } catch (_: Exception) { } }
        procs[id]?.let { p -> try { p.destroyForcibly() } catch (_: Exception) { } }
        TermuxRunner.cancel(id)
    }

    fun shutdown() {
        try { pool.shutdownNow() } catch (_: Exception) { }
    }

    private fun done(id: String, r: JSONObject) = a.js("window.__hn.res(" + JSONObject.quote(id) + "," + r.toString() + ")")
    private fun fail(id: String, m: String) = a.js("window.__hn.err(" + JSONObject.quote(id) + "," + JSONObject.quote(m) + ")")
    private fun emit(id: String, type: String, payload: String) =
        a.js("window.__hn.ev(" + JSONObject.quote(id) + "," + JSONObject.quote(type) + "," + payload + ")")

    private fun ok() = JSONObject().put("ok", true)

    private fun ui(block: () -> Unit) {
        a.runOnUiThread {
            try { block() } catch (_: Exception) { }
        }
    }

    private fun dispatch(id: String, m: String, o: JSONObject): JSONObject = when (m) {
        "env" -> env()
        "perm.status" -> permStatus()
        "perm.request" -> permRequest(o.getString("name"))
        "kv.get" -> {
            val f = kvFile(o.getString("key"))
            JSONObject().put("v", if (f.exists()) f.readText() else JSONObject.NULL)
        }
        "kv.set" -> {
            val f = kvFile(o.getString("key"))
            val tmp = File(f.path + ".tmp")
            tmp.writeText(o.getString("v"))
            if (!tmp.renameTo(f)) {
                f.writeText(o.getString("v"))
                tmp.delete()
            }
            ok()
        }
        "kv.del" -> { kvFile(o.getString("key")).delete(); ok() }
        "fs.read" -> fsRead(o)
        "fs.write" -> fsWrite(o)
        "fs.stat" -> fsStat(o)
        "fs.mkdirs" -> fsMkdirs(o)
        "fs.rm" -> fsRm(o)
        "fs.mv" -> fsMv(o)
        "fs.list" -> fsList(o)
        "fs.glob" -> fsGlob(o)
        "fs.grep" -> fsGrep(o)
        "shell.exec" -> shellExec(id, o)
        "termux.exec" -> TermuxRunner.run(a, id, o.getString("command"), o.optString("cwd", ""), o.optLong("timeout", 120L))
        "http" -> http(id, o)
        "device" -> device(o)
        "preview" -> {
            val url = o.getString("url")
            ui { a.startActivity(Intent(a, PreviewActivity::class.java).putExtra("url", url)) }
            ok()
        }
        "service.start" -> { AgentService.start(a, o.optString("text", "Agent bekerja…")); ok() }
        "service.stop" -> { AgentService.stop(a); ok() }
        else -> throw IllegalArgumentException("method tidak dikenal: $m")
    }

    /* ---------------- env & izin ---------------- */

    private fun env(): JSONObject {
        @Suppress("DEPRECATION")
        val ver = try { a.packageManager.getPackageInfo(a.packageName, 0).versionName ?: "" } catch (_: Exception) { "" }
        return JSONObject()
            .put("sdk", Build.VERSION.SDK_INT)
            .put("release", Build.VERSION.RELEASE)
            .put("model", Build.MODEL)
            .put("manufacturer", Build.MANUFACTURER)
            .put("storage", Environment.getExternalStorageDirectory().absolutePath)
            .put("filesDir", a.filesDir.absolutePath)
            .put("termuxInstalled", TermuxRunner.installed(a))
            .put("version", ver)
    }

    private fun permStatus(): JSONObject {
        val pw = a.getSystemService(Context.POWER_SERVICE) as PowerManager
        val notif = Build.VERSION.SDK_INT < 33 ||
            a.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
        return JSONObject()
            .put("storage", Environment.isExternalStorageManager())
            .put("notif", notif)
            .put("termux", TermuxRunner.permitted(a))
            .put("battery", pw.isIgnoringBatteryOptimizations(a.packageName))
    }

    private fun permRequest(name: String): JSONObject {
        val pkg = Uri.parse("package:" + a.packageName)
        ui {
            when (name) {
                "storage" -> {
                    try {
                        a.startActivity(Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION, pkg))
                    } catch (e: Exception) {
                        a.startActivity(Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION))
                    }
                }
                "notif" -> if (Build.VERSION.SDK_INT >= 33) a.requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 22)
                "termux" -> a.requestPermissions(arrayOf(TermuxRunner.PERM), 23)
                "battery" -> a.startActivity(Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, pkg))
                "appsettings" -> a.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, pkg))
                else -> { }
            }
        }
        return ok()
    }

    /* ---------------- penyimpanan kecil (pengaturan, sesi) ---------------- */

    private fun kvFile(key: String): File {
        val d = File(a.filesDir, "kv")
        d.mkdirs()
        return File(d, key.replace(Regex("[^A-Za-z0-9._-]"), "_") + ".json")
    }

    /* ---------------- file system ---------------- */

    private fun fsRead(o: JSONObject): JSONObject {
        val f = File(o.getString("path"))
        if (!f.exists()) throw IOException("File tidak ada: " + f.path)
        if (f.isDirectory) throw IOException("Ini folder: " + f.path)
        if (f.length() > 8_000_000) throw IOException("File terlalu besar (" + f.length() + " byte)")
        val bytes = f.readBytes()
        val n = minOf(bytes.size, 8000)
        for (i in 0 until n) {
            if (bytes[i].toInt() == 0) return JSONObject().put("binary", true).put("size", f.length())
        }
        return JSONObject().put("text", String(bytes, Charsets.UTF_8)).put("size", f.length()).put("mtime", f.lastModified())
    }

    private fun fsWrite(o: JSONObject): JSONObject {
        val f = File(o.getString("path"))
        f.parentFile?.mkdirs()
        val bytes = o.getString("text").toByteArray(Charsets.UTF_8)
        f.writeBytes(bytes)
        return JSONObject().put("ok", true).put("bytes", bytes.size)
    }

    private fun fsStat(o: JSONObject): JSONObject {
        val f = File(o.getString("path"))
        val exists = f.exists()
        return JSONObject()
            .put("exists", exists)
            .put("dir", f.isDirectory)
            .put("size", if (exists) f.length() else 0L)
            .put("mtime", f.lastModified())
    }

    private fun fsMkdirs(o: JSONObject): JSONObject {
        val f = File(o.getString("path"))
        if (!(f.isDirectory || f.mkdirs())) {
            throw IOException("Gagal bikin folder " + f.path + ". Sudah kasih izin 'Akses semua file'?")
        }
        return ok()
    }

    private fun fsRm(o: JSONObject): JSONObject {
        val f = File(o.getString("path"))
        val done = if (o.optBoolean("recursive", false)) f.deleteRecursively() else f.delete()
        return JSONObject().put("ok", done || !f.exists())
    }

    private fun fsMv(o: JSONObject): JSONObject {
        val src = File(o.getString("from"))
        val dst = File(o.getString("to"))
        dst.parentFile?.mkdirs()
        if (!src.renameTo(dst)) {
            src.copyRecursively(dst, true)
            src.deleteRecursively()
        }
        return ok()
    }

    private fun fsList(o: JSONObject): JSONObject {
        val root = File(o.getString("path"))
        if (!root.isDirectory) throw IOException("Bukan folder: " + root.path)
        val depth = o.optInt("depth", 1)
        val max = o.optInt("max", 400)
        val items = JSONArray()
        var truncated = false
        fun rec(dir: File, rel: String, d: Int) {
            val kids = dir.listFiles() ?: return
            val sorted = kids.sortedWith(compareBy<File>({ !it.isDirectory }, { it.name.lowercase() }))
            for (k in sorted) {
                if (items.length() >= max) { truncated = true; return }
                val r = if (rel.isEmpty()) k.name else rel + "/" + k.name
                items.put(
                    JSONObject().put("p", r).put("d", k.isDirectory)
                        .put("s", if (k.isDirectory) 0L else k.length()).put("t", k.lastModified())
                )
                if (k.isDirectory && d < depth && k.name !in skip) rec(k, r, d + 1)
            }
        }
        rec(root, "", 1)
        return JSONObject().put("items", items).put("truncated", truncated)
    }

    private fun walk(root: File, visit: (File, String) -> Boolean) {
        fun rec(dir: File, rel: String, depth: Int): Boolean {
            if (depth > 25) return true
            val kids = dir.listFiles() ?: return true
            for (f in kids) {
                val r = if (rel.isEmpty()) f.name else rel + "/" + f.name
                if (f.isDirectory) {
                    if (f.name in skip) continue
                    if (!rec(f, r, depth + 1)) return false
                } else if (!visit(f, r)) {
                    return false
                }
            }
            return true
        }
        rec(root, "", 0)
    }

    private fun fsGlob(o: JSONObject): JSONObject {
        val root = File(o.getString("root"))
        val re = globToRegex(o.getString("pattern"))
        val max = o.optInt("max", 200)
        val hits = ArrayList<Pair<String, Long>>()
        walk(root) { f, rel ->
            if (re.matches(rel)) hits.add(Pair(rel, f.lastModified()))
            true
        }
        hits.sortByDescending { it.second }
        val arr = JSONArray()
        for (h in hits.take(max)) arr.put(h.first)
        return JSONObject().put("items", arr).put("truncated", hits.size > max)
    }

    private fun fsGrep(o: JSONObject): JSONObject {
        val root = File(o.getString("root"))
        val opts: Set<RegexOption> = if (o.optBoolean("ic", false)) setOf(RegexOption.IGNORE_CASE) else emptySet()
        val re = try {
            Regex(o.getString("pattern"), opts)
        } catch (e: Exception) {
            throw IllegalArgumentException("Regex tidak valid: " + e.message)
        }
        val g = o.optString("glob", "")
        val gre = if (g.isEmpty()) null else globToRegex(if (g.contains("/")) g else "**/$g")
        val max = o.optInt("max", 100)
        val items = JSONArray()
        var truncated = false
        fun one(f: File, rel: String): Boolean {
            if (gre != null && !gre.matches(rel)) return true
            if (f.length() > 2_000_000) return true
            val bytes = try { f.readBytes() } catch (e: Exception) { return true }
            val n = minOf(bytes.size, 8000)
            for (i in 0 until n) if (bytes[i].toInt() == 0) return true
            val lines = String(bytes, Charsets.UTF_8).split("\n")
            for ((idx, line) in lines.withIndex()) {
                if (re.containsMatchIn(line)) {
                    if (items.length() >= max) { truncated = true; return false }
                    items.put(
                        JSONObject().put("p", rel).put("n", idx + 1)
                            .put("l", if (line.length > 300) line.substring(0, 300) else line)
                    )
                }
            }
            return true
        }
        if (root.isFile) one(root, root.name) else walk(root) { f, rel -> one(f, rel) }
        return JSONObject().put("items", items).put("truncated", truncated)
    }

    /* ---------------- shell Android bawaan ---------------- */

    private fun shellExec(id: String, o: JSONObject): JSONObject {
        val cmd = o.getString("command")
        val cwd = o.optString("cwd", "")
        val timeout = o.optLong("timeout", 120L)
        val pb = ProcessBuilder("/system/bin/sh", "-c", cmd)
        val dir = File(cwd)
        if (cwd.isNotEmpty() && dir.isDirectory) pb.directory(dir)
        pb.redirectErrorStream(true)
        pb.environment()["HOME"] = a.filesDir.absolutePath
        val p = pb.start()
        procs[id] = p
        val sb = StringBuffer()
        val reader = Thread {
            try {
                p.inputStream.bufferedReader().use { r ->
                    val buf = CharArray(4096)
                    while (true) {
                        val n = r.read(buf)
                        if (n < 0) break
                        if (sb.length < 400_000) sb.append(buf, 0, n)
                    }
                }
            } catch (_: Exception) { }
        }
        reader.start()
        val finished = p.waitFor(timeout, TimeUnit.SECONDS)
        if (!finished) p.destroyForcibly()
        reader.join(2000)
        procs.remove(id)
        val code = if (finished) p.exitValue() else -1
        return JSONObject().put("out", sb.toString()).put("code", code).put("timedOut", !finished)
    }

    /* ---------------- HTTP (streaming SSE) ---------------- */

    private fun http(id: String, o: JSONObject): JSONObject {
        var url = URL(o.getString("url"))
        val method = o.optString("method", "GET").uppercase()
        val stream = o.optBoolean("stream", false)
        val timeoutMs = o.optInt("timeout", 600) * 1000
        val body: String? = if (o.has("body") && !o.isNull("body")) o.getString("body") else null
        val hdrs = o.optJSONObject("headers")
        var redirects = 0
        while (true) {
            val c = url.openConnection() as HttpURLConnection
            conns[id] = c
            try {
                c.requestMethod = method
                c.connectTimeout = 30000
                c.readTimeout = timeoutMs
                c.instanceFollowRedirects = false
                c.useCaches = false
                c.setRequestProperty("Accept-Encoding", "identity")
                if (hdrs != null) {
                    val ks = hdrs.keys()
                    while (ks.hasNext()) {
                        val k = ks.next()
                        c.setRequestProperty(k, hdrs.getString(k))
                    }
                }
                if (body != null && method != "GET" && method != "HEAD") {
                    c.doOutput = true
                    c.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
                }
                val code = c.responseCode
                if (method == "GET" && redirects < 6 && (code == 301 || code == 302 || code == 303 || code == 307 || code == 308)) {
                    val loc = c.getHeaderField("Location")
                    if (loc != null) {
                        url = URL(url, loc)
                        redirects++
                        continue
                    }
                }
                val hj = JSONObject()
                for ((k, v) in c.headerFields) {
                    if (k != null) hj.put(k.lowercase(), v.joinToString(", "))
                }
                val ins = if (code >= 400) c.errorStream else c.inputStream
                if (stream) emit(id, "head", JSONObject().put("status", code).put("headers", hj).toString())
                val sb = StringBuilder()
                if (ins != null) {
                    InputStreamReader(ins, Charsets.UTF_8).use { r ->
                        val buf = CharArray(8192)
                        while (true) {
                            val n = r.read(buf)
                            if (n < 0) break
                            val s = String(buf, 0, n)
                            if (stream) emit(id, "chunk", JSONObject.quote(s))
                            else if (sb.length < 5_000_000) sb.append(s)
                        }
                    }
                }
                return JSONObject().put("status", code).put("headers", hj).put("body", sb.toString())
            } finally {
                try { c.disconnect() } catch (_: Exception) { }
                conns.remove(id)
            }
        }
    }

    /* ---------------- perangkat ---------------- */

    private fun device(o: JSONObject): JSONObject {
        val act = o.getString("action")
        return when (act) {
            "info" -> {
                val bi = a.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
                val lvl = bi?.getIntExtra(BatteryManager.EXTRA_LEVEL, -1) ?: -1
                val scale = bi?.getIntExtra(BatteryManager.EXTRA_SCALE, 100) ?: 100
                val sf = StatFs(Environment.getExternalStorageDirectory().path)
                JSONObject()
                    .put("model", Build.MODEL)
                    .put("manufacturer", Build.MANUFACTURER)
                    .put("android", Build.VERSION.RELEASE)
                    .put("sdk", Build.VERSION.SDK_INT)
                    .put("battery_percent", if (lvl >= 0 && scale > 0) lvl * 100 / scale else -1)
                    .put("storage_path", Environment.getExternalStorageDirectory().absolutePath)
                    .put("storage_free_mb", sf.availableBytes / 1048576L)
                    .put("termux_installed", TermuxRunner.installed(a))
            }
            "list_apps" -> {
                val pm = a.packageManager
                val i = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
                @Suppress("DEPRECATION")
                val list = pm.queryIntentActivities(i, 0)
                val arr = JSONArray()
                for (r in list.sortedBy { it.loadLabel(pm).toString().lowercase() }.take(300)) {
                    arr.put(JSONObject().put("name", r.loadLabel(pm).toString()).put("package", r.activityInfo.packageName))
                }
                JSONObject().put("apps", arr)
            }
            "launch_app" -> {
                val pkg = o.getString("package")
                val li = a.packageManager.getLaunchIntentForPackage(pkg)
                    ?: throw IllegalArgumentException("App tidak ketemu: $pkg")
                li.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                ui { a.startActivity(li) }
                ok()
            }
            "open_url" -> {
                val url = o.getString("url")
                ui { a.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
                ok()
            }
            "clipboard_set" -> {
                val t = o.optString("text", "")
                ui {
                    val cm = a.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                    cm.setPrimaryClip(ClipData.newPlainText("hanz", t))
                }
                ok()
            }
            "clipboard_get" -> {
                val ref = AtomicReference("")
                val latch = CountDownLatch(1)
                a.runOnUiThread {
                    try {
                        val cm = a.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                        ref.set(cm.primaryClip?.getItemAt(0)?.coerceToText(a)?.toString() ?: "")
                    } catch (_: Exception) { }
                    latch.countDown()
                }
                latch.await(3, TimeUnit.SECONDS)
                JSONObject().put("text", ref.get())
            }
            "notify" -> {
                val nm = a.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
                if (nm.getNotificationChannel("done") == null) {
                    nm.createNotificationChannel(NotificationChannel("done", "Agent selesai", NotificationManager.IMPORTANCE_DEFAULT))
                }
                val pi = PendingIntent.getActivity(
                    a, 1,
                    Intent(a, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_REORDER_TO_FRONT),
                    PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
                )
                val text = o.optString("text", "")
                val n = Notification.Builder(a, "done")
                    .setSmallIcon(R.drawable.ic_stat)
                    .setContentTitle(o.optString("title", "HANZ CODE"))
                    .setContentText(text)
                    .setStyle(Notification.BigTextStyle().bigText(text))
                    .setContentIntent(pi)
                    .setAutoCancel(true)
                    .build()
                nm.notify((System.currentTimeMillis() % 100000L).toInt(), n)
                ok()
            }
            "toast" -> {
                val t = o.optString("text", "")
                ui { Toast.makeText(a, t, Toast.LENGTH_SHORT).show() }
                ok()
            }
            "share" -> {
                val t = o.optString("text", "")
                ui {
                    val send = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, t)
                    a.startActivity(Intent.createChooser(send, null).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                }
                ok()
            }
            else -> throw IllegalArgumentException("aksi tidak dikenal: $act")
        }
    }
}
