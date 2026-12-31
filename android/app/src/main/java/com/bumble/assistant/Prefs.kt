package com.bumble.assistant

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

/** Settings and small logs, kept in the app's private storage (never backed up). */
class Prefs(context: Context) {
    private val store = context.applicationContext.getSharedPreferences("bumble", Context.MODE_PRIVATE)

    fun text(key: String, fallback: String = ""): String = store.getString(key, null) ?: fallback
    fun flag(key: String): Boolean = store.getBoolean(key, false)
    fun put(key: String, value: String) = store.edit().putString(key, value).apply()
    fun put(key: String, value: Boolean) = store.edit().putBoolean(key, value).apply()

    val userName get() = text("userName", "Sir")

    val brain
        get() = BrainConfig(
            geminiKey = text("geminiKey").ifBlank { BuildConfig.GEMINI_API_KEY },
            openAiKey = text("openAiKey").ifBlank { BuildConfig.OPENAI_API_KEY },
            geminiModel = text("geminiModel"),
            openAiModel = text("openAiModel"),
            openAiUrl = text("openAiUrl")
        )

    /** Lines such as "mom = Lakshmi". */
    fun aliases(): Map<String, String> = text("aliases").lines().mapNotNull { line ->
        val at = line.indexOf('=')
        if (at < 1) null else line.substring(0, at).trim().lowercase() to line.substring(at + 1).trim()
    }.toMap()

    /** JARVIS's long-term memory: short facts, kept only on this phone. */
    fun facts(): List<String> = text("memory").lines().filter { it.isNotBlank() }

    fun saveFacts(all: List<String>) = put("memory", all.takeLast(60).joinToString("\n"))

    fun addAlias(alias: String, name: String) {
        val all = aliases().toMutableMap()
        all[alias.trim().lowercase()] = name.trim()
        put("aliases", all.entries.joinToString("\n") { "${it.key} = ${it.value}" })
    }

    fun briefing(): JSONArray = runCatching { JSONArray(text("briefing", "[]")) }.getOrDefault(JSONArray())

    @Synchronized
    fun addBriefing(entry: JSONObject) {
        val all = briefing().put(entry)
        while (all.length() > 50) all.remove(0)
        put("briefing", all.toString())
    }
}
