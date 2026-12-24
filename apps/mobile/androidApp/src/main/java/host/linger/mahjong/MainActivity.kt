package host.linger.mahjong

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import mahjong.*

private val jade = Color(0xff105747)
private val paper = Color(0xfffaf6e9)
private val gold = Color(0xfff6cf82)

class MainActivity : ComponentActivity() {
    private lateinit var table: Mahjong
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val prefs = getSharedPreferences("mahjong", MODE_PRIVATE)
        table = Mahjong(object : SeatStore {
            override fun read() = prefs.getString("seat", null)
            override fun write(value: String?) = prefs.edit().putString("seat", value).apply()
        }, "https://mahjong.linger.host")
        var state by mutableStateOf<Screen?>(null)
        table.observe { state = it }
        setContent {
            MaterialTheme(colorScheme = lightColorScheme(primary = jade, surface = paper)) {
                state?.let { screen ->
                    App(table, screen) {
                        val intent = Intent(Intent.ACTION_SEND).setType("text/plain")
                            .putExtra(Intent.EXTRA_TEXT, "技能麻将 · ${screen.code}  ${screen.invite}")
                        startActivity(Intent.createChooser(intent, "邀请同桌"))
                    }
                }
            }
        }
    }
    override fun onStart() { super.onStart(); table.resume() }
    override fun onStop() { table.pause(); super.onStop() }
    override fun onDestroy() { table.close(); super.onDestroy() }
}

@Composable
private fun App(table: Mahjong, state: Screen, share: () -> Unit) {
    var nickname by rememberSaveable { mutableStateOf("") }
    var code by rememberSaveable { mutableStateOf("") }
    var library by rememberSaveable { mutableStateOf(false) }
    var confirm by remember(state.code) { mutableStateOf<Move?>(null) }
    val home = state.code.isEmpty()
    BackHandler(library || !home) { if (library) library = false else table.home() }
    Column(Modifier.fillMaxSize().background(jade).safeDrawingPadding().padding(horizontal = 18.dp)) {
        Row(Modifier.fillMaxWidth().padding(vertical = 8.dp), horizontalArrangement = Arrangement.SpaceBetween) {
            TextButton(onClick = { if (library) library = false else table.home() }, enabled = !state.busy) {
                Text(if (library) "‹ 返回" else if (home) "四人桌  /  技能麻将" else "‹ 暂离", color = gold)
            }
            if (!library) TextButton(onClick = { library = true }) { Text("技能图鉴", color = gold) }
            if (!home && !library) TextButton(onClick = share) { Text("邀请好友", color = gold) }
        }
        Text(if (library) "技能与天象" else if (home) "技能麻将" else state.code,
            color = paper, fontSize = 34.sp, fontWeight = FontWeight.Bold, letterSpacing = 3.sp)
        Text(if (library) "38 种技能  /  12 种天象" else state.error.ifEmpty {
            state.status.ifEmpty { "线下打麻将，线上出技能" }
        }, color = gold, modifier = Modifier.padding(vertical = 12.dp))
        key(library, state.code) {
            LazyColumn(verticalArrangement = Arrangement.spacedBy(12.dp), contentPadding = PaddingValues(bottom = 28.dp)) {
                if (library) {
                    items(table.library) { Panel(it.kind, it.name, it.detail) {} }
                } else if (home) {
                    if (state.saved.isNotEmpty()) item {
                        Button(onClick = { if (state.status.isEmpty()) table.restore() else table.home() },
                            enabled = !state.busy, colors = ButtonDefaults.buttonColors(containerColor = gold, contentColor = jade)) {
                            Text(if (state.status.isEmpty()) "返回房间 " + state.saved else "取消连接")
                        }
                    }
                    item {
                        Panel("开始游戏", "入座", "") {
                            OutlinedTextField(nickname, { nickname = it }, label = { Text("昵称") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                            OutlinedTextField(code, { code = it }, label = { Text("房号或邀请链接，开桌留空") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                            Button(onClick = { table.enter(nickname, code) }, enabled = state.status.isEmpty(),
                                modifier = Modifier.fillMaxWidth().height(50.dp)) { Text(if (code.isBlank()) "开桌" else "加入房间") }
                        }
                    }
                    item { Text("四人坐齐后由房主发牌。技能效果由同桌玩家线下执行，反制时直接打出对应技能。", color = paper) }
                } else {
                    state.sections.forEach { group ->
                        item { Text(group.name, color = gold, fontSize = 18.sp, fontWeight = FontWeight.Bold) }
                        items(group.items) { tile ->
                            Panel(tile.heading, tile.title, tile.detail) {
                                Actions(tile, state.ready && !state.busy) { if (it.confirm) confirm = it else table.play(it) }
                            }
                        }
                    }
                }
            }
        }
    }
    state.reveal?.let { card ->
        AlertDialog(onDismissRequest = table::dismiss, title = { Text(card.heading + " · " + card.title) },
            text = { Text(card.detail) }, confirmButton = { TextButton(onClick = table::dismiss) { Text("知道了") } })
    }
    confirm?.let { choice ->
        AlertDialog(onDismissRequest = { confirm = null }, title = { Text("确认" + choice.label + "？") },
            dismissButton = { TextButton(onClick = { confirm = null }) { Text("取消") } },
            confirmButton = { Button(onClick = { confirm = null; table.play(choice) }) { Text("确认") } })
    }
}

@Composable
private fun Panel(heading: String, title: String, detail: String, content: @Composable () -> Unit) {
    Surface(shape = RoundedCornerShape(18.dp), color = paper, modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            if (heading.isNotBlank()) Text(heading, color = Color(0xff906023), fontSize = 13.sp)
            Text(title, fontSize = 22.sp, color = jade, fontWeight = FontWeight.Bold)
            if (detail.isNotBlank()) Text(detail, lineHeight = 23.sp)
            content()
        }
    }
}

@Composable
private fun Actions(tile: Tile, enabled: Boolean, select: (Move) -> Unit) {
    val actions = tile.moves
    if (actions.isEmpty()) return
    if (actions.size == 1) {
        Button(onClick = { select(actions.first()) }, enabled = enabled) { Text(actions.first().label) }
    } else {
        var expanded by remember(tile) { mutableStateOf(false) }
        Box {
            Button(onClick = { expanded = true }, enabled = enabled) { Text("选择操作  ▾") }
            DropdownMenu(expanded, { expanded = false }) {
                actions.forEach { move ->
                    DropdownMenuItem(text = { Text(move.label) }, onClick = { expanded = false; select(move) })
                }
            }
        }
    }
}
