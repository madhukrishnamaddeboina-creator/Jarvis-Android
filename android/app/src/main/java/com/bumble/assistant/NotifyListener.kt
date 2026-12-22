package com.bumble.assistant

import android.app.Notification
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

        val prefs = Prefs(this)
        if (prefs.flag("awayMode") && Calls.isMissedCaller(this, title)) {
            prefs.addBriefing(
                JSONObject().put("time", System.currentTimeMillis()).put("who", title)
                    .put("note", "$label: ${text.take(200)}")
            )
        }
    }

    companion object {
        private val recent = ArrayDeque<String>()

        fun enabled(context: Context) =
            NotificationManagerCompat.getEnabledListenerPackages(context).contains(context.packageName)

        fun summary(): String = synchronized(recent) {
            if (recent.isEmpty()) "No new notifications."
            else "Latest notifications. " + recent.takeLast(5).joinToString(". ")
        }
    }
}
