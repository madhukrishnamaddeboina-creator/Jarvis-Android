package com.bumble.assistant

import org.json.JSONObject
import android.Manifest
import android.annotation.SuppressLint
import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraManager
import android.media.AudioManager
import android.os.BatteryManager
import android.provider.MediaStore
import android.view.KeyEvent
import android.net.Uri
import android.os.Build
import android.provider.AlarmClock
import android.provider.ContactsContract
import android.provider.Settings
import android.telecom.TelecomManager
import android.telephony.PhoneNumberUtils
import android.telephony.SmsManager
import android.telephony.TelephonyManager
import androidx.core.content.ContextCompat
import java.util.Locale

class Confirmation(val question: String, val run: () -> String)

class Action(
    val needsUnlock: Boolean = false,
    val confirmation: Confirmation? = null,
    val private: Boolean = false,
    /** May run on a locked phone when the owner has switched hands-free on. */
    val handsFree: Boolean = false,
    val now: () -> String = { "" }
)

/** Turns the AI's function calls into real phone actions. */
@SuppressLint("MissingPermission")
object Actions {
    private val contact = Param("contact", "string", "Contact name or alias, or a phone number")
    private val message = Param("message", "string", "The message text, written as the user")

    val tools = listOf(
        Tool("send_whatsapp", "Send a WhatsApp message to a contact.", listOf(contact, message)),
        Tool("send_sms", "Send an SMS text message to a contact.", listOf(contact, message)),
        Tool("make_call", "Phone a contact.", listOf(contact)),
        Tool("set_alarm", "Set an alarm in the clock app.", listOf(
            Param("hour", "integer", "0-23"), Param("minute", "integer", "0-59"),
            Param("label", "string", "Alarm label", false))),
        Tool("set_timer", "Start a countdown timer.", listOf(Param("seconds", "integer", "Duration in seconds"))),
        Tool("set_reminder", "Remind the user with a notification after some minutes.", listOf(
            Param("text", "string", "What to remind about"), Param("minutes", "integer", "Minutes from now"))),
        Tool("flashlight", "Turn the flashlight on or off.", listOf(Param("on", "boolean", "true for on"))),
        Tool("do_not_disturb", "Turn Do Not Disturb on or off.", listOf(Param("on", "boolean", "true for on"))),
        Tool("wifi_settings", "Open the Wi-Fi panel. Android does not let apps switch Wi-Fi directly."),
        Tool("open_app", "Open an installed app by name.", listOf(Param("name", "string", "App name"))),
        Tool("web_search", "Search the web in the browser.", listOf(Param("query", "string", "Search words"))),
        Tool("read_notifications", "Read the latest phone notifications aloud."),
        Tool("remember_contact", "Remember an alias for a contact, e.g. 'mom' is 'Lakshmi'.", listOf(
            Param("alias", "string", "Nickname"), Param("name", "string", "Name in the phone contacts"))),
        Tool("set_preference", "Remember the user's name or preferred tone.", listOf(
            Param("key", "string", "Either userName or tone"), Param("value", "string", "New value"))),
        Tool("set_away_mode", "Turn JARVIS Away Mode (auto-reply to missed calls) on or off.",
            listOf(Param("on", "boolean", "true for on"))),
        Tool("answer_call", "Answer the ringing phone call."),
        Tool("decline_call", "Decline or end the current phone call, optionally texting the caller.",
            listOf(Param("reply", "string", "Text message to send the caller", false))),
        Tool("briefing", "Summarise missed calls and messages collected while away."),
        Tool("media_control", "Control music or video that is playing.", listOf(
            Param("command", "string", "One of: play, pause, next, previous"))),
        Tool("set_volume", "Set the media volume.", listOf(Param("percent", "integer", "0-100"))),
        Tool("battery_status", "Tell the battery level."),
        Tool("navigate", "Show a place on the map.", listOf(Param("place", "string", "Place or address"))),
        Tool("open_camera", "Open the camera."),
        Tool("reply_message", "Reply to someone who recently messaged the user (WhatsApp, Instagram, Telegram, Messenger, SMS).",
            listOf(Param("name", "string", "Sender or chat name"), message)),
        Tool("open_reels", "Open Instagram Reels to watch."),
        Tool("shop_search", "Find a product or part in an online store so the user can buy it. It cannot pay or place orders.",
            listOf(Param("item", "string", "Exact product to search, including the bike or device model"),
                Param("store", "string", "amazon, flipkart or meesho", false))),
        Tool("status_report", "Give a status report: time, battery and what was missed."),
        Tool("remember_fact", "Remember something about the user for the long term.", listOf(Param("fact", "string", "The fact"))),
        Tool("recall_memory", "Say what you have been asked to remember."),
        Tool("forget_memory", "Forget remembered facts.", listOf(Param("about", "string", "Words in the fact, or 'everything'")))
    )

