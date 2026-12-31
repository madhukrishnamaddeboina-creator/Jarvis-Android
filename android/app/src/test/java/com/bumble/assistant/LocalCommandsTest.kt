package com.bumble.assistant

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class LocalCommandsTest {
    private fun run(words: String) = LocalCommands.parse(words)?.let { c ->
        c.name + c.args.keys().asSequence().sorted().joinToString("") { " $it=${c.args.get(it)}" }
    }

    @Test
    fun understandsEverydayCommands() {
        assertEquals("make_call contact=Amma", run("Hey Bumble, call Amma."))
        assertEquals("send_sms contact=Ravi message=coming in 10 min", run("text Ravi saying coming in 10 min"))
        assertEquals("send_whatsapp contact=mom message=I reached", run("send a message to mom saying I reached"))
        assertEquals("flashlight on=true", run("turn on the torch"))
        assertEquals("flashlight on=false", run("flashlight off please"))
        assertEquals("set_timer seconds=300", run("set a timer for 5 minutes"))
        assertEquals("set_alarm hour=18 minute=30", run("set an alarm for 6:30 pm"))
        assertEquals("set_alarm hour=7 minute=0", run("wake me up at 7 am"))
        assertEquals("set_reminder minutes=60 text=drink water", run("remind me to drink water in 1 hour"))
        assertEquals("battery_status", run("what's my battery"))
        assertEquals("media_control command=next", run("next song"))
        assertEquals("set_away_mode on=true", run("turn on away mode"))
        assertEquals("open_reels", run("open instagram reels"))
    }

    @Test
    fun leavesConversationToTheModel() {
        assertNull(run("call me Madhu"))
        assertNull(run("how are you"))
        assertNull(run("tell me a story about a text message"))
        assertNull(run("away mode"))
        assertNull(run("set an alarm for 45"))
    }

    @Test
    fun understandsJarvisCommands() {
        assertEquals("status_report", run("Wake up, Jarvis"))
        assertEquals("remember_fact fact=my car is parked on level 2", run("remember that my car is parked on level 2"))
        assertEquals("recall_memory", run("what do you remember about me"))
        assertEquals("forget_memory about=my car", run("forget about my car"))
        assertNull(run("forget it"))
        assertEquals("At your service, Sir.", LocalCommands.answer("Hello Jarvis", "", ""))
    }

    @Test
    fun chainsOnlySafeCommands() {
        fun chain(words: String) = LocalCommands.parseChain(words)?.map { it.name }
        assertEquals(listOf("flashlight", "set_timer"), chain("turn on the torch and set a timer for 5 minutes"))
        assertEquals(listOf("set_volume", "media_control", "battery_status"), chain("volume 40, play music and then battery"))
        assertNull(chain("text Ravi saying bread and milk"))
        assertNull(chain("text Ravi saying hi and turn on the torch"))
        assertNull(chain("turn on the torch"))
        assertEquals("shop_search item=brake pads store=flipkart", run("order brake pads from flipkart"))
        assertNull(run("order that part"))
    }

    @Test
    fun answersTheTime() {
        assertEquals("It's 6:00 PM.", LocalCommands.answer("What time is it?", "6:00 PM", "Friday"))
        assertNull(LocalCommands.answer("what time does the shop open", "6:00 PM", "Friday"))
    }
}
