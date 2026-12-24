package mahjong

import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.setMain
import kotlin.coroutines.ContinuationInterceptor
import kotlin.test.*

@OptIn(ExperimentalCoroutinesApi::class)
class LiveRoomTest {
    private class Client(url: String) {
        val state = MutableStateFlow<Screen?>(null)
        val table = Mahjong(object : SeatStore {
            var data: String? = null
            override fun read() = data
            override fun write(value: String?) { data = value }
        }, url)

        init {
            table.observe { state.value = it }
            table.resume()
        }

        suspend fun waitFor(check: (Screen) -> Boolean): Screen = withTimeout(15000) {
            state.filterNotNull().first {
                assertEquals("", it.error)
                it.ready && !it.busy && check(it)
            }
        }

        suspend fun play(label: String) {
            val screen = waitFor { screen -> screen.moves().any { it.label == label } }
            table.play(screen.moves().first { it.label == label })
        }

        private fun Screen.moves() = sections.flatMap { it.items }.flatMap { it.moves }
    }

    @Test fun fourSeats() {
        val endpoint = System.getenv("MOBILE_TEST_URL") ?: return
        require(endpoint == "http://127.0.0.1:3000")
        runBlocking {
            Dispatchers.setMain(coroutineContext[ContinuationInterceptor] as CoroutineDispatcher)
            val clients = List(4) { Client(endpoint) }
            val host = clients.first()
            try {
                host.table.enter("房主", "")
                val code = host.waitFor { true }.code
                for (i in 1..3) {
                    clients[i].table.enter("玩家$i", code)
                    clients[i].waitFor { it.code == code }
                }
                host.play("开局发牌")
                clients.forEach { it.waitFor { s -> s.sections.first().name.startsWith("我的手牌") } }
                val before = host.state.value!!.sections.first().items.size
                host.play("摸一张")
                host.waitFor { it.sections.first().items.size == before + 1 }
                host.play("公开打出")
                val titles = clients.map { client -> client.waitFor { it.reveal != null }.reveal!!.title }
                assertEquals(1, titles.distinct().size)
                host.play("解散房间")
                clients.forEach { client ->
                    withTimeout(10000) { client.state.filterNotNull().first { it.saved.isEmpty() && it.code.isEmpty() } }
                }
            } finally {
                clients.forEach { it.table.close() }
                yield()
                Dispatchers.resetMain()
            }
        }
    }
}
