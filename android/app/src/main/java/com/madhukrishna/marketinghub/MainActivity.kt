package com.madhukrishna.marketinghub

import android.annotation.SuppressLint
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.webkit.MimeTypeMap
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.webkit.WebViewAssetLoader

private const val HOST = "appassets.androidplatform.net"

class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    private var fileCallback: ValueCallback<Array<Uri>>? = null

    private val picker = registerForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        fileCallback?.onReceiveValue(if (uri == null) null else arrayOf(uri))
        fileCallback = null
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        webView = findViewById(R.id.webView)
        webView.settings.javaScriptEnabled = true
        webView.settings.domStorageEnabled = true
        webView.settings.allowFileAccess = false
        // The video ad maker records its own music, which may start after a save finishes.
        webView.settings.mediaPlaybackRequiresUserGesture = false

        // Serve the bundled site from an https origin. Unknown paths return index.html
        // so routes such as /admin work.
        val loader = WebViewAssetLoader.Builder()
            .addPathHandler("/") { path -> asset(path) }
            .build()

        webView.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest) =
                loader.shouldInterceptRequest(request.url)

            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                if (request.url.host == HOST) return false
                if (request.url.scheme !in setOf("https", "http", "mailto")) return true
                try {
                    startActivity(Intent(Intent.ACTION_VIEW, request.url))
                } catch (_: Exception) {
                }
                return true
            }
        }

        // The default client also provides confirm() dialogs; this adds cover image uploads.
        webView.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(
                view: WebView,
                callback: ValueCallback<Array<Uri>>,
                params: FileChooserParams
            ): Boolean {
                fileCallback?.onReceiveValue(null)
                fileCallback = callback
                val wanted = listOf("video", "audio").firstOrNull { kind -> params.acceptTypes.any { it.startsWith(kind) } }
                picker.launch("${wanted ?: "image"}/*")
                return true
            }
        }

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (webView.canGoBack()) webView.goBack() else finish()
            }
        })

        if (savedInstanceState == null || webView.restoreState(savedInstanceState) == null) {
            webView.loadUrl(startUrl(intent))
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        if (intent.data?.scheme == "marketinghub") webView.loadUrl(startUrl(intent))
    }

    /** A password reset email link (marketinghub://reset?code=...) opens the reset page. */
    private fun startUrl(intent: Intent): String {
        val link = intent.data
        if (link?.scheme != "marketinghub") return "https://$HOST/"
        return "https://$HOST/admin/reset?" + link.encodedQuery.orEmpty()
    }

    private fun asset(path: String): WebResourceResponse {
        val wanted = path.ifEmpty { "index.html" }
        val (name, stream) = try {
            wanted to assets.open("www/$wanted")
        } catch (_: java.io.IOException) {
            "index.html" to assets.open("www/index.html")
        }
        val mime = when (val ext = name.substringAfterLast('.', "")) {
            "js" -> "text/javascript"
            else -> MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext) ?: "application/octet-stream"
        }
        return WebResourceResponse(mime, "utf-8", stream)
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        webView.saveState(outState)
    }
}
