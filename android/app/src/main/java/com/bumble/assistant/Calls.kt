package com.bumble.assistant

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.ContactsContract
import android.speech.tts.TextToSpeech
import android.telecom.Call
import android.telecom.CallScreeningService
import android.telephony.TelephonyManager
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import org.json.JSONObject

/** Away Mode: who called, auto-reply, and the briefing. */
object Calls {
    private fun prefs(context: Context) = Prefs(context)

    fun lastNumber(context: Context) = prefs(context).text("callNumber")

    fun contactName(context: Context, number: String): String {
        if (number.isBlank()) return "a hidden number"
        if (ContextCompat.checkSelfPermission(context, Manifest.permission.READ_CONTACTS)
            != PackageManager.PERMISSION_GRANTED
        ) return number
        val uri = Uri.withAppendedPath(ContactsContract.PhoneLookup.CONTENT_FILTER_URI, Uri.encode(number))
        context.contentResolver.query(uri, arrayOf(ContactsContract.PhoneLookup.DISPLAY_NAME), null, null, null)
            ?.use { if (it.moveToFirst()) return it.getString(0) ?: number }
        return number
    }

    fun isMissedCaller(context: Context, name: String): Boolean {
        val entries = prefs(context).briefing()
        return (0 until entries.length()).any { entries.getJSONObject(it).optString("who").equals(name, true) }
    }

    fun summary(context: Context): String {
        val entries = prefs(context).briefing()
        if (entries.length() == 0) return "Nothing new while you were away."
        val lines = (maxOf(0, entries.length() - 6) until entries.length()).map {
            val e = entries.getJSONObject(it)
            "${e.optString("who")}: ${e.optString("note")}"
        }
        return "While you were away. " + lines.joinToString(". ")
    }

    fun missed(context: Context) {
        val store = prefs(context)
        if (!store.flag("awayMode")) return
        val number = store.text("callNumber")
        val who = contactName(context, number)
        var note = "missed call"

        val digits = number.filter { it.isDigit() }
        val lastKey = "replied_$digits"
        val last = store.text(lastKey, "0").toLong()
        // One reply per number every 6 hours, and never to short codes or hidden numbers.
        if (digits.length >= 10 && System.currentTimeMillis() - last > 6 * 3_600_000L) {
            val message = store.text(
                "awayMessage",
                "I'm currently away, this is Bumble, ${store.userName}'s assistant. I'll pass your message along."
            )
            if (Actions.sendSms(context, who, number, message).startsWith("Text sent")) {
                store.put(lastKey, System.currentTimeMillis().toString())
                note = "missed call, auto-reply sent"
            }
        }
        store.addBriefing(
            JSONObject().put("time", System.currentTimeMillis()).put("who", who).put("note", note)
        )
        notify(context, "Missed call from $who", note)
    }

    private fun notify(context: Context, title: String, text: String) {
        val manager = context.getSystemService(NotificationManager::class.java)
        if (Build.VERSION.SDK_INT >= 26) {
            manager.createNotificationChannel(
                NotificationChannel("away", "Away Mode", NotificationManager.IMPORTANCE_DEFAULT)
            )
        }
        val open = PendingIntent.getActivity(
            context, 1, Intent(context, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE
        )
        try {
            manager.notify(
                title.hashCode(),
                NotificationCompat.Builder(context, "away").setSmallIcon(R.drawable.ic_launcher_foreground)
                    .setContentTitle(title).setContentText(text).setContentIntent(open).setAutoCancel(true).build()
            )
        } catch (_: SecurityException) {
        }
    }
}

/** Active once the user makes Bumble the caller ID and spam app. Never blocks a call. */
class CallScreener : CallScreeningService() {
    private var tts: TextToSpeech? = null

    override fun onScreenCall(details: Call.Details) {
        respondToCall(details, CallResponse.Builder().build())
        if (Build.VERSION.SDK_INT >= 29 && details.callDirection != Call.Details.DIRECTION_INCOMING) return
        val number = details.handle?.schemeSpecificPart.orEmpty()
        val prefs = Prefs(this)
        prefs.put("callNumber", number)
        if (prefs.flag("awayMode")) {
            val text = "${Calls.contactName(this, number)} is calling."
            tts = TextToSpeech(applicationContext) {
                if (it == TextToSpeech.SUCCESS) tts?.speak(text, TextToSpeech.QUEUE_FLUSH, null, "caller")
            }
        }
    }

    override fun onDestroy() {
        tts?.shutdown()
        super.onDestroy()
    }
}

/** Detects a call that rang and was never picked up (missed or declined). */
class CallStateReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != TelephonyManager.ACTION_PHONE_STATE_CHANGED) return
        val prefs = Prefs(context)
        when (intent.getStringExtra(TelephonyManager.EXTRA_STATE)) {
            TelephonyManager.EXTRA_STATE_RINGING -> prefs.put("ringing", true)
            TelephonyManager.EXTRA_STATE_OFFHOOK -> prefs.put("ringing", false)
            TelephonyManager.EXTRA_STATE_IDLE -> if (prefs.flag("ringing")) {
                prefs.put("ringing", false)
                Calls.missed(context)
                prefs.put("callNumber", "")
            }
        }
    }
}
