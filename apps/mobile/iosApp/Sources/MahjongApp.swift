import SwiftUI
import MahjongKit

private final class SavedSeat: NSObject, SeatStore {
    func read() -> String? { UserDefaults.standard.string(forKey: "seat") }
    func write(value: String?) { UserDefaults.standard.set(value, forKey: "seat") }
}

private final class Model: ObservableObject {
    let table = Mahjong(store: SavedSeat(), endpoint: "https://mahjong.linger.host")
    @Published var screen: Screen?
    init() {
        table.observe { [weak self] state in self?.screen = state }
    }
    deinit { table.close() }
}

@main
struct MahjongApp: App {
    @StateObject private var model = Model()
    @Environment(\.scenePhase) private var phase
    var body: some Scene {
        WindowGroup {
            TableView(model: model)
                .onAppear { model.table.resume() }
                .onChange(of: phase) { value in
                    if value == .active { model.table.resume() }
                    if value == .background { model.table.pause() }
                }
        }
    }
}

private let jade = Color(red: 0.06, green: 0.34, blue: 0.28)
private let paper = Color(red: 0.98, green: 0.96, blue: 0.91)
private let gold = Color(red: 0.97, green: 0.82, blue: 0.52)

private struct TableView: View {
    @ObservedObject var model: Model
    @State private var nickname = ""
    @State private var code = ""
    @State private var library = false
    @State private var choice: Move?
    private var table: Mahjong { model.table }

    var body: some View {
        ZStack {
            jade.ignoresSafeArea()
            if let state = model.screen {
                VStack(alignment: .leading, spacing: 14) {
                    HStack {
                        if !state.code.isEmpty {
                            Button("‹ 暂离") { table.home() }.disabled(state.busy)
                            Spacer()
                            ShareLink(item: URL(string: state.invite)!) { Label("邀请好友", systemImage: "square.and.arrow.up") }
                        } else {
                            Text("四人桌").font(.headline)
                        }
                        Spacer()
                        Button("技能图鉴") { library = true }
                    }.foregroundColor(gold)
                    Text(state.code.isEmpty ? "技能麻将" : state.code)
                        .font(.largeTitle.bold()).foregroundColor(paper)
                    Text(state.error.isEmpty ? (state.status.isEmpty ? "线下打麻将，线上出技能" : state.status) : state.error)
                        .foregroundColor(gold)
                    ScrollView {
                        LazyVStack(alignment: .leading, spacing: 14) {
                            if state.code.isEmpty { lobby(state) }
                            ForEach(Array(state.sections.enumerated()), id: \.offset) { _, group in
                                Text(group.name).font(.headline).foregroundColor(gold)
                                ForEach(Array(group.items.enumerated()), id: \.offset) { _, tile in
                                    panel(tile.heading, tile.title, tile.detail) {
                                        actions(tile).disabled(!state.ready || state.busy)
                                    }
                                }
                            }
                        }
                    }.id(state.code)
                }
                .padding(.horizontal, 18)
                .alert(state.reveal?.heading ?? "", isPresented: Binding(
                    get: { state.reveal != nil }, set: { if !$0 { table.dismiss() } }
                )) { Button("知道了") { table.dismiss() } } message: {
                    Text((state.reveal?.title ?? "") + "\n" + (state.reveal?.detail ?? ""))
                }
                .alert("确认" + (choice?.label ?? "") + "？", isPresented: Binding(
                    get: { choice != nil }, set: { if !$0 { choice = nil } }
                ), presenting: choice) { action in
                    Button("确认", role: .destructive) { table.play(move: action) }
                    Button("取消", role: .cancel) {}
                }
            }
        }
        .tint(jade)
        .preferredColorScheme(.light)
        .sheet(isPresented: $library) {
            NavigationStack {
                List(table.library, id: \.id) { entry in
                    VStack(alignment: .leading, spacing: 8) {
                        Text(entry.kind).font(.caption)
                        Text(entry.name).font(.title3.bold()).foregroundColor(jade)
                        Text(entry.detail)
                    }
                }.navigationTitle("技能与天象")
                    .toolbar { Button("完成") { library = false } }
            }
        }
    }

    @ViewBuilder private func lobby(_ state: Screen) -> some View {
        if !state.saved.isEmpty {
            Button(state.status.isEmpty ? "返回房间 " + state.saved : "取消连接") {
                if state.status.isEmpty { table.restore() } else { table.home() }
            }.foregroundColor(gold).disabled(state.busy)
        }
        panel("开始游戏", "入座", "") {
            TextField("昵称", text: $nickname).textFieldStyle(.roundedBorder)
            TextField("房号或邀请链接，开桌留空", text: $code).textFieldStyle(.roundedBorder)
            Button(code.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? "开桌" : "加入房间") {
                table.enter(name: nickname, input: code)
            }.buttonStyle(.borderedProminent).disabled(!state.status.isEmpty)
        }
        Text("四人坐齐后由房主发牌。技能效果由同桌玩家线下执行，反制时直接打出对应技能。").foregroundColor(paper)
    }

    private func select(_ move: Move) {
        if move.confirm { choice = move } else { table.play(move: move) }
    }

    @ViewBuilder private func actions(_ tile: Tile) -> some View {
        if tile.moves.count == 1, let move = tile.moves.first {
            Button(move.label) { select(move) }.buttonStyle(.borderedProminent)
        } else if !tile.moves.isEmpty {
            Menu("选择操作") {
                ForEach(Array(tile.moves.enumerated()), id: \.offset) { _, move in
                    Button(move.label) { select(move) }
                }
            }.buttonStyle(.borderedProminent)
        }
    }

    private func panel<Content: View>(_ heading: String, _ title: String, _ detail: String,
                                      @ViewBuilder content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            if !heading.isEmpty { Text(heading).font(.caption).foregroundColor(.brown) }
            Text(title).font(.title2.bold()).foregroundColor(jade)
            if !detail.isEmpty { Text(detail).lineSpacing(4) }
            content()
        }
        .padding(18).frame(maxWidth: .infinity, alignment: .leading)
        .background(paper, in: RoundedRectangle(cornerRadius: 18))
    }
}
