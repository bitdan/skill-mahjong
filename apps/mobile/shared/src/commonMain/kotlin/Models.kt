package mahjong

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.*

internal val json = Json { ignoreUnknownKeys = true; encodeDefaults = true }
data class Entry(val id: String, val name: String, val kind: String, val detail: String, val copies: Int)
@Serializable internal data class Ticket(val roomCode: String, val token: String)
@Serializable internal data class Admission(val roomCode: String, val token: String, val snapshot: Room)
@Serializable internal data class Room(
    val code: String, val revision: Long, val serverNow: Long, val selfSeat: Int,
    val hostSeat: Int, val settings: JsonObject, val players: List<Player>, val game: Game?
)
@Serializable internal data class Player(val seat: Int, val nickname: String, val connected: Boolean, val cardCount: Int)
@Serializable internal data class Game(
    val id: String, val deckCount: Int, val discardCount: Int, val hand: List<Card>,
    val logs: List<Log>, val omen: String?, val placed: List<Placed>, val lastShown: Shown?
)
@Serializable internal data class Card(val instanceId: String, val skillId: String)
@Serializable internal data class Log(val text: String)
@Serializable internal data class Placed(val id: String, val seat: Int, val skillId: String)
@Serializable internal data class Shown(val id: String, val seat: Int, val target: Int?, val skillId: String)

internal fun JsonObject.string(key: String) = get(key)?.jsonPrimitive?.contentOrNull
internal fun Room.accepts(next: Room) = code == next.code &&
    (next.revision > revision || next.revision == revision && next.serverNow >= serverNow)
internal fun roomCode(input: String) = input.trim().substringBefore('?').trimEnd('/').substringAfterLast('/').uppercase()
    .takeIf { Regex("[2-9A-HJ-NP-Z]{8}").matches(it) }
