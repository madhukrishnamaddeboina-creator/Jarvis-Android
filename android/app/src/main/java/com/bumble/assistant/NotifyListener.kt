package com.bumble.assistant

import android.app.Notification
import android.app.PendingIntent
import android.app.RemoteInput
import android.content.Intent
import android.os.Bundle
import android.content.Context
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import androidx.core.app.NotificationManagerCompat
import org.json.JSONObject

/** Keeps the latest notifications in memory, and notes messages from missed callers. */
class NotifyListener : NotificationListenerService() {

    override fun onNotificationPosted(sbn: StatusBarNotification) {
        if (sbn.packageName == packageName || sbn.isOngoing) return
        val extras = sbn.notification.extras
        val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString().orEmpty()
        val text = extras.getCharSequence(Notification.EXTRA_TEXT)?.toString().orEmpty()
        if (title.isEmpty() || text.isEmpty()) return
        val label = runCatching {
            packageManager.getApplicationLabel(packageManager.getApplicationInfo(sbn.packageName, 0)).toString()
        }.getOrDefault(sbn.packageName)

        synchronized(recent) {
            val line = "$label, $title: $text"
            if (recent.lastOrNull() == line) return
            recent.addLast(line)
            while (recent.size > 8) recent.removeFirst()
        }

        keepReply(sbn, label, extras.getCharSequence(Notification.EXTRA_CONVERSATION_TITLE)?.toString() ?: title)

        val prefs = Prefs(this)
        if (prefs.flag("awayMode") && Calls.isMissedCaller(this, title)) {
            prefs.addBriefing(
                JSONObject().put("time", System.currentTimeMillis()).put("who", title)
                    .put("note", "$label: ${text.take(200)}")
            )
        }
    }

    /** Remembers the Reply button of chat notifications, so a message can be answered by voice. */
    private fun keepReply(sbn: StatusBarNotification, app: String, who: String) {
        if (sbn.packageName !in CHAT_APPS) return
        val action = sbn.notification.actions?.firstOrNull { !it.remoteInputs.isNullOrEmpty() } ?: return
        synchronized(replies) {
            replies.removeAll { it.who == who && it.app == app }
            replies.addLast(Reply(who, app, action))
            while (replies.size > 20) replies.removeFirst()
        }
    }

    class Reply(val who: String, val app: String, private val action: Notification.Action) {
        fun send(context: Context, text: String): String = try {
            val inputs = action.remoteInputs
            val results = Bundle()
            inputs.forEach { results.putCharSequence(it.resultKey, text) }
            val intent = Intent()
            RemoteInput.addResultsToIntent(inputs, intent, results)
            action.actionIntent.send(context, 0, intent)
            "Replied to $who on $app."
        } catch (_: PendingIntent.CanceledException) {
            "That notification has expired, so I couldn't reply."
        }
    }

    companion object {
        private val CHAT_APPS = setOf(
            "com.whatsapp", "com.whatsapp.w4b", "com.instagram.android", "org.telegram.messenger",
            "com.google.android.apps.messaging", "com.facebook.orca"
        )
        private val replies = ArrayDeque<Reply>()

        /** Newest first; an exact name wins over a partial one. */
        fun find(name: String): List<Reply> = synchronized(replies) {
            val wanted = name.trim()
            if (wanted.isEmpty()) return emptyList()
            val exact = replies.filter { it.who.equals(wanted, true) }
            exact.ifEmpty { replies.filter { it.who.contains(wanted, true) } }.reversed()
        }

        private val recent = ArrayDeque<String>()

        fun enabled(context: Context) =
            NotificationManagerCompat.getEnabledListenerPackages(context).contains(context.packageName)

        fun summary(): String = synchronized(recent) {
            if (recent.isEmpty()) "No new notifications."
            else "Latest notifications. " + recent.takeLast(5).joinToString(". ")
        }
    }
}
