package com.bumble.assistant

import android.content.Intent
import android.os.Bundle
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
    private val activity: MainActivity,
    private val webView: WebView
) {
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
                tts.language = Locale.getDefault()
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
    fun remind(id: String, what: String, atMillis: String) {
        val at = atMillis.toLongOrNull() ?: return
        activity.runOnUiThread { activity.scheduleReminder(id, what, at) }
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
            override fun onRmsChanged(rmsdB: Float) {}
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
    }

    fun destroy() {
        destroyed = true
        release()
        tts.shutdown()
    }
}
