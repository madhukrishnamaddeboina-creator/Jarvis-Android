package com.bumble.assistant

import android.Manifest
import android.content.pm.PackageManager
import android.os.Bundle
import androidx.core.content.ContextCompat

class MainActivity : BaseActivity() {

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        open("index.html")
    }

    override fun onResume() {
        super.onResume()
        // Android only lets the microphone service start while the app is visible.
        if (Prefs(this).flag("wakeWord") &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO)
            == PackageManager.PERMISSION_GRANTED
        ) {
            WakeService.start(this)
        }
        webView.evaluateJavascript("window.__bumbleResume && window.__bumbleResume()", null)
    }
}
