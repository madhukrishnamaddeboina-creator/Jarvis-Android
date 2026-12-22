package com.bumble.assistant

import android.accessibilityservice.AccessibilityService
import android.content.ComponentName
import android.content.Context
import android.provider.Settings
import android.util.Log
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo

/** Presses WhatsApp's Send button, only for a message the user has just confirmed. */
class SendService : AccessibilityService() {

    override fun onAccessibilityEvent(event: AccessibilityEvent) {
        val target = armed ?: return
        if (System.currentTimeMillis() > target.until) {
            armed = null
            return
        }
        if (event.packageName?.toString() != target.pkg) return
        val root = rootInActiveWindow ?: return
        // Press only when the box holds exactly the confirmed text.
        val box = first(root, "${target.pkg}:id/entry") ?: return
        if (box.text?.toString()?.trim() != target.text.trim()) return
        val send = first(root, "${target.pkg}:id/send") ?: return
        armed = null
        if (!send.performAction(AccessibilityNodeInfo.ACTION_CLICK)) Log.w("BumbleSend", "click failed")
    }

    private fun first(root: AccessibilityNodeInfo, id: String) =
        root.findAccessibilityNodeInfosByViewId(id).firstOrNull()

    override fun onInterrupt() {}

    private class Target(val pkg: String, val text: String, val until: Long)

    companion object {
        @Volatile
        private var armed: Target? = null

        fun arm(pkg: String, text: String) {
            armed = Target(pkg, text, System.currentTimeMillis() + 15_000)
        }

        fun disarm() {
            armed = null
        }

        fun enabled(context: Context): Boolean {
            val list = Settings.Secure.getString(
                context.contentResolver, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES
            ) ?: return false
            val mine = ComponentName(context, SendService::class.java)
            return list.split(':').any { ComponentName.unflattenFromString(it) == mine }
        }
    }
}
