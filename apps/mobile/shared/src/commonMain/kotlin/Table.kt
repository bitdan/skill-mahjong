package mahjong

import kotlinx.serialization.json.*

class Move internal constructor(
    val label: String, val confirm: Boolean, internal val body: JsonObject,
    internal val revision: Long, internal val room: String
)
class Tile internal constructor(
    val heading: String, val title: String, val detail: String, val moves: List<Move> = emptyList()
)
class Section internal constructor(val name: String, val items: List<Tile>)
class Screen internal constructor(
    val code: String, val invite: String, val status: String, val error: String,
    val busy: Boolean, val ready: Boolean, val sections: List<Section>, val reveal: Tile?,
    val saved: String
)

private fun Room.name(seat: Int) = players.find { it.seat == seat }?.nickname ?: "${seat+1}号位"
internal fun Room.reveal(): Tile? = game?.lastShown?.let {
    val card = catalog.getValue(it.skillId)
    Tile(name(it.seat) + " 打出" + (it.target?.let { seat -> " → " + name(seat) } ?: ""), card.name, card.detail)
}

internal fun Room.sections(): List<Section> = buildList {
    val host = selfSeat == hostSeat
    fun move(label: String, type: String, seat: Int? = null, card: String? = null,
             placed: String? = null, config: JsonObject? = null, confirm: Boolean = false) =
        Move(label, confirm, buildJsonObject {
            put("type", type)
            seat?.let { put(if (type == "show") "target" else "seat", it) }
            card?.let { put("cardInstanceId", it) }
            placed?.let { put("placedId", it) }
            config?.let { put("settings", it) }
        }, revision, code)

    if (game == null) {
        val count = settings.getValue("initialCards").jsonPrimitive.int
        val pool = settings.getValue("pool").jsonObject.string("mode")
        val poolName = when (pool) { "classic" -> "经典"; "chaos" -> "混沌"; else -> "自定义" }
        val sky = if (settings.string("omens") == "false") "关闭" else catalog[settings.string("fixedOmen")]?.name ?: "随机"
        fun option(label: String, key: String, value: JsonElement, fixed: String? = null): Move {
            val next = settings.toMutableMap()
            next[key] = value
            if (key == "omens") {
                next.remove("fixedOmen")
                if (fixed != null) next["fixedOmen"] = JsonPrimitive(fixed)
            }
            return move(label, "configure", config = JsonObject(next))
        }
        add(Section("候场  ·  ${players.size}/4", buildList {
            add(Tile("牌桌设置", "起手 $count 张  ·  $poolName  ·  天象 $sky",
                if (players.size < 4) "邀请好友，四人坐齐后开局" else "等待房主发牌",
                if (host && players.size == 4) listOf(move("开局发牌", "start")) else emptyList()))
            if (host) {
                add(Tile("设置", "起手牌数", "", (0..10).map { option("$it 张", "initialCards", JsonPrimitive(it)) }))
                add(Tile("设置", "牌池", "", listOf("经典" to "classic", "混沌" to "chaos").map { (label, mode) ->
                    option(label, "pool", buildJsonObject { put("mode", mode) })
                }))
                add(Tile("设置", "天象", "", listOf(option("随机", "omens", JsonPrimitive(true)),
                    option("关闭", "omens", JsonPrimitive(false))) + catalog.values.filter { it.kind == "天象" }.map {
                    option(it.name, "omens", JsonPrimitive(true), it.id)
                }))
            }
        }))
    } else {
        add(Section("我的手牌  ·  ${game.hand.size}", buildList {
            val sky = catalog[game.omen]
            add(Tile("牌堆 ${game.deckCount}   /   弃牌 ${game.discardCount}", sky?.let { "天象 · " + it.name } ?: "无天象",
                sky?.detail ?: "", listOf(move("摸一张", "draw"))))
            game.hand.forEach { instance ->
                val entry = catalog.getValue(instance.skillId)
                val id = instance.instanceId
                add(Tile(entry.kind, entry.name, entry.detail, buildList {
                    add(move("公开打出", "show", card = id))
                    players.filter { it.seat != selfSeat }.forEach {
                        add(move("打出 → " + it.nickname, "show", it.seat, id))
                    }
                    players.forEach { add(move("摆到 " + it.nickname + " 面前", "place", it.seat, id)) }
                    players.filter { it.seat != selfSeat }.forEach {
                        add(move("交给 " + it.nickname, "give", it.seat, id))
                    }
                    add(move("弃掉", "discard", card = id, confirm = true))
                }))
            }
        }))
        val table = listOfNotNull(reveal()) + game.placed.map {
            val entry = catalog.getValue(it.skillId)
            Tile(name(it.seat) + " 面前", entry.name, entry.detail, listOf(move("收走", "unplace", placed = it.id)))
        }
        if (table.isNotEmpty()) add(Section("桌面", table))
    }
    add(Section("同桌", players.sortedBy { it.seat }.map {
        val me = selfSeat == it.seat
        Tile("${it.seat + 1} 号位 · " + (if (it.connected) "在线" else "离线") +
            (if (it.seat == hostSeat) " · 房主" else ""), it.nickname + (if (me) "（我）" else ""),
            if (game != null) "手牌 ${it.cardCount} 张" else "", buildList {
                if (game != null && !me && it.cardCount > 0) add(move("抽一张", "take", it.seat))
                if (!me && host) {
                    add(move("设为房主", "transferHost", it.seat, confirm = true))
                    add(move("请离座位", "kick", it.seat, confirm = true))
                }
            })
    }))
    add(Section("房间", listOf(Tile("", "房间管理", "", buildList {
        if (host && game != null) add(move("重新洗牌，开新一局", "restart", confirm = true))
        add(move("离开房间", "leave", confirm = true))
        if (host) add(move("解散房间", "dissolve", confirm = true))
    }))))
    if (game != null) add(Section("对局记录", listOf(Tile("", "本局动态", game.logs.joinToString("\n") { it.text }))))
}
