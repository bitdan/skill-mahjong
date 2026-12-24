package mahjong

import io.ktor.client.*
import io.ktor.client.plugins.websocket.*
import io.ktor.client.request.*
import io.ktor.client.statement.*
import io.ktor.http.*
import io.ktor.websocket.*
import kotlinx.coroutines.*
import kotlinx.serialization.json.*
import kotlin.uuid.Uuid

interface SeatStore {
    fun read(): String?
    fun write(value: String?)
}

internal fun command(move: Move, game: String?, id: String) = buildJsonObject {
    put("actionId", id)
    put("gameId", game)
    put("revision", move.revision)
    put("action", move.body)
}

// One default Socket.IO namespace, Engine.IO v4 WebSocket transport, one outstanding ACK.
class Mahjong(private val store: SeatStore, endpoint: String) {
    private val base = endpoint.trimEnd('/')
    private val http = HttpClient { install(WebSockets) }
    private val scope = MainScope()
    private var observer: ((Screen) -> Unit)? = null
    private var ticket = runCatching { store.read()?.let { json.decodeFromString<Ticket>(it) } }.getOrNull()
    private var room: Room? = null
    private var socket: DefaultClientWebSocketSession? = null
    private var connection: Job? = null
    private var pending: Move? = null
    private var timeout: Job? = null
    private var entering = false
    private var ready = false
    private var active = false
    private var returning = ticket != null
    private var error = ""
    private var reveal: Tile? = null
    val library = catalog.values.toList()

    fun observe(listener: (Screen) -> Unit) {
        observer = listener
        publish()
    }

    private fun publish() {
        val code = room?.code.orEmpty()
        val status = when {
            entering -> "正在入座…"
            pending != null -> "等待确认…"
            ready -> "已连接"
            connection != null -> "连接中…"
            else -> ""
        }
        observer?.invoke(Screen(code, "$base/join/$code", status, error, entering || pending != null,
            ready, room?.sections().orEmpty(), reveal, ticket?.roomCode.orEmpty()))
    }

    fun dismiss() { reveal = null; publish() }
    fun resume() {
        active = true
        if (returning) connect() else publish()
    }
    fun restore() {
        if (!entering && ticket != null) {
            returning = true
            connect()
        }
    }
    fun pause() {
        active = false
        disconnect()
    }
    fun home() {
        if (entering || pending != null) return
        returning = false
        disconnect()
        room = null
        reveal = null
        error = ""
        publish()
    }
    fun close() { observer = null; scope.cancel(); http.close() }

    fun enter(name: String, input: String) {
        if (entering || room != null || connection != null) return
        val code = roomCode(input)
        if (input.isNotBlank() && code == null) {
            error = "请输入 8 位房号或邀请链接"
            return publish()
        }
        if (code != null && ticket?.roomCode == code) return restore()
        if (name.trim().length !in 1..20) {
            error = "昵称需要 1 至 20 个字符"
            return publish()
        }
        entering = true
        error = ""
        publish()
        scope.launch {
            try {
                val response = withTimeout(10000) {
                    http.post("$base/api/rooms" + (code?.let { "/$it/join" } ?: "")) {
                        contentType(ContentType.Application.Json)
                        setBody(buildJsonObject { put("nickname", name.trim()) }.toString())
                    }
                }
                val body = response.bodyAsText()
                if (!response.status.isSuccess()) {
                    error = json.parseToJsonElement(body).jsonObject.string("message") ?: "无法入座"
                } else {
                    val admission = json.decodeFromString<Admission>(body)
                    ticket = Ticket(admission.roomCode, admission.token)
                    store.write(json.encodeToString(ticket))
                    room = admission.snapshot
                    returning = true
                    connect()
                }
            } catch (_: Exception) {
                error = "无法访问服务器，请检查网络后重试"
            } finally {
                entering = false
                publish()
            }
        }
    }

    private fun disconnect() {
        connection?.cancel()
        connection = null
        socket = null
        ready = false
        timeout?.cancel()
        pending = null
    }