    private fun has(context: Context, permission: String) =
        ContextCompat.checkSelfPermission(context, permission) == PackageManager.PERMISSION_GRANTED

    private fun start(context: Context, intent: Intent): Boolean = try {
        context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        true
    } catch (_: Exception) {
        false
    }

    private fun say(text: String) = Action(now = { text })

    fun prepare(context: Context, call: ToolCall): Action {
        val app = context.applicationContext
        val prefs = Prefs(app)
        val args = call.args
        return when (call.name) {
            "send_whatsapp" -> messageAction(app, args.optString("contact"), args.optString("message"), true)
            "send_sms" -> messageAction(app, args.optString("contact"), args.optString("message"), false)
            "make_call" -> withContact(app, args.optString("contact")) { name, number ->
                Action(needsUnlock = true, handsFree = true, confirmation = Confirmation("Call $name?") {
                    val kind = if (has(app, Manifest.permission.CALL_PHONE)) Intent.ACTION_CALL else Intent.ACTION_DIAL
                    if (start(context, Intent(kind, Uri.fromParts("tel", number, null)))) "Calling $name."
                    else "I couldn't open the dialer."
                })
            }
            "set_alarm" -> Action(now = {
                val hour = args.optInt("hour")
                val minute = args.optInt("minute")
                val intent = Intent(AlarmClock.ACTION_SET_ALARM)
                    .putExtra(AlarmClock.EXTRA_HOUR, hour)
                    .putExtra(AlarmClock.EXTRA_MINUTES, minute)
                    .putExtra(AlarmClock.EXTRA_MESSAGE, args.optString("label", "JARVIS"))
                    .putExtra(AlarmClock.EXTRA_SKIP_UI, true)
                if (start(context, intent)) String.format(Locale.US, "Alarm set for %02d:%02d.", hour, minute)
                else "I couldn't find a clock app."
            })
            "set_timer" -> Action(now = {
                val intent = Intent(AlarmClock.ACTION_SET_TIMER)
                    .putExtra(AlarmClock.EXTRA_LENGTH, args.optInt("seconds"))
                    .putExtra(AlarmClock.EXTRA_SKIP_UI, true)
                if (start(context, intent)) "Timer started." else "I couldn't find a clock app."
            })
            "set_reminder" -> Action(now = {
                val minutes = args.optInt("minutes").coerceAtLeast(1)
                val text = args.optString("text")
                ReminderReceiver.schedule(app, "ai-" + System.currentTimeMillis(), text,
                    System.currentTimeMillis() + minutes * 60_000L)
                "I'll remind you in $minutes minutes: $text."
            })
            "flashlight" -> Action(now = { torch(app, args.optBoolean("on")) })
            "do_not_disturb" -> Action(needsUnlock = true, now = {
                val manager = app.getSystemService(NotificationManager::class.java)
                val on = args.optBoolean("on")
                if (!manager.isNotificationPolicyAccessGranted) {
                    start(context, Intent(Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS))
                    "Allow JARVIS to control Do Not Disturb on this screen, then ask again."
                } else {
                    manager.setInterruptionFilter(
                        if (on) NotificationManager.INTERRUPTION_FILTER_PRIORITY
                        else NotificationManager.INTERRUPTION_FILTER_ALL
                    )
                    if (on) "Do Not Disturb is on." else "Do Not Disturb is off."
                }
            })
            "wifi_settings" -> Action(now = {
                val action = if (Build.VERSION.SDK_INT >= 29) Settings.Panel.ACTION_WIFI else Settings.ACTION_WIFI_SETTINGS
                start(context, Intent(action))
                "Here's the Wi-Fi panel. Android won't let me flip it myself."
            })
            "open_app" -> Action(needsUnlock = true, now = { openApp(context, args.optString("name")) })
            "web_search" -> Action(needsUnlock = true, now = {
                val url = "https://www.google.com/search?q=" + Uri.encode(args.optString("query"))
                if (start(context, Intent(Intent.ACTION_VIEW, Uri.parse(url)))) "Searching." else "I couldn't open a browser."
            })
            "read_notifications" -> Action(needsUnlock = true, private = true, now = {
                if (!NotifyListener.enabled(app)) {
                    "Turn on notification access for JARVIS in Settings first."
                } else {
                    NotifyListener.summary()
                }
            })
            "remember_contact" -> {
                val alias = args.optString("alias")
                val name = args.optString("name")
                Action(needsUnlock = true, confirmation = Confirmation("Remember that '$alias' means $name?") {
                    prefs.addAlias(alias, name)
                    "Got it. $alias is $name."
                })
            }
            "set_preference" -> {
                val key = args.optString("key")
                val value = args.optString("value").take(60).replace("\n", " ")
                if (key != "userName" && key != "tone") say("I can only remember your name and tone.")
                else Action(needsUnlock = true, confirmation = Confirmation("Change your ${if (key == "tone") "tone" else "name"} to '$value'?") {
                    prefs.put(key, value)
                    "Noted."
                })
            }
            "set_away_mode" -> Action(needsUnlock = true, now = {
                prefs.put("awayMode", args.optBoolean("on"))
                if (args.optBoolean("on")) "Away Mode is on. I'll answer your missed calls with a text."
                else "Away Mode is off."
            })
            "answer_call" -> Action(now = { answerCall(app) })
            "decline_call" -> {
                val text = args.optString("reply")
                if (text.isBlank()) Action(now = { declineCall(app, "") })
                else Action(needsUnlock = true, handsFree = true, confirmation = Confirmation("Decline and text the caller: '$text' Send?") {
                    declineCall(app, text)
                })
            }
            "briefing" -> Action(needsUnlock = true, private = true, now = { Calls.summary(app) })
            "media_control" -> Action(now = { media(app, args.optString("command")) })
            "set_volume" -> Action(now = { volume(app, args.optInt("percent")) })
            "battery_status" -> Action(now = {
                val level = app.getSystemService(BatteryManager::class.java)
                    .getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY)
                "The battery is at $level percent."
            })
            "navigate" -> Action(needsUnlock = true, now = {
                val place = args.optString("place")
                val uri = Uri.parse("geo:0,0?q=" + Uri.encode(place))
                if (start(context, Intent(Intent.ACTION_VIEW, uri))) "Showing $place on the map." else "I couldn't find a map app."
            })
            "reply_message" -> replyAction(app, args.optString("name"), args.optString("message"))
            "shop_search" -> Action(needsUnlock = true, now = {
                val item = args.optString("item").trim()
                val base = when (args.optString("store").lowercase()) {
                    "flipkart" -> "https://www.flipkart.com/search?q="
                    "meesho" -> "https://www.meesho.com/search?q="
                    else -> "https://www.amazon.in/s?k="
                }
                if (item.isEmpty()) "What should I look for?"
                else if (start(context, Intent(Intent.ACTION_VIEW, Uri.parse(base + Uri.encode(item))))) {
                    "Here are the results for $item. Check that it fits, then the buying is yours."
                } else "I couldn't open a browser."
            })
            "status_report" -> Action(needsUnlock = true, private = true, now = {
                val level = app.getSystemService(BatteryManager::class.java)
                    .getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY)
                val now = java.util.Date()
                val hour = java.util.Calendar.getInstance().get(java.util.Calendar.HOUR_OF_DAY)
                val greeting = if (hour < 12) "Good morning" else if (hour < 17) "Good afternoon" else "Good evening"
                "$greeting, ${prefs.userName}. It's ${java.text.SimpleDateFormat("h:mm a, EEEE d MMMM", Locale.US).format(now)}. " +
                    "Power is at $level percent${if (level < 20) ", I suggest a charger" else ""}. " + Calls.summary(app)
            })
            "remember_fact" -> {
                val fact = args.optString("fact").replace("\n", " ").trim().take(200)
                if (fact.isEmpty()) say("What should I remember?")
                else Action(needsUnlock = true, now = {
                    prefs.saveFacts(prefs.facts() - fact + fact)
                    "Noted. I'll remember that $fact."
                })
            }
            "recall_memory" -> Action(needsUnlock = true, private = true, now = {
                val facts = prefs.facts()
                if (facts.isEmpty()) "You haven't asked me to remember anything yet."
                else "Here is what I remember. " + facts.joinToString(". ")
            })
            "forget_memory" -> {
                val about = args.optString("about").trim()
                val gone = if (about.equals("everything", true)) prefs.facts()
                else prefs.facts().filter { about.isNotEmpty() && it.contains(about, true) }
                if (gone.isEmpty()) say("I have nothing remembered about that.")
                else Action(needsUnlock = true, confirmation = Confirmation(
                    if (gone.size == 1) "Forget that ${gone[0]}?" else "Forget ${gone.size} things?") {
                    prefs.saveFacts(prefs.facts() - gone.toSet())
                    "Forgotten."
                })
            }
            "open_reels" -> Action(needsUnlock = true, now = {
                val intent = Intent(Intent.ACTION_VIEW, Uri.parse("https://www.instagram.com/reels/"))
                    .setPackage("com.instagram.android")
                if (!start(context, intent)) "Instagram isn't installed."
                else if (prefs.flag("screenControl")) "Opening reels. Say bumble next to scroll."
                else "Opening reels."
            })
            "open_camera" -> Action(needsUnlock = true, now = {
                if (start(context, Intent(MediaStore.INTENT_ACTION_STILL_IMAGE_CAMERA))) "Camera open."
                else "I couldn't open the camera."
            })
            else -> say("I don't know how to do that yet.")
        }
    }

    private class Match(val name: String, val number: String)

    private fun find(context: Context, query: String): List<Match> {
        val uri = ContactsContract.CommonDataKinds.Phone.CONTENT_URI
        val columns = arrayOf(
            ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
            ContactsContract.CommonDataKinds.Phone.NUMBER
        )
        val where = ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME + " LIKE ?"
        val order = ContactsContract.CommonDataKinds.Phone.IS_SUPER_PRIMARY + " DESC"
        val found = mutableListOf<Match>()
        context.contentResolver.query(uri, columns, where, arrayOf("%$query%"), order)?.use {
            while (it.moveToNext()) found += Match(it.getString(0).orEmpty(), it.getString(1).orEmpty())
        }
        val exact = found.filter { it.name.equals(query, true) }
        return (exact.ifEmpty { found }).distinctBy { it.name.lowercase() }
    }

    private fun withContact(context: Context, spoken: String, then: (String, String) -> Action): Action {
        val asked = spoken.trim()
        if (asked.isEmpty()) return say("Who do you mean?")
        if (Regex("^\\+?[0-9 ()-]{5,}$").matches(asked)) return then(asked, asked)
        if (!has(context, Manifest.permission.READ_CONTACTS)) {
            return say("I need the Contacts permission. Turn it on in JARVIS's settings.")
        }
        val name = Prefs(context).aliases()[asked.lowercase()] ?: asked
        val matches = find(context, name)
        return when {
            matches.isEmpty() -> say("I couldn't find $name in your contacts.")
            matches.size > 1 -> say("I found " + matches.take(4).joinToString(", ") { it.name } + ". Which one?")
            else -> then(matches[0].name, matches[0].number)
        }
    }

    /** WhatsApp needs the full international number, digits only. */
    private fun international(context: Context, number: String): String {
        val telephony = context.getSystemService(TelephonyManager::class.java)
        val country = telephony?.simCountryIso?.ifBlank { null } ?: Locale.getDefault().country
        val formatted = PhoneNumberUtils.formatNumberToE164(number, country.uppercase(Locale.US)) ?: number
        return formatted.filter { it.isDigit() }
    }

    private fun messageAction(context: Context, who: String, text: String, whatsApp: Boolean): Action {
        if (text.isBlank()) return say("What should the message say?")
        return withContact(context, who) { name, number ->
            val via = if (whatsApp) "on WhatsApp" else "by text"
            // A locked phone cannot open WhatsApp, so only texts work hands-free here.
            Action(needsUnlock = true, handsFree = !whatsApp, confirmation = Confirmation("Sending to $name $via: '$text' Send?") {
                if (whatsApp) sendWhatsApp(context, name, number, text) else sendSms(context, name, number, text)
            })
        }
    }

    private fun replyAction(context: Context, who: String, text: String): Action {
        if (text.isBlank()) return say("What should the reply say?")
        if (!NotifyListener.enabled(context)) return say("Turn on notification access for JARVIS first.")
        val found = NotifyListener.find(who)
        val names = found.map { it.who }.distinct()
        return when {
            found.isEmpty() -> say("I have no recent message from $who to reply to.")
            names.size > 1 -> say("I have messages from " + names.take(4).joinToString(", ") + ". Which one?")
            else -> {
                val chat = found.first()
                Action(needsUnlock = true, handsFree = true,
                    confirmation = Confirmation("Reply to ${chat.who} on ${chat.app}: '$text' Send?") {
                        chat.send(context, text)
                    })
            }
        }
    }

    private fun sendWhatsApp(context: Context, name: String, number: String, text: String): String {
        val url = Uri.parse(
            "https://api.whatsapp.com/send?phone=" + international(context, number) + "&text=" + Uri.encode(text)
        )
        val automatic = SendService.enabled(context)
        for (pkg in listOf("com.whatsapp", "com.whatsapp.w4b")) {
            if (automatic) SendService.arm(pkg, text)
            if (start(context, Intent(Intent.ACTION_VIEW, url).setPackage(pkg))) {
                return if (automatic) "Opening WhatsApp to send it to $name."
                else "I've opened the chat with $name. Press send, or enable JARVIS's accessibility service."
            }
        }
        SendService.disarm()
        return "WhatsApp isn't installed."
    }

    fun sendSms(context: Context, name: String, number: String, text: String): String {
        if (!has(context, Manifest.permission.SEND_SMS)) return "I need the SMS permission to send that."
        return try {
            @Suppress("DEPRECATION")
            val manager = if (Build.VERSION.SDK_INT >= 31) context.getSystemService(SmsManager::class.java)
            else SmsManager.getDefault()
            manager.sendMultipartTextMessage(number, null, manager.divideMessage(text), null, null)
            "Text sent to $name."
        } catch (e: Exception) {
            "The text failed: ${e.message}"
        }
    }

    private fun torch(context: Context, on: Boolean): String = try {
        val cameras = context.getSystemService(CameraManager::class.java)
        val id = cameras.cameraIdList.first {
            cameras.getCameraCharacteristics(it).get(CameraCharacteristics.FLASH_INFO_AVAILABLE) == true
        }
        cameras.setTorchMode(id, on)
        if (on) "Flashlight on." else "Flashlight off."
    } catch (_: Exception) {
        "I couldn't control the flashlight."
    }

    /** An open_app call when the words are just an installed app's name, else null. */
    fun appCommand(context: Context, input: String): ToolCall? {
        val name = input.trim().trimEnd('.', '!').lowercase().removePrefix("open ").removePrefix("launch ").trim()
        val pm = context.packageManager
        val launcher = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
        val installed = pm.queryIntentActivities(launcher, 0).any { it.loadLabel(pm).toString().lowercase() == name }
        return if (installed) ToolCall("open_app", JSONObject().put("name", name)) else null
    }

    private fun openApp(context: Context, name: String): String {
        val pm = context.packageManager
        val launcher = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
        val apps = pm.queryIntentActivities(launcher, 0)
        val wanted = name.trim().lowercase()
        val match = apps.firstOrNull { it.loadLabel(pm).toString().lowercase() == wanted }
            ?: apps.firstOrNull { wanted.isNotEmpty() && it.loadLabel(pm).toString().lowercase().contains(wanted) }
            ?: return "I couldn't find an app called $name."
        val intent = pm.getLaunchIntentForPackage(match.activityInfo.packageName)
        return if (intent != null && start(context, intent)) "Opening ${match.loadLabel(pm)}." else "I couldn't open it."
    }

    private fun media(context: Context, command: String): String {
        val key = when (command.lowercase()) {
            "play" -> KeyEvent.KEYCODE_MEDIA_PLAY
            "pause" -> KeyEvent.KEYCODE_MEDIA_PAUSE
            "next" -> KeyEvent.KEYCODE_MEDIA_NEXT
            "previous" -> KeyEvent.KEYCODE_MEDIA_PREVIOUS
            else -> return "I can play, pause, skip or go back."
        }
        val audio = context.getSystemService(AudioManager::class.java)
        audio.dispatchMediaKeyEvent(KeyEvent(KeyEvent.ACTION_DOWN, key))
        audio.dispatchMediaKeyEvent(KeyEvent(KeyEvent.ACTION_UP, key))
        return "Done."
    }

    private fun volume(context: Context, percent: Int): String = try {
        val audio = context.getSystemService(AudioManager::class.java)
        val level = percent.coerceIn(0, 100)
        val max = audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
        audio.setStreamVolume(AudioManager.STREAM_MUSIC, (max * level + 50) / 100, 0)
        "Volume set to $level percent."
    } catch (_: SecurityException) {
        "Android didn't let me change the volume."
    }

    @Suppress("DEPRECATION")
    private fun answerCall(context: Context): String {
        if (Build.VERSION.SDK_INT < 26 || !has(context, Manifest.permission.ANSWER_PHONE_CALLS)) {
            return "I need the phone permission to answer calls."
        }
        context.getSystemService(TelecomManager::class.java).acceptRingingCall()
        return "Answering."
    }

    @Suppress("DEPRECATION")
    private fun declineCall(context: Context, reply: String): String {
        if (Build.VERSION.SDK_INT < 28 || !has(context, Manifest.permission.ANSWER_PHONE_CALLS)) {
            return "I need the phone permission to decline calls."
        }
        val number = Calls.lastNumber(context)
        val ended = context.getSystemService(TelecomManager::class.java).endCall()
        if (!ended) return "There's no call to decline."
        return if (reply.isNotBlank() && number.isNotBlank()) {
            "Declined. " + sendSms(context, "the caller", number, reply)
        } else "Declined."
    }
}
