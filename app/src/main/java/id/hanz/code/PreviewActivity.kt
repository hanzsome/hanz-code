package id.hanz.code

import android.annotation.SuppressLint
import android.app.Activity
import android.graphics.Color
import android.os.Bundle
import android.webkit.WebChromeClient
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient

/** Preview hasil karya agent (file HTML lokal atau server dev di localhost). Nggak punya akses ke Bridge. */
class PreviewActivity : Activity() {
    private var w: WebView? = null

    @SuppressLint("SetJavaScriptEnabled")
    @Suppress("DEPRECATION")
    override fun onCreate(b: Bundle?) {
        super.onCreate(b)
        window.statusBarColor = Color.parseColor("#0A0F1E")
        val v = WebView(this)
        w = v
        val s = v.settings
        s.javaScriptEnabled = true
        s.domStorageEnabled = true
        s.allowFileAccess = true
        s.allowContentAccess = true
        s.allowFileAccessFromFileURLs = true
        s.allowUniversalAccessFromFileURLs = true
        s.mediaPlaybackRequiresUserGesture = false
        s.mixedContentMode = WebSettings.MIXED_CONTENT_ALWAYS_ALLOW
        v.setBackgroundColor(Color.WHITE)
        v.webViewClient = WebViewClient()
        v.webChromeClient = WebChromeClient()
        setContentView(v)
        v.loadUrl(intent.getStringExtra("url") ?: "about:blank")
    }

    override fun onDestroy() {
        try {
            w?.destroy()
        } catch (_: Exception) {
        }
        super.onDestroy()
    }

    @Suppress("DEPRECATION")
    override fun onBackPressed() {
        val v = w
        if (v != null && v.canGoBack()) v.goBack() else finish()
    }
}
