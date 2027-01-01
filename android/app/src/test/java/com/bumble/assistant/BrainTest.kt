package com.bumble.assistant

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class BrainTest {
    private val both = BrainConfig(geminiKey = "g", openAiKey = "o")
    private val calls = mutableListOf<Pair<String, JSONObject>>()

    private fun brain(answer: (String) -> HttpResult) = Brain(Http { url, _, body ->
        calls += url to JSONObject(body)
        answer(url)
    })

    private val geminiText = """{"candidates":[{"content":{"parts":[{"text":"Hi"}]}}]}"""
    private val openAiTool = """{"choices":[{"message":{"content":null,"tool_calls":[
        {"function":{"name":"flashlight","arguments":"{\"on\":true}"}}]}}]}"""

    private fun Brain.ask(config: BrainConfig) =
        ask(config, "system", emptyList(), "hello", listOf(Tool("flashlight", "d", listOf(Param("on", "boolean", "d")))))

    @Test
    fun geminiAnswersFirst() {
        val reply = brain { HttpResult(200, geminiText) }.ask(both)
        assertEquals("Gemini", reply.provider)
        assertEquals("Hi", reply.text)
        assertEquals(1, calls.size)
    }

    @Test
    fun fallsBackToOpenAiToolCall() {
        val reply = brain {
            if (it.contains("googleapis")) HttpResult(429, """{"error":{"message":"quota"}}""")
            else HttpResult(200, openAiTool)
        }.ask(both)
        assertEquals("OpenAI", reply.provider)
        assertEquals("flashlight", reply.tool?.name)
        assertTrue(reply.tool!!.args.getBoolean("on"))
        assertEquals("none", calls.last().second.getString("reasoning_effort"))
        assertTrue(reply.errors.single().contains("HTTP 429: quota"))
    }

    @Test
    fun retiredSavedModelFallsBackToDefault() {
        val reply = brain {
            if (it.contains("gemini-1.5-flash")) HttpResult(404, """{"error":{"message":"not found"}}""")
            else HttpResult(200, geminiText)
        }.ask(both.copy(geminiModel = "gemini-1.5-flash"))
        assertEquals("Gemini", reply.provider)
        assertTrue(calls.last().first.contains(Brain.GEMINI_MODEL))
    }

    @Test
    fun reportsBothErrors() {
        val reply = brain {
            if (it.contains("googleapis")) throw java.net.SocketTimeoutException("timeout")
            else HttpResult(401, "bad key")
        }.ask(both)
        assertEquals("", reply.provider)
        assertNull(reply.tool)
        assertTrue(reply.errors[0].contains("SocketTimeoutException"))
        assertTrue(reply.errors[1].contains("HTTP 401: bad key"))
    }

    @Test
    fun missingKeysAreReported() {
        val reply = brain { error("no request expected") }.ask(BrainConfig("", ""))
        assertEquals(2, reply.errors.size)
    }

    @Test
    fun picksTheNewestLunaModelFromOpenAi() {
        val list = """{"data":[{"id":"gpt-6-luna"},{"id":"gpt-6.10-luna"},{"id":"gpt-6.2-luna"},{"id":"gpt-7-astra"}]}"""
        var model = ""
        val brain = Brain(Http { _, _, body ->
            model = JSONObject(body).getString("model")
            HttpResult(200, openAiTool)
        }, get = { _, _ -> HttpResult(200, list) })
        brain.ask(BrainConfig("", "o"), "system", emptyList(), "hello", emptyList())
        assertEquals("gpt-6.10-luna", model)
    }
}
