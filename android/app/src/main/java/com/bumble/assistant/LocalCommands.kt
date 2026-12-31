package com.bumble.assistant

import org.json.JSONObject

/*
 * JARVIS's own instant brain: everyday phone commands understood on the phone, with no AI model and
 * no internet. Plain Kotlin (no Android classes) so it can be unit tested.
 */
object LocalCommands {

    private fun rx(pattern: String) = Regex("^(?:$pattern)$", RegexOption.IGNORE_CASE)

    private fun call(name: String, vararg args: Pair<String, Any>) =
        ToolCall(name, JSONObject().also { o -> args.forEach { o.put(it.first, it.second) } })

    private val filler = rx("(?:hey |ok |okay )?(?:bumble|jarvis)[, ]+(.*)")
    private val polite = rx("(?:(?:can|could|will) you )?(?:please )?(.*?)(?: please)?")

    private val rules: List<Pair<Regex, (List<String>) -> ToolCall?>> = listOf(
        rx("(?:status report|system status|wake up|good morning|daddy'?s home)(?:,? jarvis)?") to { _ -> call("status_report") },
        rx("remember (?!to\\b)(?:that )?(.+)") to { g -> call("remember_fact", "fact" to g[1]) },
        rx("what do you (?:remember|know)(?: about me)?") to { _ -> call("recall_memory") },
        rx("forget (?!it$|that$)(?:that |about )?(.+)") to { g -> call("forget_memory", "about" to g[1]) },
        rx("(?:order|buy|shop for) (?!it\\b|that\\b|this\\b)(?:me )?(?:an? |the )?(.+?)(?: (?:on|from) (amazon|flipkart|meesho))?") to
            { g -> call("shop_search", "item" to g[1], "store" to g[2].lowercase().ifEmpty { "amazon" }) },
        rx("(?:call|phone|dial|ring) (?!me\\b|it\\b|this\\b|that\\b)(.+)") to { g -> call("make_call", "contact" to g[1]) },
        rx("reply (?:to )?(.+?) (?:saying|that|with)[: ]+(.+)") to { g -> call("reply_message", "name" to g[1], "message" to g[2]) },
        rx("(?:send (?:an? )?)?(?:sms|text)(?: message)?(?: to)? (.+?) (?:saying|that)[: ]+(.+)") to
            { g -> call("send_sms", "contact" to g[1], "message" to g[2]) },
        rx("(?:send (?:an? )?)?(?:whatsapp|message)(?: message)?(?: to)? (.+?) (?:saying|that)[: ]+(.+)") to
            { g -> call("send_whatsapp", "contact" to g[1], "message" to g[2]) },
        rx("(?:turn |switch )?(on|off) (?:the )?(?:torch|flashlight|flash light)") to { g -> call("flashlight", "on" to g[1].equals("on", true)) },
        rx("(?:turn |switch )?(?:the )?(?:torch|flashlight|flash light) (on|off)") to { g -> call("flashlight", "on" to g[1].equals("on", true)) },
        rx("(?:set |start )?(?:a )?timer (?:for )?(\\d{1,4}) ?(seconds?|secs?|minutes?|mins?|hours?)") to { g ->
            val unit = g[2].lowercase()
            val each = if (unit.startsWith("h")) 3600 else if (unit.startsWith("m")) 60 else 1
            call("set_timer", "seconds" to g[1].toInt() * each)
        },
        rx("(?:set |wake me (?:up )?)(?:an? )?(?:alarm )?(?:for |at )?(\\d{1,2})(?:[:. ](\\d{2}))? ?(a\\.?m\\.?|p\\.?m\\.?)?") to { g ->
            var hour = g[1].toInt()
            val minute = g[2].toIntOrNull() ?: 0
            val half = g[3].lowercase()
            if (half.startsWith("p") && hour < 12) hour += 12
            if (half.startsWith("a") && hour == 12) hour = 0
            if (hour > 23 || minute > 59) null else call("set_alarm", "hour" to hour, "minute" to minute)
        },
        rx("remind me to (.+) (?:in|after) (\\d{1,4}) ?(minutes?|mins?|hours?)") to { g ->
            call("set_reminder", "text" to g[1], "minutes" to g[2].toInt() * if (g[3].lowercase().startsWith("h")) 60 else 1)
        },
        rx("(?:what(?:'s| is) (?:my |the )?)?battery(?: level| status| percentage)?") to { _ -> call("battery_status") },
        rx("(?:set )?(?:the )?volume (?:to |at )?(\\d{1,3}) ?(?:%|percent)?") to { g -> call("set_volume", "percent" to g[1].toInt().coerceAtMost(100)) },
        rx("(play|pause)(?: (?:the )?(?:music|song|video))?") to { g -> call("media_control", "command" to g[1].lowercase()) },
        rx("(next|previous) (?:song|track)") to { g -> call("media_control", "command" to g[1].lowercase()) },
        rx("(?:open |show |watch )(?:my |instagram )?reels") to { _ -> call("open_reels") },
        rx("(?:open (?:the )?camera|take (?:a )?(?:photo|picture|selfie))") to { _ -> call("open_camera") },
        rx("(?:navigate|directions|take me) to (.+)") to { g -> call("navigate", "place" to g[1]) },
        rx("(?:search(?: the web| google)?(?: for)?|google) (.+)") to { g -> call("web_search", "query" to g[1]) },
        rx("read (?:me )?(?:my )?(?:notifications|messages)") to { _ -> call("read_notifications") },
        rx("(?:what did i miss|(?:give me )?(?:a |my )?briefing)") to { _ -> call("briefing") },
        rx("(?:turn |switch )?(?:(on|off) )?(?:the )?away mode(?: (on|off))?") to { g ->
            val word = (g[1] + g[2]).lowercase()
            if (word.isEmpty()) null else call("set_away_mode", "on" to (word == "on"))
        },
        rx("(?:turn |switch )?(?:(on|off) )?(?:do not disturb|dnd)(?: (on|off))?") to { g ->
            val word = (g[1] + g[2]).lowercase()
            if (word.isEmpty()) null else call("do_not_disturb", "on" to (word == "on"))
        },
        rx("(?:answer|pick up)(?: the)?(?: call| phone)") to { _ -> call("answer_call") },
        rx("(?:decline|reject|cut|end|hang up)(?: the)?(?: call| phone)") to { _ -> call("decline_call") },
        rx("(?:open )?(?:the )?wi-?fi(?: settings)?") to { _ -> call("wifi_settings") },
    )

