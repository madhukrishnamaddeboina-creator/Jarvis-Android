package com.bumble.assistant

import android.Manifest
import android.app.NotificationManager
import android.app.role.RoleManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.AudioManager
import android.media.ToneGenerator
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.PowerManager
import android.provider.Settings
import androidx.core.content.ContextCompat
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.webkit.JavascriptInterface
import android.webkit.WebView
import org.json.JSONObject
import java.util.Locale

/** Speech recognition and text-to-speech for the bundled page (see assets/www/bridge.js). */
class VoiceBridge(
    private val activity: BaseActivity,
    private val webView: WebView
) {
    private val textSettings = listOf(
        "userName", "tone", "persona", "aliases", "geminiKey", "openAiKey",
        "geminiModel", "openAiModel", "openAiUrl", "awayMessage", "style"
    )
    private val flagSettings = listOf("awayMode", "wakeWord", "screenControl", "handsFree", "companion")

    private var recognizer: SpeechRecognizer? = null
    private var ttsReady = false
    private var queued: (() -> Unit)? = null
    private var destroyed = false

    private val tts: TextToSpeech = TextToSpeech(activity.applicationContext) { status ->
        activity.runOnUiThread {
            ttsReady = status == TextToSpeech.SUCCESS
            if (ttsReady) queued?.invoke()
            queued = null
        }
    }

    init {
        tts.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
            override fun onStart(id: String) = ttsEvent(id, "start")
            override fun onDone(id: String) = ttsEvent(id, "end")
            override fun onStop(id: String, interrupted: Boolean) = ttsEvent(id, "end")

            @Deprecated("Deprecated in Java")
            override fun onError(id: String) = ttsEvent(id, "error")
        })
    }

    private fun js(code: String) = activity.runOnUiThread {
        if (!destroyed) webView.evaluateJavascript(code, null)
    }

    private fun ttsEvent(id: String, type: String) {
        js("window.__bumbleTts(${JSONObject.quote(id)}, '$type')")
    }

    private fun recEvent(type: String, data: String = "") {
        js("window.__bumbleRec('$type', ${JSONObject.quote(data)})")
    }

    @JavascriptInterface
    fun speak(id: String, text: String, rate: Float, pitch: Float) {
        activity.runOnUiThread {
            val say = {
                // A British voice; a male one when the phone has it installed.
                tts.language = Locale.UK
                runCatching {
                    tts.voices?.firstOrNull {
                        !it.isNetworkConnectionRequired &&
                            (it.name.startsWith("en-gb-x-rjs") || it.name.startsWith("en-gb-x-gbd"))
                    }?.let { tts.voice = it }
                }
                tts.setSpeechRate(rate)
                tts.setPitch(pitch)
                tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, id)
                Unit
            }
            if (ttsReady) say() else queued = say
        }
    }

    @JavascriptInterface
    fun stopSpeaking() {
        activity.runOnUiThread {
            queued = null
            tts.stop()
        }
    }

    @JavascriptInterface
    fun ask(id: String, text: String) {
        Assistant.ask(activity, text) { json ->
            js("window.__bumbleReply(${JSONObject.quote(id)}, ${JSONObject.quote(json)})")
        }
    }

    @JavascriptInterface
    fun getSettings(): String {
        val prefs = Prefs(activity)
        val out = JSONObject()
        textSettings.forEach { out.put(it, prefs.text(it)) }
        flagSettings.forEach { out.put(it, prefs.flag(it)) }
        val own = LocalBrain.ready(activity)
        val config = prefs.brain
        val cloud = if (config.geminiKey.isNotBlank()) "Gemini" else if (config.openAiKey.isNotBlank()) "ChatGPT" else ""
        out.put("ready", own || cloud.isNotEmpty())
        out.put("first", cloud.ifEmpty { "Phone AI" })
        return out.toString()
    }

    @JavascriptInterface
    fun saveSettings(json: String) {
        val data = JSONObject(json)
        val prefs = Prefs(activity)
        textSettings.forEach { if (data.has(it)) prefs.put(it, data.getString(it).trim()) }
        flagSettings.forEach { if (data.has(it)) prefs.put(it, data.getBoolean(it)) }
        if (data.has("wakeWord")) activity.runOnUiThread {
            if (!data.getBoolean("wakeWord")) WakeService.stop(activity)
            else activity.withMicPermission { granted ->
                if (!granted) return@withMicPermission
                if (Build.VERSION.SDK_INT >= 33) {
                    activity.request(listOf(Manifest.permission.POST_NOTIFICATIONS)) { WakeService.start(activity) }
                } else WakeService.start(activity)
            }
        }
    }

    private fun granted(permission: String) =
        ContextCompat.checkSelfPermission(activity, permission) == PackageManager.PERMISSION_GRANTED

    private fun groups(): Map<String, List<String>> = buildMap {
        put("mic", listOf(Manifest.permission.RECORD_AUDIO))
        put("contacts", listOf(Manifest.permission.READ_CONTACTS))
        put("phone", buildList {
            add(Manifest.permission.CALL_PHONE)
            add(Manifest.permission.READ_PHONE_STATE)
            if (Build.VERSION.SDK_INT >= 26) add(Manifest.permission.ANSWER_PHONE_CALLS)
        })
        put("sms", listOf(Manifest.permission.SEND_SMS))
        if (Build.VERSION.SDK_INT >= 33) put("notifications", listOf(Manifest.permission.POST_NOTIFICATIONS))
    }

    @JavascriptInterface
    fun permissions(): String {
        val out = JSONObject()
        groups().forEach { (name, list) -> out.put(name, list.all { granted(it) }) }
        val notifications = activity.getSystemService(NotificationManager::class.java)
        out.put("overlay", Settings.canDrawOverlays(activity))
        out.put("battery", activity.getSystemService(PowerManager::class.java)
            .isIgnoringBatteryOptimizations(activity.packageName))
        if (Build.VERSION.SDK_INT >= 34) out.put("fullscreen", notifications.canUseFullScreenIntent())
        out.put("accessibility", SendService.enabled(activity))
        out.put("listener", NotifyListener.enabled(activity))
        out.put("dnd", notifications.isNotificationPolicyAccessGranted)
        if (Build.VERSION.SDK_INT >= 29) {
            out.put("screening", activity.getSystemService(RoleManager::class.java)
                .isRoleHeld(RoleManager.ROLE_CALL_SCREENING))
        }
        return out.toString()
    }

    @JavascriptInterface
    fun grant(name: String) = activity.runOnUiThread {
        val own = Uri.parse("package:" + activity.packageName)
        fun settings(action: String, data: Uri? = null) {
            runCatching { activity.startActivity(Intent(action, data)) }
                .onFailure { openAppInfo() }
        }
        val runtime = groups()[name]
        if (runtime != null) {
            // Android stops showing the dialog after two refusals, so fall back to App info.
            activity.request(runtime) { ok -> if (!ok) openAppInfo() }
            return@runOnUiThread
        }
        when (name) {
            "overlay" -> settings(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, own)
            "battery" -> settings(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, own)
            "fullscreen" -> if (Build.VERSION.SDK_INT >= 34) {
                settings(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, own)
            }
            "accessibility" -> settings(Settings.ACTION_ACCESSIBILITY_SETTINGS)
            "listener" -> settings(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)
            "dnd" -> settings(Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS)
            "screening" -> if (Build.VERSION.SDK_INT >= 29) {
                val roles = activity.getSystemService(RoleManager::class.java)
                runCatching { activity.startRoleRequest(roles.createRequestRoleIntent(RoleManager.ROLE_CALL_SCREENING)) }
            }
            "appinfo" -> openAppInfo()
        }
    }

    private fun openAppInfo() {
        runCatching {
            activity.startActivity(
                Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + activity.packageName))
            )
        }
    }

    @JavascriptInterface
    fun brainStatus(): String = LocalBrain.status(activity).toString()

    @JavascriptInterface
    fun downloadBrain() = activity.runOnUiThread { LocalBrain.download(activity) }

    @JavascriptInterface
    fun getBriefing(): String = Prefs(activity).briefing().toString()

    @JavascriptInterface
    fun clearBriefing() = Prefs(activity).put("briefing", "[]")

    @JavascriptInterface
    fun chime() {
        activity.runOnUiThread {
            runCatching { ToneGenerator(AudioManager.STREAM_MUSIC, 70) }.getOrNull()?.let { tone ->
                tone.startTone(ToneGenerator.TONE_PROP_BEEP, 120)
                webView.postDelayed({ tone.release() }, 300)
            }
        }
    }

    @JavascriptInterface
    fun unlock() = activity.runOnUiThread { (activity as? HudActivity)?.unlock() }

    @JavascriptInterface
    fun close() = activity.runOnUiThread { (activity as? HudActivity)?.finish() }

    @JavascriptInterface
    fun remind(id: String, what: String, atMillis: String) {
        val at = atMillis.toLongOrNull() ?: return
        activity.runOnUiThread {
            if (Build.VERSION.SDK_INT >= 33) activity.request(listOf(Manifest.permission.POST_NOTIFICATIONS)) {}
            ReminderReceiver.schedule(activity, id, what, at)
        }
    }

    @JavascriptInterface
    fun startListening(lang: String) {
        activity.runOnUiThread {
            activity.withMicPermission { granted ->
                if (granted) listen(lang) else fail("not-allowed")
            }
        }
    }

    @JavascriptInterface
    fun stopListening() {
        activity.runOnUiThread { finish() }
    }

    /** Called when the app goes to the background. */
    fun pause() {
        if (recognizer != null) finish()
        tts.stop()
    }

    private fun listen(lang: String) {
        if (!SpeechRecognizer.isRecognitionAvailable(activity)) {
            fail("service-not-allowed")
            return
        }
        release()
        WakeService.hold("listen")
        val current = SpeechRecognizer.createSpeechRecognizer(activity)
        recognizer = current
        current.setRecognitionListener(object : RecognitionListener {
            // Ignore callbacks from a recognizer that has already been replaced or stopped.
            private val stale get() = recognizer !== current

            override fun onReadyForSpeech(params: Bundle?) {
                if (!stale) recEvent("start")
            }

            override fun onPartialResults(partial: Bundle?) {
                if (stale) return
                val text = firstResult(partial)
                if (text.isNotEmpty()) recEvent("interim", text)
            }

            override fun onResults(results: Bundle?) {
                if (stale) return
                val text = firstResult(results)
                if (text.isNotEmpty()) recEvent("final", text)
                finish()
            }

            override fun onError(error: Int) {
                if (stale) return
                fail(
                    when (error) {
                        SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> "not-allowed"
                        SpeechRecognizer.ERROR_NO_MATCH,
                        SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> "no-speech"
                        SpeechRecognizer.ERROR_NETWORK,
                        SpeechRecognizer.ERROR_NETWORK_TIMEOUT -> "network"
                        else -> "aborted"
                    }
                )
            }

            override fun onBeginningOfSpeech() {}
            override fun onRmsChanged(rmsdB: Float) {
                if (!stale) js("window.__bumbleLevel && window.__bumbleLevel($rmsdB)")
            }
            override fun onBufferReceived(buffer: ByteArray?) {}
            override fun onEndOfSpeech() {}
            override fun onEvent(eventType: Int, params: Bundle?) {}
        })
        current.startListening(
            Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE, lang)
                .putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
        )
    }

    private fun firstResult(bundle: Bundle?): String =
        bundle?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull().orEmpty()

    private fun fail(error: String) {
        recEvent("error", error)
        finish()
    }

    private fun finish() {
        release()
        recEvent("end")
    }

    private fun release() {
        val old = recognizer
        recognizer = null
        old?.destroy()
        if (old != null) WakeService.release("listen")
    }

    fun destroy() {
        destroyed = true
        release()
        tts.shutdown()
    }
}
