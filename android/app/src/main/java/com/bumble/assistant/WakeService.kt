package com.bumble.assistant

import android.Manifest
import android.app.KeyguardManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.media.AudioManager
import android.media.ToneGenerator
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.provider.Settings
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import org.json.JSONArray
import org.json.JSONObject
import org.vosk.Model
import org.vosk.Recognizer
import org.vosk.android.RecognitionListener
import org.vosk.android.SpeechService
import org.vosk.android.StorageService

/** Listens on the device for "Hey Jarvis". No audio leaves the phone while waiting. */
class WakeService : Service(), RecognitionListener {
    private var model: Model? = null
    private var recognizer: Recognizer? = null
    private var speech: SpeechService? = null
    private val main = Handler(Looper.getMainLooper())
    private var companion: Proactive? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            Prefs(this).put("wakeWord", false)
            stopSelf()
            return START_NOT_STICKY
        }
        try {
            createChannels(this)
            ServiceCompat.startForeground(
                this, 41, notification(),
                if (Build.VERSION.SDK_INT >= 30) ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE else 0
            )
        } catch (e: Exception) {
            // Android refuses to start the microphone from the background.
            Log.w(TAG, "cannot start: ${e.message}")
            stopSelf()
            return START_NOT_STICKY
        }
        instance = this
        if (companion == null) companion = Proactive(this).also { it.start() }
        // Started again after a settings change: listen with the new phrase list.
        if (model != null) {
            suspendListening()
            resume()
        }
        if (model == null) {
            StorageService.unpack(this, "model-wake", "model",
                { loaded ->
                    model = loaded
                    resume()
                },
                { e -> Log.e(TAG, "model failed: ${e.message}") })
        }
        return START_STICKY
    }

    private fun resume() {
        val loaded = model ?: return
        if (instance !== this || speech != null || holds.isNotEmpty()) return
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO)
            != PackageManager.PERMISSION_GRANTED
        ) return
        try {
            val phrases = mutableListOf("hey jarvis", "hey bumble")
            if (Prefs(this).flag("screenControl")) phrases += CONTROLS.flatMap { listOf("jarvis $it", "bumble $it") }
            phrases += "[unk]"
            val rec = Recognizer(loaded, 16000f, JSONArray(phrases).toString())
            recognizer = rec
            speech = SpeechService(rec, 16000f).also { it.startListening(this) }
            Log.i(TAG, "listening")
        } catch (e: Exception) {
            Log.e(TAG, "microphone failed: ${e.message}")
        }
    }

    private fun suspendListening() {
        speech?.let {
            it.stop()
            it.shutdown()
        }
        speech = null
        recognizer?.close()
        recognizer = null
    }

    private fun check(json: String?, key: String) {
        val heard = runCatching { JSONObject(json.orEmpty()).optString(key) }.getOrDefault("")
        if (speech == null) return
        // Screen commands act only on a finished phrase, so one sentence means one swipe.
        if (key == "text" && Prefs(this).flag("screenControl")) {
            val command = CONTROLS.firstOrNull { heard.trim() == "jarvis $it" || heard.trim() == "bumble $it" }
            if (command != null) {
                // Never touch the lock screen.
                if (!getSystemService(KeyguardManager::class.java).isKeyguardLocked) SendService.control(command)
                return
            }
        }
        if (!heard.contains("hey jarvis") && !heard.contains("hey bumble")) return
        suspendListening()
        wake()
        // If the HUD could not be shown, start listening again shortly.
        main.postDelayed({ resume() }, 6_000)
    }

    private fun wake() {
        runCatching { ToneGenerator(AudioManager.STREAM_MUSIC, 80) }.getOrNull()?.let { tone ->
            tone.startTone(ToneGenerator.TONE_PROP_ACK, 200)
            main.postDelayed({ tone.release() }, 400)
        }
        val power = getSystemService(PowerManager::class.java)
        power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "bumble:wake").acquire(10_000)

        val hud = Intent(this, HudActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        if (Settings.canDrawOverlays(this) && power.isInteractive) {
            startActivity(hud)
            return
        }
        // Screen off or no overlay permission: a full-screen notification wakes the phone.
        val open = PendingIntent.getActivity(
            this, 2, hud, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
        val alert = NotificationCompat.Builder(this, "wake_alert")
            .setSmallIcon(R.drawable.ic_launcher_foreground)
            .setContentTitle("JARVIS is listening")
            .setContentText("Tap to talk")
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setFullScreenIntent(open, true)
            .setContentIntent(open)
            .setTimeoutAfter(15_000)
            .setAutoCancel(true)
            .build()
        try {
            getSystemService(NotificationManager::class.java).notify(ALERT_ID, alert)
        } catch (_: SecurityException) {
        }
        if (Settings.canDrawOverlays(this)) runCatching { startActivity(hud) }
    }

    private fun notification(): Notification {
        val open = PendingIntent.getActivity(
            this, 3, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE
        )
        val stop = PendingIntent.getService(
            this, 4, Intent(this, WakeService::class.java).setAction(ACTION_STOP), PendingIntent.FLAG_IMMUTABLE
        )
        return NotificationCompat.Builder(this, "wake")
            .setSmallIcon(R.drawable.ic_launcher_foreground)
            .setContentTitle("JARVIS is waiting for \"Hey Jarvis\"")
            .setContentIntent(open)
            .setOngoing(true)
            .addAction(0, "Stop", stop)
            .build()
    }

    override fun onPartialResult(hypothesis: String?) = check(hypothesis, "partial")
    override fun onResult(hypothesis: String?) = check(hypothesis, "text")
    override fun onFinalResult(hypothesis: String?) {}
    override fun onTimeout() {}
    override fun onError(exception: Exception?) {
        Log.e(TAG, "recognition error: ${exception?.message}")
        suspendListening()
        main.postDelayed({ resume() }, 5_000)
    }

    override fun onDestroy() {
        instance = null
        companion?.stop()
        companion = null
        main.removeCallbacksAndMessages(null)
        suspendListening()
        model?.close()
        model = null
        super.onDestroy()
    }

    companion object {
        private const val TAG = "BumbleWake"
        private const val ACTION_STOP = "stop"
        private val CONTROLS = listOf("next", "previous", "like", "pause", "back", "home")
        const val ALERT_ID = 42

        private var instance: WakeService? = null
        private val holds = mutableSetOf<String>()

        /** Frees the microphone while something else needs it. Call on the main thread. */
        fun hold(who: String) {
            holds += who
            instance?.let {
                it.main.removeCallbacksAndMessages(null)
                it.suspendListening()
            }
        }

        fun release(who: String) {
            if (holds.remove(who) && holds.isEmpty()) {
                instance?.let { it.main.postDelayed({ it.resume() }, 800) }
            }
        }

        private fun createChannels(context: Context) {
            if (Build.VERSION.SDK_INT < 26) return
            val manager = context.getSystemService(NotificationManager::class.java)
            manager.createNotificationChannel(
                NotificationChannel("wake", "Wake word", NotificationManager.IMPORTANCE_LOW)
            )
            manager.createNotificationChannel(
                NotificationChannel("wake_alert", "Wake alert", NotificationManager.IMPORTANCE_HIGH)
                    .apply { setSound(null, null) }
            )
        }

        fun start(context: Context) {
            runCatching { ContextCompat.startForegroundService(context, Intent(context, WakeService::class.java)) }
        }

        fun stop(context: Context) {
            context.stopService(Intent(context, WakeService::class.java))
        }
    }
}
