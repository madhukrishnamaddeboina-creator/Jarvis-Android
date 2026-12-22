package com.bumble.assistant

import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.app.NotificationCompat

/** Shows a reminder notification. Android may delay it by a few minutes to save battery. */
class ReminderReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent) {
        val manager = context.getSystemService(NotificationManager::class.java)
        if (Build.VERSION.SDK_INT >= 26) {
            manager.createNotificationChannel(
                NotificationChannel(CHANNEL, "Reminders", NotificationManager.IMPORTANCE_HIGH)
            )
        }
        val open = PendingIntent.getActivity(
            context, 0, Intent(context, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE
        )
        val notification = NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_launcher_foreground)
            .setContentTitle("Bumble reminder")
            .setContentText(intent.getStringExtra("what"))
            .setContentIntent(open)
            .setAutoCancel(true)
            .build()
        try {
            manager.notify(intent.getIntExtra("code", 0), notification)
        } catch (_: SecurityException) {
            // Notifications are not allowed.
        }
    }

    companion object {
        private const val CHANNEL = "reminders"

        fun schedule(context: Context, id: String, what: String, atMillis: Long) {
            val code = id.hashCode()
            val pending = PendingIntent.getBroadcast(
                context,
                code,
                Intent(context, ReminderReceiver::class.java).putExtra("what", what).putExtra("code", code),
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
            )
            context.getSystemService(AlarmManager::class.java)
                .setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, atMillis, pending)
        }
    }
}