    private fun clean(input: String): String {
        var text = input.trim().trimEnd('.', '!', '?').trim()
        filler.matchEntire(text)?.let { text = it.groupValues[1] }
        polite.matchEntire(text)?.let { text = it.groupValues[1] }
        return text.trim()
    }

    /** The action these words ask for, or null when it needs the thinking model. */
    fun parse(input: String): ToolCall? {
        val text = clean(input)
        for ((pattern, build) in rules) {
            val match = pattern.matchEntire(text) ?: continue
            return build(match.groupValues)
        }
        return null
    }

    /* Actions that carry no free text, so splitting a sentence around them cannot change a message. */
    private val chainable = setOf(
        "flashlight", "set_timer", "set_alarm", "set_volume", "media_control", "battery_status",
        "do_not_disturb", "set_away_mode", "status_report", "open_reels", "open_camera"
    )
    private val joins = Regex("\\s*,\\s*(?:and |then )?|\\s+(?:and then|and also|and|then)\\s+", RegexOption.IGNORE_CASE)

    /** Several commands in one sentence, only when every part is understood and safe to chain. */
    fun parseChain(input: String): List<ToolCall>? {
        val parts = clean(input).split(joins).filter { it.isNotBlank() }
        if (parts.size !in 2..5) return null
        val calls = parts.map { parse(it) ?: return null }
        return calls.takeIf { all -> all.all { it.name in chainable } }
    }

    /** Questions the phone can answer by itself. */
    fun answer(input: String, time: String, date: String, name: String = "Sir"): String? = when (clean(input).lowercase()) {
        "hello", "hi", "hey", "jarvis", "hello jarvis", "hi jarvis" -> "At your service, $name."
        "are you there", "you there", "are you there jarvis" -> "Right here, $name. What do you need?"
        "who are you", "what are you", "what's your name" -> "I'm JARVIS, your assistant, running on your own phone."
        "what time is it", "what's the time", "what is the time", "time" -> "It's $time."
        "what's the date", "what is the date", "what day is it", "what's today's date", "date" -> "Today is $date."
        else -> null
    }
}