    private fun forget(message: String) {
        disconnect()
        returning = false
        ticket = null
        store.write(null)
        room = null
        reveal = null
        error = message
        publish()
    }

    private fun connect() {
        val session = ticket ?: return
        if (!active || connection != null) return
        connection = scope.launch(start = CoroutineStart.LAZY) {
            var backoff = 500L
            while (isActive) {
                try {
                    val url = "ws" + base.removePrefix("http") + "/socket.io/?EIO=4&transport=websocket"
                    val ws = withTimeout(10000) { http.webSocketSession(url) }
                    socket = ws
                    try {
                        while (isActive) {
                            val frame = withTimeout(if (ready) 55000L else 10000L) { ws.incoming.receive() }
                            if (frame !is Frame.Text) continue
                            val text = frame.readText()
                            when {
                                text.startsWith("0") -> ws.send("40" + json.encodeToString(session))
                                text == "2" -> ws.send("3")
                                text.startsWith("42") -> {
                                    val event = json.parseToJsonElement(text.drop(2)).jsonArray
                                    val data = event[1].jsonObject
                                    when (event[0].jsonPrimitive.content) {
                                        "snapshot" -> {
                                            if (!ready) error = ""
                                            accept(data)
                                            backoff = 500L
                                        }
                                        "removed" -> forget(data.string("message").orEmpty())
                                    }
                                }
                                text.startsWith("431[") -> ack(json.parseToJsonElement(text.drop(3)).jsonArray.first().jsonObject)
                                text.startsWith("44") -> {
                                    val data = json.parseToJsonElement(text.drop(2)).jsonObject["data"]?.jsonObject
                                    if (data?.string("code") in listOf("room_closed", "unauthorized", "room_not_found")) {
                                        forget(data?.string("message") ?: "座位已失效")
                                    }
                                    break
                                }
                                text == "41" || text == "1" -> break
                            }
                        }
                    } finally {
                        ws.cancel()
                    }
                } catch (_: Exception) {
                    ensureActive()
                }
                ensureActive()
                ready = false
                socket = null
                timeout?.cancel()
                error = if (pending != null) "操作未确认，请核对最新牌桌" else "连接中断，正在重试"
                pending = null
                publish()
                delay(backoff)
                backoff = (backoff * 2).coerceAtMost(5000)
            }
        }
        connection?.start()
        publish()
    }

    private fun accept(data: JsonObject) {
        val next = json.decodeFromJsonElement<Room>(data)
        val old = room
        if (next.code != ticket?.roomCode || old?.accepts(next) == false) return
        if (old?.game?.id != next.game?.id) reveal = null
        if (old != null && next.game?.lastShown?.id != old.game?.lastShown?.id) reveal = next.reveal()
        room = next
        ready = true
        publish()
    }

    private fun ack(result: JsonObject) {
        val sent = pending ?: return
        timeout?.cancel()
        pending = null
        if (result.string("ok") == "true" && sent.body.string("type") in listOf("leave", "dissolve")) {
            return forget("")
        }
        error = if (result.string("ok") == "true") "" else result.string("message") ?: "操作未通过"
        result["snapshot"]?.let { accept(it.jsonObject) }
        publish()
    }

    @OptIn(kotlin.uuid.ExperimentalUuidApi::class)
    fun play(move: Move) {
        val ws = socket ?: return
        val current = room ?: return
        if (!ready || pending != null) return
        if (move.room != current.code || move.revision != current.revision) {
            error = "牌桌已更新，请重新选择"
            return publish()
        }
        pending = move
        error = ""
        publish()
        val body = command(move, current.game?.id, Uuid.random().toString())
        timeout = scope.launch {
            try {
                withTimeout(6000) {
                    ws.send("421" + buildJsonArray { add("command"); add(body) })
                    awaitCancellation()
                }
            } catch (_: Exception) {
                ensureActive()
                ws.cancel()
            }
        }
    }
}
