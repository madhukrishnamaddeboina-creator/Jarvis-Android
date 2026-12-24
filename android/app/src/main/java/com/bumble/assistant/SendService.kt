package com.bumble.assistant

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.graphics.Path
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

    override fun onServiceConnected() {
        instance = this
    }

    override fun onDestroy() {
        instance = null
        super.onDestroy()
    }

    private fun swipe(fromY: Float, toY: Float) {
        val size = resources.displayMetrics
        val path = Path().apply {
            moveTo(size.widthPixels * 0.5f, size.heightPixels * fromY)
            lineTo(size.widthPixels * 0.5f, size.heightPixels * toY)
        }
        dispatchGesture(GestureDescription.Builder()
            .addStroke(GestureDescription.StrokeDescription(path, 0, 250)).build(), null, null)
    }

    private fun tap(times: Int) {
        val size = resources.displayMetrics
        val path = Path().apply { moveTo(size.widthPixels * 0.5f, size.heightPixels * 0.45f) }
        val gesture = GestureDescription.Builder()
        repeat(times) { gesture.addStroke(GestureDescription.StrokeDescription(path, it * 120L, 50)) }
        dispatchGesture(gesture.build(), null, null)
    }

    private class Target(val pkg: String, val text: String, val until: Long)

    companion object {
        @Volatile
        private var instance: SendService? = null

        /** Acts on whatever app is on screen. Returns false if the accessibility service is off. */
        fun control(command: String): Boolean {
            val service = instance ?: return false
            when (command) {
                "next" -> service.swipe(0.75f, 0.2f)
                "previous" -> service.swipe(0.25f, 0.8f)
                "like" -> service.tap(2)
                "pause" -> service.tap(1)
                "back" -> service.performGlobalAction(GLOBAL_ACTION_BACK)
                "home" -> service.performGlobalAction(GLOBAL_ACTION_HOME)
                else -> return false
            }
            return true
        }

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
