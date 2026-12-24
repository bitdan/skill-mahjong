package mahjong

import kotlin.test.*
import kotlinx.serialization.json.*

class TableTest {
    private val lobby = Room("2345ABCD", 7, 100, 0, 0,
        json.parseToJsonElement("""{"initialCards":2,"pool":{"mode":"classic"},"omens":true}""").jsonObject,
        List(4) { Player(it, "玩家$it", true, 1) }, null)
    private fun Room.moves() = sections().flatMap { it.items }.flatMap { it.moves }
    private val playing = lobby.copy(game = Game("g", 20, 3, listOf(Card("my-card", "01")),
        emptyList(), null, listOf(Placed("p", 2, "02")), Shown("s", 2, 1, "03")))

    @Test fun catalogAndInvitations() {
        assertEquals(50, catalog.size)
        assertEquals(91, catalog.values.sumOf { it.copies })
        assertEquals("2345ABCD", roomCode(" https://mahjong.linger.host/join/2345abcd?source=share "))
        assertNull(roomCode("01234567"))
        assertNull(roomCode("/"))
    }

    @Test fun revisionsNeverRollBack() {
        assertFalse(lobby.accepts(lobby.copy(revision = 6, serverNow = 101)))
        assertFalse(lobby.accepts(lobby.copy(serverNow = 99)))
        assertFalse(lobby.accepts(lobby.copy(code = "OTHER")))
        assertTrue(lobby.accepts(lobby.copy(revision = 8)))
    }

    @Test fun lobbyPermissionsAndSettings() {
        val start = lobby.moves().single { it.label == "开局发牌" }
        assertEquals(JsonNull, command(start, null, "id")["gameId"])
        assertFalse(lobby.copy(players = lobby.players.take(3)).moves().any { it.label == start.label })
        assertEquals(listOf("leave"), lobby.copy(selfSeat = 1, players = lobby.players.map { it.copy(cardCount = 0) })
            .moves().map { it.body.string("type") })
        val sky = lobby.moves().single { it.label == "血月" }.body.getValue("settings").jsonObject
        assertEquals("blood_moon", sky.string("fixedOmen"))
        assertEquals("2", sky.string("initialCards"))
    }

    @Test fun wireFormatAndTargets() {
        val actions = playing.moves()
        val show = actions.single { it.label == "打出 → 玩家1" }
        assertEquals(json.parseToJsonElement("""{"actionId":"id","gameId":"g","revision":7,"action":{"type":"show","cardInstanceId":"my-card","target":1}}"""),
            command(show, "g", "id"))
        assertEquals("p", actions.single { it.label == "收走" }.body.string("placedId"))
        assertEquals(3, actions.count { it.body.string("type") == "give" })
        assertEquals(4, actions.count { it.body.string("type") == "place" })
        assertTrue(actions.single { it.label == "解散房间" }.confirm)
        assertEquals("玩家2 打出 → 玩家1", playing.reveal()?.heading)
    }
}
