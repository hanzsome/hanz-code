package id.hanz.code

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.util.Log
import android.view.WindowManager
import android.webkit.ConsoleMessage
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import org.json.JSONObject

class MainActivity : Activity() {
    lateinit var web: WebView
    private lateinit var bridge: Bridge
    private var fileCb: ValueCallback<Array<Uri>>? = null
    private var pendingShare: String? = null
    private var pageLoaded = false

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(b: Bundle?) {
        super.onCreate(b)
        val bg = Color.parseColor("#0A0F1E")
        window.statusBarColor = bg
        window.navigationBarColor = bg
        window.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE)
        if (Build.VERSION.SDK_INT >= 33) {
            requestPermissions(arrayOf(android.Manifest.permission.POST_NOTIFICATIONS), 11)
        }
        if ((applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0) {
            WebView.setWebContentsDebuggingEnabled(true)
        }

        web = WebView(this)
        web.setBackgroundColor(bg)
        bridge = Bridge(this)

        val s = web.settings
        s.javaScriptEnabled = true
        s.domStorageEnabled = true
        s.allowFileAccess = false // file:///android_asset tetap boleh
        s.allowContentAccess = false
        s.setSupportZoom(false)
        s.textZoom = 100

        web.addJavascriptInterface(bridge, "HanzNative")
        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val u = request.url
                if (u.scheme == "file" || u.scheme == "about") return false
                try {
                    startActivity(Intent(Intent.ACTION_VIEW, u))
                } catch (_: Exception) {
                }
                return true
            }

            override fun onPageFinished(view: WebView, url: String) {
                pageLoaded = true
                if (pendingShare != null) web.postDelayed({ deliverShare() }, 900)
            }
        }
        web.webChromeClient = object : WebChromeClient() {
            override fun onConsoleMessage(m: ConsoleMessage): Boolean {
                Log.d("HanzWeb", m.message() + " (" + m.sourceId() + ":" + m.lineNumber() + ")")
                return true
            }

            override fun onShowFileChooser(
                view: WebView,
                callback: ValueCallback<Array<Uri>>,
                params: WebChromeClient.FileChooserParams
            ): Boolean {
                fileCb?.onReceiveValue(null)
                fileCb = callback
                return try {
                    startActivityForResult(params.createIntent(), REQ_FILE)
                    true
                } catch (e: Exception) {
                    fileCb = null
                    false
                }
            }
        }

        setContentView(web)
        web.loadUrl("file:///android_asset/index.html")
        handleIntent(intent)
    }

    /** Dipanggil dari thread mana pun (Bridge). */
    fun js(code: String) {
        runOnUiThread {
            try {
                web.evaluateJavascript(code, null)
            } catch (_: Exception) {
            }
        }
    }

    private fun handleIntent(i: Intent?) {
        if (i != null && i.action == Intent.ACTION_SEND && (i.type ?: "").startsWith("text/")) {
            val t = i.getStringExtra(Intent.EXTRA_TEXT) ?: return
            pendingShare = t
            if (pageLoaded) web.postDelayed({ deliverShare() }, 300)
        }
    }

    private fun deliverShare() {
        val t = pendingShare ?: return
        pendingShare = null
        js("window.__hn&&__hn.shared&&__hn.shared(" + JSONObject.quote(t) + ")")
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleIntent(intent)
    }

    override fun onResume() {
        super.onResume()
        js("window.__hn&&__hn.resume&&__hn.resume()")
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        js("window.__hn&&__hn.resume&&__hn.resume()")
    }

    @Suppress("DEPRECATION")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == REQ_FILE) {
            fileCb?.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(resultCode, data))
            fileCb = null
        }
    }

    @Suppress("DEPRECATION")
    override fun onBackPressed() {
        // UI web nutup sheet/drawer dulu; kalau nggak ada, app disembunyikan (agent tetap jalan di latar).
        web.evaluateJavascript("(window.__hn&&__hn.back&&__hn.back())||false") { r ->
            if (r != "true") moveTaskToBack(true)
        }
    }

    override fun onDestroy() {
        bridge.shutdown()
        try {
            web.destroy()
        } catch (_: Exception) {
        }
        super.onDestroy()
    }

    companion object {
        private const val REQ_FILE = 77
    }
}
