package com.bumble.assistant

import android.app.ActivityManager
import android.app.DownloadManager
import android.content.Context
import android.net.Uri
import android.util.Log
import com.google.ai.edge.litertlm.Backend
import com.google.ai.edge.litertlm.Contents
import com.google.ai.edge.litertlm.ConversationConfig
import com.google.ai.edge.litertlm.Engine
import com.google.ai.edge.litertlm.EngineConfig
import com.google.ai.edge.litertlm.Message
import com.google.ai.edge.litertlm.OpenApiTool
import com.google.ai.edge.litertlm.tool
import org.json.JSONObject
import java.io.File

/**
 * The thinking model that runs inside the phone: Gemma 4 E2B (Apache 2.0), through LiteRT-LM.
 * Nothing said to it leaves the phone, and it needs no account or key.
 */
object LocalBrain {
    private const val TAG = "BumbleLocal"
    private const val FILE = "gemma-4-E2B-it.litertlm"
    private const val SIZE = 2_588_147_712L
    private const val URL = "https://huggingface.co/litert-community/gemma-4-E2B-it-litert-lm/resolve/" +
        "2e12bfd869b2962984f97a1f2a26807316d534cc/$FILE"

    private var engine: Engine? = null

    private fun file(context: Context) = File(context.getExternalFilesDir(null), FILE)

    fun ready(context: Context) = file(context).length() == SIZE

    /** {state: ready|downloading|waiting|none, percent, ram} for the settings screen. */
    fun status(context: Context): JSONObject {
        val memory = ActivityManager.MemoryInfo()
        context.getSystemService(ActivityManager::class.java).getMemoryInfo(memory)
        val out = JSONObject().put("ram", Math.round(memory.totalMem / 1e9))
        if (ready(context)) return out.put("state", "ready")
        val id = Prefs(context).text("brainDownload").toLongOrNull() ?: return out.put("state", "none")
        val manager = context.getSystemService(DownloadManager::class.java)
        manager.query(DownloadManager.Query().setFilterById(id)).use { row ->
            if (!row.moveToFirst()) return out.put("state", "none")
            val status = row.getInt(row.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS))
            val done = row.getLong(row.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR))
            out.put("percent", done * 100 / SIZE)
            return out.put("state", when (status) {
                DownloadManager.STATUS_RUNNING, DownloadManager.STATUS_PENDING -> "downloading"
                DownloadManager.STATUS_PAUSED -> "waiting"
                else -> "none"
            })
        }
    }

    /** Android's own downloader: resumes by itself and keeps going when Bumble is closed. */
    fun download(context: Context) {
        val state = status(context).getString("state")
        if (state != "none") return
        file(context).delete()
        val request = DownloadManager.Request(Uri.parse(URL))
            .setTitle("Bumble's brain")
            .setDestinationInExternalFilesDir(context, null, FILE)
            .setAllowedOverMetered(false)
            .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
        val id = context.getSystemService(DownloadManager::class.java).enqueue(request)
        Prefs(context).put("brainDownload", id.toString())
    }

    private fun load(context: Context): Engine {
        engine?.let { return it }
        fun start(backend: Backend) = Engine(
            EngineConfig(modelPath = file(context).path, backend = backend, maxNumTokens = 4096,
                cacheDir = context.cacheDir.path)
        ).also { it.initialize() }
        // The graphics chip is much faster; fall back to the processor if it cannot be used.
        val loaded = try {
            start(Backend.GPU())
        } catch (e: Exception) {
            Log.w(TAG, "GPU unavailable", e)
            start(Backend.CPU())
        }
        engine = loaded
        return loaded
    }

    fun ask(context: Context, system: String, history: List<Turn>, user: String, tools: List<Tool>): BrainReply = try {
        val config = ConversationConfig(
            systemInstruction = Contents.of(system),
            initialMessages = history.map { if (it.fromUser) Message.user(it.text) else Message.model(it.text) },
            tools = tools.map { described ->
                tool(object : OpenApiTool {
                    override fun getToolDescriptionJsonString() = described.declaration().toString()
                    override fun execute(paramsJsonString: String) = "{}"
                })
            },
            // Bumble runs actions itself, so confirmations and lock screen rules always apply.
            automaticToolCalling = false
        )
        load(context.applicationContext).createConversation(config).use { conversation ->
            val message = conversation.sendMessage(Message.user(user))
            val call = message.toolCalls.firstOrNull()?.let { ToolCall(it.name, JSONObject(it.arguments)) }
            val text = message.contents.toString().trim()
            if (call == null && text.isEmpty()) BrainReply("", "", null, listOf("Phone AI: empty reply"))
            else BrainReply("Phone AI", text, call, emptyList())
        }
    } catch (e: Throwable) {
        // Includes running out of memory and missing native code on very old phones.
        Log.e(TAG, "on-device model failed", e)
        BrainReply("", "", null, listOf("Phone AI: ${e.javaClass.simpleName}: ${e.message?.take(200)}"))
    }
}
