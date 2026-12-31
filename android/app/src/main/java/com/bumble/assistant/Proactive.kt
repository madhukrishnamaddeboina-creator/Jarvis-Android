package com.bumble.assistant

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.app.NotificationManager
import android.media.AudioManager
import android.os.BatteryManager
import android.os.Handler
import android.os.Looper
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import androidx.core.content.ContextCompat
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale

/**
 * JARVIS speaking up without being asked: a morning briefing, a low battery warning and a late
 * night nudge. Runs inside the wake word service, so it needs "Hey Jarvis" to be on.
 */
class Proactive(private val context: Context) : BroadcastReceiver() {
    private val main = Handler(Looper.getMainLooper())
    private var tts: TextToSpeech? = null

    fun start() {
        val filter = IntentFilter(Intent.ACTION_USER_PRESENT).apply { addAction(Intent.ACTION_BATTERY_LOW) }
        ContextCompat.registerReceiver(context, this, filter, ContextCompat.RECEIVER_NOT_EXPORTED)
    }

    fun stop() {
        runCatching { context.unregisterReceiver(this) }
        main.removeCallbacksAndMessages(null)
        finished()
    }

    /** Silent mode, Do Not Disturb and calls always win. */
    private fun mayTalk(): Boolean {
        val audio = context.getSystemService(AudioManager::class.java)
        val disturb = context.getSystemService(NotificationManager::class.java).currentInterruptionFilter
        return Prefs(context).flag("companion") && audio.ringerMode == AudioManager.RINGER_MODE_NORMAL &&
            audio.mode == AudioManager.MODE_NORMAL && disturb <= NotificationManager.INTERRUPTION_FILTER_ALL
    }

    override fun onReceive(received: Context, intent: Intent) {
        if (!mayTalk()) return
        val prefs = Prefs(context)
        val name = prefs.userName
        val level = context.getSystemService(BatteryManager::class.java)
            .getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY)
        if (intent.action == Intent.ACTION_BATTERY_LOW) {
            say("$name, power is down to $level percent. I suggest a charger.")
            return
        }
        // The phone was just unlocked.
        val hour = Calendar.getInstance().get(Calendar.HOUR_OF_DAY)
        val today = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date())
        if (hour in 5..11 && prefs.text("greeted") != today) {
            prefs.put("greeted", today)
            val time = SimpleDateFormat("h:mm a", Locale.US).format(Date())
            val briefing = "Good morning, $name. It's $time and power is at $level percent. ${Calls.summary(context)}"
            // With its own brain it adds a thought of its own, based on what it was told to remember.
            Assistant.muse(context) { thought -> main.post { say("$briefing $thought") } }
        } else if ((hour >= 23 || hour < 4) && prefs.text("nudged") != today) {
            prefs.put("nudged", today)
            say("It's getting late, $name. The world can wait until morning.")
        }
    }

    private fun say(text: String) {
        if (!mayTalk()) return
        finished()
        // Stop listening while talking, so it does not wake itself.
        WakeService.hold("companion")
        main.postDelayed({ finished() }, 60_000)
        tts = TextToSpeech(context.applicationContext) { status ->
            val voice = tts
            if (status != TextToSpeech.SUCCESS || voice == null) {
                main.post { finished() }
                return@TextToSpeech
            }
            voice.language = Locale.UK
            voice.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                override fun onStart(id: String) = Unit
                override fun onDone(id: String) { main.post { finished() } }

                @Deprecated("Deprecated in Java")
                override fun onError(id: String) { main.post { finished() } }
            })
            voice.speak(text, TextToSpeech.QUEUE_FLUSH, null, "companion")
        }
    }

    private fun finished() {
        val voice = tts ?: return
        tts = null
        main.removeCallbacksAndMessages(null)
        voice.shutdown()
        WakeService.release("companion")
    }
}
