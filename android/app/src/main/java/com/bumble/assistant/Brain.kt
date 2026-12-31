package com.bumble.assistant

import org.json.JSONArray
import org.json.JSONObject

/*
 * The shapes JARVIS's on-phone brain works with. No online AI and no API keys.
 */

data class Turn(val fromUser: Boolean, val text: String)

data class ToolCall(val name: String, val args: JSONObject)

data class BrainReply(
    val provider: String,          // "Phone AI", "Phone" or "" when it failed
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
