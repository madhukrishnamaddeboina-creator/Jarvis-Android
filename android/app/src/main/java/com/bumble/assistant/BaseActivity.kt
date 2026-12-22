package com.bumble.assistant

import android.Manifest
import android.annotation.SuppressLint
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.view.View
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat

/** A bundled page with the native voice bridge, used by the main screen and the HUD. */
abstract class BaseActivity : AppCompatActivity() {
    protected lateinit var webView: WebView
    protected lateinit var bridge: VoiceBridge
    private var permissionCallback: ((Boolean) -> Unit)? = null

    private val permissionLauncher =
        registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { result ->
            permissionCallback?.invoke(result.values.all { it })
            permissionCallback = null
        }

    private val roleLauncher =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { }

    fun startRoleRequest(intent: Intent) = roleLauncher.launch(intent)

    fun request(permissions: List<String>, callback: (Boolean) -> Unit) {
        val missing = permissions.filter {
            ContextCompat.checkSelfPermission(this, it) != PackageManager.PERMISSION_GRANTED
        }
        if (missing.isEmpty()) callback(true)
        else {
            permissionCallback = callback
            permissionLauncher.launch(missing.toTypedArray())
        }
    }

    fun withMicPermission(callback: (Boolean) -> Unit) =
        request(listOf(Manifest.permission.RECORD_AUDIO), callback)

    @SuppressLint("SetJavaScriptEnabled")
    protected fun open(page: String) {
        webView = WebView(this)
        webView.setBackgroundColor(Color.parseColor("#050A0F"))
        webView.overScrollMode = View.OVER_SCROLL_NEVER
        webView.settings.javaScriptEnabled = true
        webView.settings.domStorageEnabled = true
        webView.settings.mediaPlaybackRequiresUserGesture = false
        webView.settings.setSupportZoom(false)
        webView.webViewClient = object : WebViewClient() {
            // The bridge is only for bundled pages; everything else opens outside the app.
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                if (request.url.toString().startsWith("file:///android_asset/")) return false
                openExternal(request.url)
                return true
            }
        }
        bridge = VoiceBridge(this, webView)
        webView.addJavascriptInterface(bridge, "NativeVoice")
        setContentView(webView)
        webView.loadUrl("file:///android_asset/www/$page")
    }

    private fun openExternal(url: Uri) {
        runCatching { startActivity(Intent(Intent.ACTION_VIEW, url)) }
    }

    override fun onResume() {
        super.onResume()
        if (::webView.isInitialized) webView.onResume()
    }

    override fun onPause() {
        if (::bridge.isInitialized) bridge.pause()
        if (::webView.isInitialized) webView.onPause()
        super.onPause()
    }

    override fun onDestroy() {
        if (::bridge.isInitialized) bridge.destroy()
        if (::webView.isInitialized) webView.destroy()
        super.onDestroy()
    }
}
