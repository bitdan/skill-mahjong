# 技能麻将移动端

Android 使用 Jetpack Compose，iOS 使用 SwiftUI。共享层在 `shared/src/commonMain/kotlin`。现有后端继续管理洗牌、发牌、权限、版本和 PostgreSQL 数据。两个客户端默认连接 https://mahjong.linger.host。

## 云端构建

GitHub Actions 的 Mobile 工作流监听 `feat/kmp-mobile` 和 `main` 上的移动端、卡表或工作流改动。工作流进入默认分支后也可以手动运行。无需本地打包。

- Linux 使用 JDK 17、Gradle 9.4.1、Android SDK 36，临时启动 PostgreSQL 17 和当前仓库的 Node 服务。运行共享单测和四客户端联机测试，通过后生成 Android 调试 APK。
- macOS 使用 XcodeGen 从 `iosApp/project.yml` 生成工程。Xcode 构建阶段通过 Gradle 嵌入 MahjongKit，生成 Apple Silicon 模拟器应用。
- 构建成功后在对应 Actions 运行页的 Artifacts 下载 `skill-mahjong-android` 或 `skill-mahjong-ios-simulator`。保留 14 天。Android 使用临时调试签名，跨构建覆盖安装可能需要先卸载旧包。iOS 产物仅适用于模拟器。真机分发需要 Apple 开发团队和签名配置。

## 共享层

- `Mahjong.kt` 负责 HTTP 入座、Socket.IO 默认命名空间的 WebSocket 连接、心跳、操作确认、重连和座位恢复。连接中断时不自动重发未确认的操作。网络必须支持 WebSocket。
- `Models.kt` 和 `Table.kt` 处理房间快照、权限、目标选择和命令。按服务端版本号与时间戳过滤旧快照。
- `Catalog.kt` 由仓库卡表生成。修改卡表后，在本目录用 Node 24 运行 `node catalog.mjs`，提交生成文件。云端会检查一致性。
- `SeatStore` 只保留最近一个房间的凭证，分别使用应用私有 SharedPreferences 和 UserDefaults。暂离保留座位，主动离开、被请离和解散会清理凭证。手牌和对局历史只在内存中展示。

当前支持粘贴邀请链接或输入房号、系统分享、房主设置起手牌数与经典或混沌牌池、指定天象、对局操作和成员管理。自定义牌池可从网页设置。暂未提供二维码扫码、离线对局或多房间凭证管理。
