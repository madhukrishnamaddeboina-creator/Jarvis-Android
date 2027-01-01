package com.bumble.assistant

import org.json.JSONArray
import org.json.JSONObject

/*
 * Optional online AI: Gemini first, OpenAI (ChatGPT) as backup, both with function calling.
 * Used only when the owner has typed a key in Settings.
 * Plain Kotlin (no Android classes) so it can be unit tested.
 */

data class HttpResult(val status: Int, val body: String)

fun interface Http {
    /** POSTs a JSON body. Throws on network errors and timeouts. */
    fun post(url: String, headers: Map<String, String>, body: String): HttpResult
}

data class BrainConfig(
    val geminiKey: String,
    val openAiKey: String,
    val geminiModel: String = "",
    val openAiModel: String = "",
    val openAiUrl: String = ""
)

data class Turn(val fromUser: Boolean, val text: String)

data class ToolCall(val name: String, val args: JSONObject)

data class BrainReply(
    val provider: String,          // "Gemini", "OpenAI", "Phone AI", "Phone" or "" when it failed
    val text: String,
    val tool: ToolCall?,
    val errors: List<String>
)

class Param(val name: String, val type: String, val description: String, val required: Boolean = true)

class Tool(val name: String, val description: String, val params: List<Param> = emptyList()) {
    fun schema(): JSONObject {
        val props = JSONObject()
        val required = JSONArray()
        params.forEach {
            props.put(it.name, JSONObject().put("type", it.type).put("description", it.description))
            if (it.required) required.put(it.name)
        }
        return JSONObject().put("type", "object").put("properties", props).put("required", required)
    }

    fun declaration(): JSONObject {
        val d = JSONObject().put("name", name).put("description", description)
        if (params.isNotEmpty()) d.put("parameters", schema())
        return d
    }
}

class Brain(
    private val http: Http,
    private val log: (String) -> Unit = {},
    /** GET request, used to ask OpenAI which models exist today. */
    private val get: (String, Map<String, String>) -> HttpResult = { _, _ -> HttpResult(404, "") }
) {

    companion object {
        // Google moves this alias to its newest Flash model by itself.
        const val GEMINI_MODEL = "gemini-flash-latest"
        const val GEMINI_BACKUP = "gemini-3.8-flash"
        // Used when the newest model cannot be looked up.
        const val OPENAI_MODEL = "gpt-6-luna"
        const val OPENAI_MODELS_URL = "https://api.openai.com/v1/models"
        private val LUNA = Regex("^gpt-(\\d+)(?:\\.(\\d+))?-luna$")
        const val OPENAI_URL = "https://api.openai.com/v1/chat/completions"
    }

    private class Failure(val status: Int, message: String) : Exception(message)

    private var found = ""
    private var foundAt = 0L

    /** The newest low-cost "luna" model on this account, looked up at most once a day. */
    private fun newestOpenAi(key: String): String {
        if (found.isNotEmpty() && System.currentTimeMillis() - foundAt < 86_400_000) return found
        val newest = runCatching {
            val result = get(OPENAI_MODELS_URL, mapOf("Authorization" to "Bearer ${key.trim()}"))
            val data = JSONObject(result.body).getJSONArray("data")
            (0 until data.length())
                .mapNotNull { LUNA.find(data.getJSONObject(it).getString("id")) }
                .maxWithOrNull(compareBy<MatchResult>({ it.groupValues[1].toInt() }, { it.groupValues[2].toIntOrNull() ?: 0 }))
                ?.value
        }.getOrNull() ?: return OPENAI_MODEL
        found = newest
        foundAt = System.currentTimeMillis()
        return newest
    }

    fun ask(config: BrainConfig, system: String, history: List<Turn>, user: String, tools: List<Tool>): BrainReply {
        val errors = mutableListOf<String>()
        val turns = history + Turn(true, user)

        if (config.geminiKey.isNotBlank()) {
            attempt("Gemini", listOf(config.geminiModel.trim().ifEmpty { GEMINI_MODEL }, GEMINI_MODEL, GEMINI_BACKUP), errors) { model ->
                gemini(config.geminiKey, model, system, turns, tools)
            }?.let { return it.copy(errors = errors) }
        } else {
            errors += "Gemini: no API key set"
        }

        if (config.openAiKey.isNotBlank()) {
            val auto = if (config.openAiUrl.isBlank()) newestOpenAi(config.openAiKey) else OPENAI_MODEL
            attempt("OpenAI", listOf(config.openAiModel.trim().ifEmpty { auto }, auto, OPENAI_MODEL), errors) { model ->
                openAi(config, model, system, turns, tools)
            }?.let { return it.copy(errors = errors) }
        } else {
            errors += "OpenAI: no API key set"
        }

        return BrainReply("", "", null, errors)
    }

    /** Tries each model name in turn, moving on only if the service rejects that model. */
    private fun attempt(
        provider: String,
        names: List<String>,
        errors: MutableList<String>,
        call: (String) -> BrainReply
    ): BrainReply? {
        for (model in names.distinct()) {
            try {
                return call(model)
            } catch (e: Failure) {
                errors += "$provider ($model): ${e.message}"
                log(errors.last())
                if (e.status != 404 && e.status != 400) return null
            } catch (e: Exception) {
                errors += "$provider ($model): ${e.javaClass.simpleName}: ${e.message}"
                log(errors.last())
                return null
            }
        }
        return null
    }

    private fun send(url: String, headers: Map<String, String>, body: JSONObject): JSONObject {
        val result = http.post(url, headers, body.toString())
        if (result.status !in 200..299) {
            log("HTTP ${result.status} body: ${result.body.take(2000)}")
            val message = runCatching { JSONObject(result.body).getJSONObject("error").getString("message") }
                .getOrDefault(result.body)
            throw Failure(result.status, "HTTP ${result.status}: ${message.take(300)}")
        }
        return JSONObject(result.body)
    }

    private fun gemini(key: String, model: String, system: String, turns: List<Turn>, tools: List<Tool>): BrainReply {
        val contents = JSONArray()
        turns.forEach {
            contents.put(
                JSONObject().put("role", if (it.fromUser) "user" else "model")
                    .put("parts", JSONArray().put(JSONObject().put("text", it.text)))
            )
        }
        val body = JSONObject()
            .put("systemInstruction", JSONObject().put("parts", JSONArray().put(JSONObject().put("text", system))))
            .put("contents", contents)
        if (tools.isNotEmpty()) {
            val declarations = JSONArray()
            tools.forEach { declarations.put(it.declaration()) }
            body.put("tools", JSONArray().put(JSONObject().put("functionDeclarations", declarations)))
        }
        val url = "https://generativelanguage.googleapis.com/v1beta/models/$model:generateContent"
        val response = send(url, mapOf("x-goog-api-key" to key.trim()), body)

        val candidate = response.optJSONArray("candidates")?.optJSONObject(0)
        val parts = candidate?.optJSONObject("content")?.optJSONArray("parts")
        val text = StringBuilder()
        var tool: ToolCall? = null
        for (i in 0 until (parts?.length() ?: 0)) {
            val part = parts!!.getJSONObject(i)
            val call = part.optJSONObject("functionCall")
            if (call != null && tool == null) {
                tool = ToolCall(call.getString("name"), call.optJSONObject("args") ?: JSONObject())
            } else if (!part.optBoolean("thought")) {
                text.append(part.optString("text"))
            }
        }
        if (tool == null && text.isBlank()) {
            throw Failure(200, "empty reply (${candidate?.optString("finishReason") ?: response.optString("promptFeedback")})")
        }
        return BrainReply("Gemini", text.toString().trim(), tool, emptyList())
    }

    private fun openAi(config: BrainConfig, model: String, system: String, turns: List<Turn>, tools: List<Tool>): BrainReply {
        val messages = JSONArray().put(JSONObject().put("role", "system").put("content", system))
        turns.forEach {
            messages.put(JSONObject().put("role", if (it.fromUser) "user" else "assistant").put("content", it.text))
        }
        val body = JSONObject().put("model", model).put("messages", messages)
        // GPT-5 and later only call tools on this endpoint with reasoning switched off.
        if (Regex("^gpt-([5-9]|\\d{2})").containsMatchIn(model)) body.put("reasoning_effort", "none")
        if (tools.isNotEmpty()) {
            val list = JSONArray()
            tools.forEach {
                list.put(
                    JSONObject().put("type", "function").put(
                        "function",
                        JSONObject().put("name", it.name).put("description", it.description).put("parameters", it.schema())
                    )
                )
            }
            body.put("tools", list)
        }
        val url = config.openAiUrl.trim().ifEmpty { OPENAI_URL }
        if (!url.startsWith("https://")) throw Failure(0, "the endpoint must start with https://")
        val response = send(url, mapOf("Authorization" to "Bearer ${config.openAiKey.trim()}"), body)

        val message = response.getJSONArray("choices").getJSONObject(0).getJSONObject("message")
        val call = message.optJSONArray("tool_calls")?.optJSONObject(0)?.optJSONObject("function")
        val tool = call?.let {
            ToolCall(it.getString("name"), JSONObject(it.optString("arguments").ifBlank { "{}" }))
        }
        val text = if (message.isNull("content")) "" else message.optString("content").trim()
        if (tool == null && text.isEmpty()) throw Failure(200, "empty reply")
        return BrainReply("OpenAI", text, tool, emptyList())
    }
}
