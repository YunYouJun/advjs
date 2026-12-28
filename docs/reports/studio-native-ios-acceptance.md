# Studio iPhone／iPad 原生 App 验收报告

- 日期：2026-10-21 创建，随各阶段更新。
- 状态：P2 已合入，P3／P4 尾项已在前置分支完成；本轮更新在 `feat/studio-ios-p5-account-agent-cloud` 补齐 P5（账号／AI／云同步合约与 Mock）、P6（分享／通用链接／社区）、P7（性能指标／无障碍／触感／Spotlight／App Intents／iPad 拖放与悬停）及 P8（隐私清单／Info.plist 合规／文档迁移／Archive 签名阻塞实测）。
- 范围：[实施计划](../plans/2026-10-21-studio-native-ios)的验收证据；设计与决策见[设计规格](../specs/2026-10-21-studio-native-ios-design)。
- 边界：本报告只记录实际运行结果。验收以 iOS 模拟器为准（用户 2026-10-21 决定），实机差异列为风险。

## 个人角色库与私有项目文件

2026-12-27。仅在本机 Debug 环境启用云乐坊测试身份。[操作步骤](../guide/studio/personal-library)和[双端回读命令](./2026-12-27-advjs-playtest-and-studio)列出本地服务、Web 及模拟器的启动方式。未连接生产用户或上传到公共存储。

- `build:engine`、`test:engine`（35 项）、`golden`、`build:samples` 和 `build:player` 通过。396 组 Node 与 JavaScriptCore 的返回逐字节一致。Web Studio 全量 803 项通过。StudioKit 开启回环服务后执行 79 项中的 77 项，全部通过。另两项跨端测试 `webHandoff`、`webScene` 需要不同的 Web 项目，分别运行通过。
- StudioKit 验证两个测试身份的角色和项目文件相互隔离，更新使用上次所见的版本，确认后新增的草稿和外部修改会阻止覆盖。角色按 ID 识别，文件改名后沿用原路径，重复 ID 拒绝写入。包含中文、空格和加号的两条相近文件路径可以分别下载和删除。
- 原生 App 通过 `build-for-testing`。`xcodebuild -exportLocalizations` 导出的简体中文 XLIFF 中，21 个新增键逐条匹配，9 个复用键均有译文。原有 768 个 App 词条未改动。全部导出文件中仍有 155 个含源文但没有译文的单元，涉及原有界面、快捷指令、包名和 StudioKit 资源。全量翻译检查未通过。
- [Xcode 26.6 的模拟器测试包构建](https://github.com/YunYouJun/advjs/actions/runs/52062662338/job/160979471062)在生成 dSYM 后移除主程序的本地符号，再对测试包进行临时签名。逐项比较导出符号、比对 dSYM 的 UUID 和校验签名均通过。包含 XCTest 框架和测试插件的 `StudioApp.app` 为 43,432 KB，原上限为 51,200 KB。该打包步骤仅用于 CI 模拟器，不改变本地调试或发布配置。
- [复用该测试包的 CI iPhone 单测](https://github.com/YunYouJun/advjs/actions/runs/52062662338/job/160982735239)通过。StudioKit 共 78 项，依赖本机服务的两项跳过并在本机单独验证。App 的 11 项 Swift Testing 用例通过，限 iPad 的窄窗口用例在 iPhone 上跳过。该次 CI 未运行界面测试。
- [Xcode 27.1 的模拟器测试包](https://github.com/YunYouJun/advjs/actions/runs/52131213611/job/161198771797)通过相同的导出符号、签名、UUID 和体积检查，应用为 21,652 KB。不同版本的 Xcode 打包的测试依赖不同，两次数字不能用于比较发布体积。

2026-12-28 补充界面验收。用独立的回环测试服务运行 App 的登录窗口、角色列表和项目编辑器。界面用例与双仓联调共用客户端代码，服务端各自独立。

- [iPhone 17，iOS 27.2](https://github.com/YunYouJun/advjs/actions/runs/52131213611/job/161200004058) 的两项 XCUITest 均通过。中文深色界面导入「晚潮」。英文浅色界面将「叶晴」存入角色库，在项目中将「晚潮」改名为 `Phone Tide`，确认覆盖后刷新，核对源文件仍含 `custom` 和「渡口的信。」。附件为 `library-iphone-zh-dark`、`library-iphone-en-light`、`library-iphone-confirm`。
- [iPad（A16），iOS 26.5](https://github.com/YunYouJun/advjs/actions/runs/52072019522/job/161010056921) 的两项 XCUITest 通过，分别验证竖屏中文深色导入与横屏英文浅色编辑、确认覆盖、刷新。附件为 `library-ipad-zh-dark`、`library-ipad-en-light`、`library-ipad-confirm`。另一个 390 点窄窗口用例首次运行时把单行加载动画误判为已经加载的单个角色，这张图片未计入验收。后续改为预置两个角色，确认列表前两行同时可见再截图。
- [iPad（A16），iOS 27.2](https://github.com/YunYouJun/advjs/actions/runs/52131213611/job/161215608468) 复跑 3 项全部通过。`library-ipad-compact` 截图中可见「晚潮」「梅子」两行、各自的导入按钮和当前项目的四个角色。深色导入、浅色编辑和确认更新再次通过。与该批界面测试同次调度的独立单测任务取消，未计入上述结果。

本机双仓联调的 iPhone 模拟器实际走到了授权、导入和存入角色，后续编辑与确认更新由上述独立测试服务覆盖。完整的 Web 往返使用 Mac 上的 StudioKit。场景图从同一账号下载后，由 `project.sceneImage` 和 `project.playerConfig` 解析到同一项目内的 WebP 文件。验证了原生图片解码、地址、上传、回读和账号隔离，播放器画面另用 Chromium 检查。未在实体设备验证，也没有把浏览器截图计作 iOS 界面测试。

## 跨平台游戏设置第一阶段

2026-12-23，[播放器设置协议](../specs/2026-12-23-player-settings)在 iOS 27.0 的 iPhone 18 Pro 竖屏和 iPad Pro 11-inch（M5）横屏通过 `ChapterPlaytestUITests/testSavedFixtureShowsBothOfficialActivities`。从齿轮打开原生表单，字号从默认改为大，关闭播放器后重新进入仍为大，确认恢复默认后回到正常。继续进入完整游戏设置、切换语言、切章、存读档和两项官方活动均通过。两端测试附件为 `offline-player-native-settings`、`offline-player-restored-settings` 和 `offline-player-edge-to-edge-settings`。

同日两端复验彩色 SF Symbols 和音量百分比，检查 `offline-player-native-settings`、`offline-player-audio-settings` 附件中的图标留白、分隔线及滑杆对齐。截图为系统默认字号、英文、浅色外观。

客户端 `player-settings`、`settings-tools`、`dialog-bar`、`dialog-controls` 四组共 26 项通过，覆盖宿主能力、非法值、偏好恢复和混音继承。引擎 28 项、StudioKit 59 项（含 389 个 golden 用例对照）、Web Studio 904 项通过。离线播放器构建、根目录类型检查和变更的 TypeScript／Vue 文件 ESLint 通过。未在真机验证音频听感或滑块延迟。

2026-12-23 追加对白预览、半屏与音量验证。上述双分支用例在 iPhone 18 Pro 竖屏和 iPad Pro 11-inch（M5）横屏均通过。核对预览与当前对白一致，手动重播、改字号、关闭后重新进入、调节音乐音量、静音禁用滑杆、恢复原音量和重置。iPhone 默认半屏，展开后字号控件位置上移；iPad 保持居中表单。附件为 `offline-player-native-settings`、`offline-player-expanded-settings`（仅 iPhone）、`offline-player-restored-settings`、`offline-player-music-muted` 和 `offline-player-audio-settings`。客户端对白播放、旁白、设置、操作栏 26 项测试通过。未覆盖窄分屏、深色外观、辅助功能字号和真机听感。

## 跨平台游戏设置第二阶段

2026-12-23，使用同一份 `adv.config.ts` 运行 Web 生产构建和 `adv config --studio`。在 390 像素宽的 Chromium 中分别使用 zh-CN、en-US 和 ja-JP，检查「游戏」页签、剧情分组和本地化字段，修改提示和难度，刷新后保留选值。将导出的文件夹交给 iOS 引擎，在 Chromium 中加载离线播放器并模拟 WebKit 消息通道。三种语言的原生快照均返回预期分组和标签，恢复提示开关及回传难度修改通过。

iOS 27.0 的 iPhone 18 Pro 竖屏和 iPad Pro 11-inch（M5）横屏均通过 `ChapterPlaytestUITests/testSavedFixtureShowsBothOfficialActivities`。原生英文表单的 `offline-player-custom-settings` 附件显示提示已关闭、难度为 Hard、镜头震动已调整。完整 Web 面板的中文与日文截图见 `offline-player-settings-zh` 和 `offline-player-settings-ja`。模拟器未逐一切换系统语言检查原生中文、日文布局。

客户端与项目加载相关测试 223 项、Web Studio 904 项、iOS 引擎 28 项和 StudioKit 59 项通过，包含 389 个 golden 用例对照。未在真机验证，语言覆盖范围为播放器设置，未验证整个 Studio 的本地化。

## 跨平台游戏设置第三阶段

2026-12-23，使用 `tests/fixtures/game-settings/adv.config.ts` 做 Web 生产构建和 Studio 文件夹导出。Chromium 中通过 `setups/main.ts` 注册 `DifficultyPicker`，关闭提示后显示组件，选择困难并保存全局偏好。检查存储确认全局记录只含内置项和提示开关，本作记录只含难度。刷新后难度仍是困难，恢复全局偏好后回到普通，提示仍关闭。

用打包的 iOS 引擎读取同一份导出文件，Chromium 加载离线播放器并模拟 WebKit 消息通道。英文会话改变提示开关，表单字段由两项变成三项。日文新游戏继承提示开关和字号，私有难度使用默认值；中文重开后可以用作品默认值覆盖全局值，并可恢复继承。该检查覆盖全局保存和回传协议，未操作真机，也未在模拟器修改全局偏好记录。

iOS 27.0 的 iPhone 18 Pro 竖屏与 iPad Pro 11-inch（M5）横屏均通过 `ChapterPlaytestUITests/testSavedFixtureShowsBothOfficialActivities`。原生表单初次打开时没有难度控件，关闭提示后出现选择器，可选困难并继续调节滑杆。已核对 `offline-player-custom-settings`、`offline-player-audio-settings` 附件中的原生回退控件、全局保存入口和重置入口。

客户端与项目加载 228 项、Web Studio 904 项、iOS 引擎 28 项、StudioKit 59 项通过，含 389 个 golden 用例对照。引擎压缩后为 697.7 KiB，低于 768 KiB 预算。根目录类型检查、变更的 TypeScript／Vue 文件 ESLint 通过。

2026-12-23 追加图标验收。iPad Pro 11-inch（M5）横屏复跑上述用例通过，`offline-player-custom-settings` 附件显示橙色灯泡、靛蓝柱状图和青色波形。390 像素宽 Chromium 生产构建中核对三项主题图标，三者均已加载且宽度为 19 像素。设置与导出测试 18 项通过。本次图标改动未重跑 iPhone 截图。

2026-12-23 追加原生面板语言切换验收。iOS 27.0 的 iPad Pro 11-inch（M5）横屏通过 `ChapterPlaytestUITests/testSavedFixtureShowsBothOfficialActivities`。从英文 App 的完整游戏面板切换语言，关闭后重新打开原生齿轮，分别断言日文的「完了」「文字サイズ」与中文的「完成」「字体大小」。核对 `offline-player-native-settings-ja` 和 `offline-player-native-settings-zh` 附件中的标题、预览标签、选项和作品分组，当前剧情原文保持不变。此次语言切换用例未在 iPhone 或真机复跑。

## P8 合规、打包门禁与发布检查（N15、N16）

2026-12-06，在 `feat/studio-ios-p5-account-agent-cloud` 分支完成原生 iOS App 合规收口、Archive 实测与切换文档更新：

- **隐私清单与权限声明**：新增 `apps/studio-ios/StudioApp/PrivacyInfo.xcprivacy`（声明 `NSPrivacyTracking = false`、`NSPrivacyCollectedDataTypes = []`，以及 `UserDefaults/CA92.1`、`FileTimestamp/C617.1`、`SystemBootTime/35F9.1`、`DiskSpace/E174.1` 四项 Required-Reason API）；在 `apps/studio-ios/Config/StudioApp-Info.plist` 与 `apps/studio-ios/StudioApp/InfoPlist.xcstrings` 补齐中英文 `NSPhotoLibraryUsageDescription` 与 `NSDocumentsFolderUsageDescription`（与 `NSCameraUsageDescription`、`ITSAppUsesNonExemptEncryption = NO` 同包生效）。经 `plutil -lint` 与 `StudioAppTests.privacyManifestAndComplianceKeys()` 验证通过，已打包产物 `Release-iphoneos/StudioApp.app` 与 `Debug-iphonesimulator/StudioApp.app` 均包含 `PrivacyInfo.xcprivacy`（1,246 B）。
- **App Review 条款逐项复核**：
  - **2.5.2（禁止动态下发可执行代码）**：引擎（`advjs-studio-engine.iife.js`）与离线播放器（`OfflinePlayer.bundle`）随 App 打包，不从网络加载远端 JS，仅支持内置官方插件；通过。
  - **3.1.1（应用内购买与外部充值）**：`AICreditsView` 与 `AgentWorkspaceView` 仅只读展示点数余额／预留／实扣，不包含支付按钮或外部充值链接；通过。
  - **4.8（第三方登录与 Sign in with Apple）**：云乐坊（`yunle.fun`）为开发者自有账号系统，按规格归为「仅使用自有账号系统」例外情形；需待服务端修复 `api.yunle.fun` SSO Ticket 接口后，在提审备注写明自有账号依据或按审核意见补充。
  - **5.1（隐私与数据安全）**：首版不采集遥测、`PrivacyInfo.xcprivacy` 声明空采集列表、权限说明双语齐全、设置页提供原生隐私说明与清除本机缓存入口；通过。
- **Archive 与 TestFlight 上传阻塞实测**：执行 `xcodebuild -project apps/studio-ios/StudioApp.xcodeproj -scheme StudioApp -configuration Release -destination 'generic/platform=iOS' -archivePath .../StudioApp.xcarchive archive` 返回退出码 65：
  `error: Provisioning profile "iOS Team Provisioning Profile: *" doesn't include the Associated Domains capability.` / `doesn't include the com.apple.developer.associated-domains entitlement.`
  本机 Keychain 已配置 `Apple Distribution: Lan Yang (QT792GAY4C)` 证书，但在 Apple Developer Portal／本机 Xcode 中尚未为 `org.advjs.studio` 生成包含 Associated Domains 的正式描述文件，且 App Store Connect 交互上传凭据未授予自动会话；按规则记录为环境阻塞，待用户在 Xcode 开启能力后完成上传与 TestFlight 处理验收。
- **文档与路径切换**：更新 `apps/studio/CAPACITOR.md`、`apps/studio/RELEASE.md` 与 [roadmap.md](../guide/studio/roadmap.md)，保持 Android／Web 说明有效，并通过 `pnpm docs:check`（52 个文件）。

## P7 体验打磨、性能、无障碍与系统集成（N1、N10、N11）

2026-12-06，完成 P7 原生打磨并在 iPhone 18 Pro（iOS 27.0）与 iPad Pro 11-inch (M5)（iOS 27.0）模拟器实测：

- **体验预算与 Release 性能基线**：
  - **产物大小**：`Release-iphoneos/StudioApp.app`（`arm64`）`22128 KB`（`21.6 MB`）；`Release-iphonesimulator/StudioApp.app` `21464 KB`（`21.0 MB`）。
  - **50 章项目打开**（`StudioAppTests.fiftyChapterProjectOpenBudget`）：`0.407 s`（预算 `≤ 1.5 s`）。
  - **试玩内存回落**（Release `AccessibilityAndPerformanceUITests.testPlaytestCycleClockAndMemory`，2 轮均值）：打开到退出后物理内存增量 **`892.928 kB`（`0.87 MB`）**（预算 `≤ +20 MB`），峰值物理内存 `126,143.272 kB`（`123.2 MB`），单轮完整打开关闭耗时 `4.183 s`。
  - **冷启动测量**（Release `testColdLaunchPerformance`，`XCTApplicationLaunchMetric` 3 轮均值）：`5.127 s`（含 `-studioUITesting -studioResetData` 清理目录与 XCUITest XPC 可访问性就绪查询；Debug 均值 `4.966 s`）。
- **无障碍与触感反馈（N11）**：`ProjectRowLabel` 在辅助功能字号下放开行数限制，`LibraryActions` 遵循 `UIAccessibility.isReduceMotionEnabled`；新建项目、保存章节、提案应用／撤销与错误弹窗接入 `.sensoryFeedback`；`testAccessibilityXXXLAndDarkModeCoreFlow` 在 Dark Mode + `UICTContentSizeCategoryAccessibilityExtraExtraExtraLarge` 下走通「新建项目 → 写章节 → 试玩 → 关闭播放器」。
- **系统集成与 iPad 交互（N10）**：新增 `StudioSpotlightIndexer`（项目与角色索引、`CSSearchableItemActionType` 跳转）与 `StudioShortcutsProvider`（`OpenProjectIntent`、`CreateChapterIntent`、`StartPlaytestIntent`）；项目行、概览磁贴、关系图节点、图片控件接入 `.hoverEffect`，`LibraryView`/`SidebarView` 支持 `.advpkg.zip` 与项目目录 `.onDrop` 拖放导入。

| 检查项                                                                                                                    | 环境                      | 结果与说明                                               |
| ------------------------------------------------------------------------------------------------------------------------- | ------------------------- | -------------------------------------------------------- |
| `swift test --package-path apps/studio-ios/Packages/StudioKit`                                                            | macOS                     | 14 套件 59／59 通过                                      |
| `simulator-session.mjs --only iphone -- test -only-testing:StudioAppTests`                                                | iPhone 18 Pro（iOS 27.0） | 11／11 通过（含隐私清单、Spotlight 解析、50 章性能预算） |
| `simulator-session.mjs --only iphone -- test -configuration Release -only-testing:.../AccessibilityAndPerformanceUITests` | iPhone 18 Pro（Release）  | 3／3 通过（XXXL+Dark 闭环、冷启动、试玩耗时与内存指标）  |
| `simulator-session.mjs --only ipad -- test -only-testing:StudioAppUITests/IPadLayoutUITests`                              | iPad Pro 11-inch（M5）    | 1／1 通过（三栏＋多窗口＋试玩＋横竖屏切换，64.465 s）    |

## P6 分享、通用链接与社区（N9）

2026-12-06，在 `feat/studio-ios-p5-account-agent-cloud` 分支继续完成 P6 原生分享、通用链接与清单内社区能力：

- **规范 HTTPS 链接与通用链接（M06／M03）**：在 `apps/studio/public/.well-known/apple-app-site-association` 的 `applinks.components` 补充 `/share/*`、`/s/*`、`/creator/*`（同时覆盖 `QT792GAY4C.org.advjs.studio` 与 `QT792GAY4C.org.advjs.studio.dev`）；`StudioKit/Share/` 新增 `StudioUniversalLink.swift`（`StudioCanonicalLinks` 固定 `https://studio.advjs.org`，严格拒绝非 HTTPS、未知域名及路径遍历）。
- **原生分享卡片与二维码（K05／M06）**：`StudioApp/Share/` 新增 `QRCodeGenerator.swift`（Core Image 离线生成高清二维码）与 `ProjectShareSheet.swift`（展示规范 HTTPS 链接、系统分享面板、短链 `/s/:code` 生成，以及基于 `ImageRenderer` 导出 2× PNG 分享卡片 `ProjectShareCardView`），并接入项目概览「Share Project & QR…」。
- **通用链接原生承接与社区中心（M01–M07／N9）**：`UniversalLinkSheet.swift` 与 `RootView.swift` 的 `.onOpenURL`（及 Debug 启动参数 `-studioOpenURL`）原生承接 `/share/:projectId`（支持直接跳转本地同名项目或展示线上作品摘要与 Web 回落链接）、`/s/:code`（解析目标并跳转）、`/creator/:uid`（展示创作者档案与作品列表）；`CommunityHubView.swift` 原生提供市场浏览筛选／详情／评价／举报、云端作品集公开开关、创作者数据分析、收件箱通知及写操作登录守卫。
- **协作边界说明（X06）**：依据 P0 架构决策 4，首版在客户端与文档明确声明保持本地文件为唯一真源，暂不迁移基于 CloudBase 实时监听的多端 Yjs 协同房间，并引导使用 iCloud Drive 原地协作、云端同步快照、`.advpkg.zip` 与规范 HTTPS 分享链接替代；JavaScriptCore 端 Yjs CRDT 二进制收敛能力已在 P0 验证保留。

| 检查项                                                                     | 环境                             | 结果与说明                                                                                                                                                                                              |
| -------------------------------------------------------------------------- | -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `swift test --package-path apps/studio-ios/Packages/StudioKit`             | macOS                            | 14 套件 59／59 通过（含新增 `ShareAndCommunityTests` 3／3）                                                                                                                                             |
| `simulator-session.mjs --only iphone -- test -only-testing:StudioAppTests` | iPhone 18 Pro（iOS 27.0）        | 8／8 通过（含 `shareQRAndCardRendering` 验证二维码与 `ImageRenderer` 分享卡片导出）                                                                                                                     |
| `ShareAndUniversalLinkUITests`（`-studioMockAccount`）                     | iPhone 18 Pro（iOS 27.0）        | 2／2 通过（验证项目规范分享链接、二维码、分享卡片、短链生成、社区中心／协作边界以及 `/share/:projectId`、`/s/:code`、`/creator/:uid` 原生路由；附件 `p6-project-share-card`、`p6-community-hub`）       |
| 真实线上通用链接点击                                                       | Live HTTPS（`studio.advjs.org`） | **待部署生效**：新增 `/share/*`、`/s/*`、`/creator/*` AASA 规则须待合并入 `dev` 并部署到 `https://studio.advjs.org/.well-known/apple-app-site-association` 后方可在未传 `-studioOpenURL` 时由系统直唤。 |

## P5 账号 SSO、托管 AI 与云端工作副本同步（Mock／合约与真实环境分离记录）

2026-12-04，在分支 `feat/studio-ios-p5-account-agent-cloud`（基于 `feat/studio-ios-p4-saves-inspector-standalone@001dd2eb`）实现 P5 账号、托管 AI 与云端工作副本能力，并将 Mock／合约测试与真实环境可达性校验分开记录：

### 实现范围

- **Entitlements 与账号 SSO（Keychain + PKCE + Ed25519 JWKS）**：新增 `apps/studio-ios/Config/StudioApp.entitlements`（仅绑定 `StudioApp` 主目标的 Debug/Release，声明 `webcredentials:studio.advjs.org` 与 `applinks:studio.advjs.org`）。`StudioKit/Identity/` 实现 `SSOConfiguration.studioProduction()`、`SSOTransaction`（PKCE S256 + nonce）、`IdentityAssertion`（使用 `CryptoKit` Curve25519 对 `https://api.yunle.fun/sso-ticket` 的 Ed25519 JWKS 在写入 Keychain 与兑换 `signin/custom` 之前验签）、`KeychainVault`（`AfterFirstUnlockThisDeviceOnly`、`Synchronizable = false`、`IdentitySession` `description` 脱敏）、`CloudbaseIdentityAPI` 与 `YunleWebAuthentication`（`ASWebAuthenticationSession` `.https(host: "studio.advjs.org", path: "/auth/callback")`）。
- **托管 AI（`@advjs/agent` v1／v2 与 SSE 恢复）**：`StudioKit/Agent/` 实现 v1 与 v2（`applicationId: "advjs-studio-web"`）协议客户端、跨 UTF-8 分片安全的 `AgentSSEParser`、`AgentLineDiff`、全局任务轨 `AgentCoordinator`（支持 `Last-Event-ID`/`cursor` 自动重连、`scenePhase == .active` 与 `NWPathMonitor` 断网恢复对账）及「我的 → AI 服务与点数」只读页面 `AICreditsView`（仅显示可用／预留／实扣点数，严格遵守 App Review 3.1.1 无任何购买或充值外链）。
- **Live Activity 评估记录**：首版已评估 WidgetKit / ActivityKit Live Activity 与前景／重连对账的投入产出比——当前托管 AI 单次创作任务耗时多在数秒至数十秒内完成，作者大多停留在编辑器内等待结果并随即审阅提案；且增加 Live Activity 需新建 Widget Extension Target 与 App Group 共享状态并接受 Xcode Signing 审核。决定首版采用 `AgentCoordinator` 全局任务轨 + 断网／切后台恢复对账，不在首版增加 Live Activity 扩展，待后续长时长配音或批量剧集生成上线时再单独评估。
- **原生 Diff 审阅与事务撤销（`I03`）**：`ProjectSession` 新增只读内存预览 `previewProposal(patches:)`（确认前不写入磁盘）、事务写入与失败回滚 `applyProposal(summary:patches:)`（调用 `@advjs/core` `project.applyPatches`），以及多文件还原 `undoLastProposal()`。
- **云端工作副本与场景图片发布（`W12`／`W13`／`K08`）**：`StudioKit/Cloud/` 实现与 Web Studio `classifySyncCandidates` 一致的分类器、`ManagedCloudAssetsClient`（经 CloudBase 网关 `v1/functions/advjsAssets` 获取短时上传／下载授权并对 COS 执行 `PUT`/`GET`，不在端内保留永久密钥）、`ProjectCloudSyncView`（逐文件冲突选择保留本地／云端／跳过）、「我的 → 云端同步」（工作副本列表与下载并自动启用保存上传）及场景背景图一键「发布到云端」。

### 1. 合约与 Mock 验证（已通过）

所有本地模拟器运行均经 `apps/studio-ios/scripts/simulator-session.mjs` 串行执行（Xcode 27.2 Build `27B52`，`iPhone 18 Pro`，iOS 27.0）：

| 检查项                                                                                                                                        | 环境                      | 结果                                                                                                                                                                                                   |
| --------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `swift test --package-path apps/studio-ios/Packages/StudioKit`                                                                                | macOS                     | 13 套件 56／56 通过（含 `IdentityTests`、`AgentContractTests` 复用 `packages/agent/src/contracts/fixtures/agent-runtime-v1.json`、`CloudSyncTests`）                                                   |
| `simulator-session.mjs --only iphone -- test -scheme StudioKit`                                                                               | iPhone 18 Pro（iOS 27.0） | 13 套件 56／56 通过                                                                                                                                                                                    |
| `simulator-session.mjs --only iphone -- build-for-testing -project StudioApp.xcodeproj -scheme StudioApp`                                     | iPhone 18 Pro（iOS 27.0） | 通过（验证 `StudioApp.entitlements` 签名与编译零错误）                                                                                                                                                 |
| `StudioAppTests`                                                                                                                              | iPhone 18 Pro（iOS 27.0） | 6／6 通过                                                                                                                                                                                              |
| `AccountAgentCloudUITests.testAccountAICreditsProposalApplyAndUndo`（`-studioMockAccount`）                                                   | iPhone 18 Pro（iOS 27.0） | 通过（验证只读 AI 点数页无购买入口、全局任务轨、未确认不落盘、Diff 审阅、应用修改与一键撤销逐字节还原；附件 `native-ai-credits-readonly`、`native-ai-task-rail-completed`、`native-ai-proposal-diff`） |
| `AccountAgentCloudUITests.testAgentReconnectRecoveryAndCloudSync`（`-studioMockAccount -studioMockAgentDisconnect -studioMockCloudConflict`） | iPhone 18 Pro（iOS 27.0） | 通过（验证 SSE 断线自动重连恢复完成提案，以及基线同步后双端修改触发 `README.md` 冲突并完成解决；附件 `native-cloud-sync-conflict`）                                                                    |
| `pnpm docs:check`                                                                                                                             | macOS                     | 文档检查通过                                                                                                                                                                                           |

### 2. 真实环境可达性与人工登录阻塞记录

| 检查项                                                             | 环境                                     | 结果与状态                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ------------------------------------------------------------------ | ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `node apps/studio-ios/sso/verify-deployment.mjs`                   | Live HTTPS（`studio.advjs.org`）         | 5／5 通过（AASA 与 `/auth/callback` 静态回调资产在线）                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `node apps/studio-ios/sso/verify-registry.mjs`                     | Live HTTPS（`api.yunle.fun/sso-ticket`） | **服务端 404 阻塞（2026-12-05 实测）**：PR #78 阶段曾 5／5 通过；2026-12-05 模拟器实测点击登录后 `www.yunle.fun/auth/sso` 显示「暂时无法登录 / SSO 请求未获授权」。实测 `GET https://api.yunle.fun/health` 返回 `200 {"ok":true,"service":"yunlefun-finance-api"}`，但 `POST https://api.yunle.fun/sso-ticket`、`POST https://api.yunle.fun/v1/auth/sso/tickets`（当前 `www.yunle.fun/auth/sso` 前端调用路径）及对应 `/.well-known/jwks.json` 均返回 `404 {"error":"not_found"}`，需云乐坊服务端恢复或确认正式 SSO 票据网关路由。 |
| `curl -sf https://api.yunle.fun/sso-ticket`（JWKS）                | Live HTTPS（`api.yunle.fun`）            | **服务端 404（2026-12-05 复测）**：此前返回 Ed25519 公钥 `kid: "sso-identity-2026-07-29"`；当前随 `api.yunle.fun` 切换返回 `404 {"error":"not_found"}`。                                                                                                                                                                                                                                                                                                                                                                          |
| 真实云乐坊账号系统浏览器登录、实扣点数 AI 任务及实传 `advjsAssets` | iPhone 模拟器 + 真实线上服务             | **双重复测阻塞**：① 本次已在客户端通过 Debug 专属 `StudioAppDebug.entitlements`（`?mode=developer`）与 `ASWebAuthenticationSession` 错误透传修通系统弹窗与 `www.yunle.fun` 授权页拉起（`9f6d7850`）；② 因线上 `api.yunle.fun` 票据与 JWKS 路由当前 404，需待云乐坊服务端恢复／确认 `/v1/auth/sso/tickets` 或 `/sso-ticket` 路由后，再由用户本人完成真实账号授权闭环。                                                                                                                                                             |

## 原生 iOS CI 稳定性加固（音频导入与 UI 复测）

2026-12-04，基于 `dev@4a087adb`（分支 `fix/studio-ios-audio-uitest-stability`）排查 GitHub Hosted `macos-26` Runner 上 `AudioAuthoringUITests.testFilesMusicReviewBindingAndReopenedPlaytest` 偶发超时：

- **第 50 行等待 `audio-save-metadata` 可保存超时**：`ProjectAudioImport.read(_:)` 原先通过 `AVAudioPlayer(data:)` 与 `player.prepareToPlay()` 校验音频并读取时长，在无音频输出硬件的 CI 模拟器虚拟机上可能卡住或失败；同时 `chooseLocalFile` 在点击 Files 文件行后未确认 `UIDocumentPickerViewController` 已关闭。已将 `ProjectAudioImport.read(_:)` 改为基于 `AVAudioFile` 与 `AVAudioPCMBuffer` 的纯软件容器解码校验（通过临时文件读取并验证采样率、帧数和时长，保留安全作用域与 64 MiB 限制），并在 UI 测试中补齐文件选择器退出／进入目录确认及异常弹窗诊断。
- **第 294 行点击 `music-bind` 后未弹出 `music-apply-binding`**：CI 失败时的辅助功能树显示 `music-bind` 虽已启用且 `isHittable == true`，但位于 `{16.0, 863.0}, {370.0, 52.0}`（`874 pt` 窗口底部 Home Indicator 安全区之下），导致点击被系统吞掉。已在 `AudioAuthoringUITests` 中用可控拖拽和窗口／容器安全带检查替代全屏 `swipeUp()`/`swipeDown()`，并在审核通过导致表单行高变化后重新居中 `music-bind`。

本地 Xcode 27.2（27B52）、iOS 27.0 模拟器经 `apps/studio-ios/scripts/simulator-session.mjs` 串行复测结果：

| 检查项                                                           | 环境                               | 结果                                                         |
| ---------------------------------------------------------------- | ---------------------------------- | ------------------------------------------------------------ |
| `node --test apps/studio-ios/scripts/simulator-session.test.mjs` | macOS                              | 26／26 通过                                                  |
| `swift test --package-path apps/studio-ios/Packages/StudioKit`   | macOS                              | 9 套件 43／43 通过                                           |
| `simulator-session.mjs --only iphone -- test -scheme StudioKit`  | iPhone 18 Pro（iOS 27.0）          | 9 套件 43／43 通过                                           |
| `testFilesMusicReviewBindingAndReopenedPlaytest` 连续 3 次       | iPhone 18 Pro（iOS 27.0）          | 3／3 通过（132.8 s、114.1 s、113.2 s）                       |
| 完整 `AudioAuthoringUITests`                                     | iPhone 18 Pro（iOS 27.0）          | 4／4 通过（90.2 s、140.6 s、137.2 s、112.5 s；总计 480.6 s） |
| `testFilesMusicReviewBindingAndReopenedPlaytest`                 | iPad Pro 11-inch（M5）（iOS 27.0） | 1／1 通过（157.9 s）                                         |

## P3／P4 尾项、存档槽、Inspector 与独立部署包验证

2026-12-04，在 `feat/studio-ios-p4-saves-inspector-standalone` 分支（基于 `fix/studio-ios-audio-uitest-stability@44aefe37`）完成 P3／P4 尾项，所有本地模拟器测试均经 `apps/studio-ios/scripts/simulator-session.mjs` 串行运行（macOS Apple Silicon、Xcode 27.2 Build `27B52`、iOS 27.0 模拟器 `iPhone 18 Pro` 与 `iPad Pro 11-inch (M5)`）：

- **独立部署包导出（W06）**：在 `@advjs/core/project` 抽出无浏览器／Node 全局依赖的 `createStandaloneBundleShell`（Web Studio 与 `apps/studio-ios/engine` 的 `package.standalone` 共用），原生项目工具栏 `ExportMenu` 提供「Share Standalone Bundle…」与「Save Standalone Bundle to Files…」。
- **试玩存档槽与 Runtime Inspector**：扩展 `apps/studio-ios/player` Bridge v1（`snapshot`、`restore`、`inspect` 与有界 100 条执行轨迹）；新增 `PlaytestSaveStore`（1–6 槽位及 `programDigest` 不一致拦截）、`PlayerSaveSlotsView`、`PlayerInspectorView`（变量、舞台、选项、checkpoint、trace、诊断与脱敏 JSON 调试报告分享）与重启确认交互。
- **TextKit 2 章节编辑与诊断**：修复 `StudioCommands` 与 UIKit `⌘F` 冲突（`Find Projects` 改为 `⇧⌘F`）并移除第二个 `WindowGroup` 上重复的 `.commands` 挂载；在 `AdvScriptTextView` 与 `ChapterEditorView` 补齐行内诊断下划线（`nonisolated` + `OSAllocatedUnfairLock` 的 `HighlightState` 挂载在 `Coordinator` 上）及 `@`／`【` 实时引用补全条。
- **原生分支图、故事统计、CG 画廊与世界事件**：在 `@advjs/core/project` 复用 `analyzeBranches` 暴露引擎操作 `chapter.branchGraph`，以 SwiftUI `Canvas` + 缩放手势 + VoiceOver 替代列表实现 `BranchGraphView`，并补齐 `StoryStatsView`、`CgGalleryView`、`ContentListView` 滑动删除／上下文菜单及 `ProjectWorldView` 世界事件／时间线／角色日记与 RFC 4180 CSV 导出（受服务端能力门控的自动生成保持 fail-closed 与空状态提示）。

| 检查项                                                                                                                          | 环境                               | 结果                                                                            |
| ------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- | ------------------------------------------------------------------------------- |
| `pnpm exec eslint`（7 个改动 TS／Vue 文件）                                                                                     | macOS                              | 0 错误、0 警告                                                                  |
| `pnpm prepare:workspace studio-ios && pnpm -C apps/studio exec vitest run`                                                      | macOS                              | 通过                                                                            |
| `pnpm -C apps/studio-ios build:engine && test:engine && golden && build:player`                                                 | macOS                              | 引擎 764.9 KiB（≤ 768 KiB）；`test:engine` 28／28 通过；golden 与播放器构建通过 |
| `pnpm typecheck && pnpm -C apps/studio exec vue-tsc --noEmit`                                                                   | macOS                              | 通过                                                                            |
| `swift test --package-path apps/studio-ios/Packages/StudioKit`                                                                  | macOS                              | 10 套件 47／47 通过                                                             |
| `simulator-session.mjs --only iphone -- test -scheme StudioKit`                                                                 | iPhone 18 Pro（iOS 27.0）          | 10 套件 47／47 通过                                                             |
| `simulator-session.mjs --only iphone -- test -project StudioApp.xcodeproj -scheme StudioApp -only-testing:StudioAppTests`       | iPhone 18 Pro（iOS 27.0）          | 6／6 通过（含 TextKit 2 排版与诊断下划线单测 `advScriptTextViewLayout()`）      |
| `ChapterPlaytestUITests`（含 `@ye` 补全、诊断跳转、1 号槽存读档、Inspector、Branch Graph、Story Stats、CG Gallery、官方双活动） | iPhone 18 Pro（iOS 27.0）          | 5／5 通过（332.5 s）                                                            |
| `ContentAuthoringUITests`（含滑动删除确认 `testSwipeToDeleteContentEntry`）                                                     | iPhone 18 Pro（iOS 27.0）          | 2／2 通过（88.9 s）                                                             |
| `IPadLayoutUITests` + `testSavedFixtureShowsBothOfficialActivities`（双窗口 `⌘R` 与竖屏布局）                                   | iPad Pro 11-inch（M5）（iOS 27.0） | 2／2 通过（201.4 s）                                                            |

验收项进展（N4／N5／N6／N10）：N4（内容 CRUD／滑动删除／上下文菜单／音频／图片导入与封面 W07）已由 `StudioKit`、`ContentAuthoringUITests` 与 `AudioAuthoringUITests` 覆盖；N5（TextKit 2 高亮、行内诊断下划线与跳转、`@`/`【` 补全、查找替换、撤销重做、快捷键）已由 `StudioAppTests` 与 `ChapterPlaytestUITests` 覆盖；N6（离线双官方插件试玩、存读档往返、Inspector 报告导出）已通过，其中 Release 首帧 ≤ 2.0 s 性能复测与内存基线归入 P7 Instruments 基线集中测量；N10（iPad 三栏、多窗口 `⌘R`、竖屏／窄窗与菜单命令）已通过 `IPadLayoutUITests`。

另记录 PR #118（`runs/47268944017`）在 GitHub Hosted `macos-26` Runner 上的执行情况：`StudioKit on iPhone` 与 `StudioAppTests on iPhone` 均成功，`UI tests on iPhone` 在运行 70 分钟后（总计 82 分钟）因 runner 中断结束且未保留日志／artifact；已在 `.github/workflows/ci.yml` 为三步 XCUITest 命令补充 `-test-timeouts-enabled YES -default-test-execution-time-allowance 300 -maximum-test-execution-time-allowance 600` 防止单测卡死拖垮整机队列。

## 试玩启动与模板图标

2026-11-20，以 `11d1c850` 为基线。模板列表使用系统色区分 SF Symbols，名称和选中勾选保留。试玩过程中，线性进度条显示当前启动步骤，首节点回报后收起。首次加载直接将随包 HTML 交给 WebKit，入口 URL、CSP 和项目媒体 scheme 继续使用原有边界。随 App 版本更新的内容规则使用已编译版本。

在 iPad Pro 11-inch（M5）、iOS 27.0、Xcode 27.1 的 Release 宿主测试中，用同一保存夹具对照原 scheme 请求和随包 HTML 响应。每个样本创建新的非持久 WebView，计时从 `PlayerSession.open()` 到首节点回报，覆盖 WebView 配置与规则准备。两次运行分别从两种方式首开，同进程内交叉重开。此取样使用宿主测试的就绪轮询。

| 开启方式          | App 进程内首开 | 同进程后续重开 |
| ----------------- | -------------: | -------------: |
| 原 scheme 请求    |         3.69 s |    0.83–0.86 s |
| 直接提供随包 HTML |         1.97 s |    1.30–1.32 s |

八次采样均到达首节点且页面 URL 保持原入口，日志也观察到本地媒体的 206 应答。首开样本缩短 1.72 秒，原请求的重开样本更快。观察次数有限。

使用正式 App 运行双分支夹具，iPhone 和 iPad Release 均通过，覆盖启动进度、首节点、选择支、切章、两种官方插件和关闭。按既有「发起导航到首节点」口径，本轮 iPhone 为 7.02 秒，iPad 为 39.10 秒。iPad 约 37.65 秒后才收到文档提交，中途出现超时提示，随后同一次启动恢复。完整流程仍有长尾，2 秒目标仍待验证。两设备的结果包 `startup-ui-iphone.xcresult` 和 `startup-ui-ipad.xcresult` 含 `new-project-template-icons` 及 `offline-player-startup-progress` 附件。 两设备另通过模板表单的简体中文深色检查，附件 `new-project-template-icons-zh-dark`。独立的 iPad 窄窗口尚待实测。

证据保存在 `apps/studio-ios/evidence/player-startup-2026-11-20/`。对照记录为 `launch-comparison-ipad.xcresult`、`launch-comparison-reversed-ipad.xcresult` 及对应日志。仅供复现实验的 Swift 入口和 A/B 改动也保存在证据目录。

### 试玩顶部工具栏

2026-11-20，试玩顶部换用 SwiftUI 系统导航工具栏。关闭独立显示，后退与菜单共享系统 Liquid Glass 背景。iPhone 18 Pro 和 iPad Pro 11-inch（M5）在 iOS 27.0 模拟器上各通过两项 Release 检查，覆盖英文浅色双分支试玩和简体中文深色工具栏。验证了启动进度、切章、后退、从灯塔重开至开场及关闭。iPad 使用横屏全屏窗口，窄窗尚待实测。

`apps/studio-ios/evidence/player-glass-2026-11-20/` 中的 `toolbar-iphone.xcresult` 和 `toolbar-ipad.xcresult` 均含浅色截图 `offline-player-startup-progress`、`saved-offline-fixture-dialogue` 及深色截图 `player-glass-loading-zh-dark`、`player-glass-ready-zh-dark`、`player-glass-menu-zh-dark`。`PlayerGlassAppearanceProbe.swift` 保留了临时深色检查用例。

同日将试玩场景延伸到工具栏和状态栏后方。游戏选择、设置与活动面板按舞台方向使用安全区，场景和对白渐变连续铺到窗口边缘。iOS 27.0 的 iPhone 18 Pro 竖屏和 iPad Pro 11-inch（M5）横屏 Release 双分支试玩均通过，检查了 WebView 延伸、工具栏与设置按钮的位置、打开和关闭设置，以及后续切章和分支操作。见 `apps/studio-ios/evidence/player-immersive-2026-11-20/` 的 `immersive-iphone.xcresult` 和 `immersive-ipad.xcresult`，截图 `saved-offline-fixture-chapter-back` 和 `offline-player-edge-to-edge-settings`。

### iPhone Duo 半折叠试玩

2026-11-20，使用 Xcode 27.1 的 Device Hub 和现有 iOS 27.1 Duo 模拟器验证 Release 版。外屏启动后切到半折叠，书本形态左侧显示场景和立绘，右侧显示当前对白、分支与控件。旋转到桌面形态后，同一分支上下重排。进入星图活动后展开，活动继续显示。在展开态将旋转值调为 42°、比对率为 30%，随后合上并转回竖屏，两项数值保持一致。

手动检查截图位于 `apps/studio-ios/evidence/player-duo-2026-11-20/`，包括 `duo-book-dialogue.png`、`duo-book-choice.png`、`duo-tabletop-choice.png`、`duo-open-activity.png` 和 `duo-outer-activity.png`。

闭合态 Duo 和 iOS 27.0 的 iPhone 18 Pro 均通过 Release 双分支自动回归，覆盖设置、切章、后退、重开和官方活动。两个结果包分别为 `final-duo.xcresult` 和 `final-iphone.xcresult`，均含 `saved-offline-fixture-dialogue` 及 `offline-player-edge-to-edge-settings` 附件。

### 游戏内按钮与滑杆

2026-11-20，iOS 试玩分支使用游戏的选项样式，官方星图和文明活动使用可配置的主题颜色、圆角与按钮状态。星图滑杆保留 HTML range 的交互语义，并按活动面板宽度排列。iOS 27.1 Duo 书本形态手动检查了分支按钮、折痕避让、单列滑杆、数值和确认状态。从 64% 拖至 99% 后点击确认，进入「星图已经校准。」对白。截图 `duo-book-choices.png` 和 `duo-book-star-map.png` 在 `apps/studio-ios/evidence/player-control-style-2026-11-20/`。

同一构建的 Duo 外屏 Release 双分支自动回归通过。`pane-duo.xcresult` 含 `saved-offline-fixture-star-map` 和 `saved-offline-fixture-civilization` 附件。活动组件和插件 4 项、共享客户端 17 项、Node 引擎 26 项、StudioKit 41 项、Web Studio 898 项通过，386 个 golden 用例无差异。

### 试玩语言

2026-11-20，在 iOS 27.1 Duo 外屏以 Release 版验证试玩设置默认沿用 Studio 的英文 App 语言。点击翻译图标可切至简体中文，再切回英文并继续进入两个官方活动。星图和文明使用英文控件，作品的中文对白和分支保留原文。组件测试也验证了语言切换会保留星图滑杆值与文明表单状态。Duo 的 WebKit 自动化会返回偏离视口的翻译按钮坐标，测试在确认按钮标签后点击实际触控位置。

`apps/studio-ios/evidence/player-language-2026-11-20/language-duo.xcresult` 含 `offline-player-edge-to-edge-settings`、`offline-player-settings-zh`、`saved-offline-fixture-star-map` 和 `saved-offline-fixture-civilization` 附件。

### 中文试玩界面与窄面板

2026-11-20，设置的分段选项和单选项共用选中反馈，亮暗与语言复用游戏图标按钮。设置按实际面板宽度换行，离线试玩也能显示存读档和重置菜单。星图使用简短的触控提示，对齐双滑杆，并让底部操作随内容滚动。星图与文明活动保留各自的配色与游戏元素。

Chromium 的 320px 模拟折叠分区检查覆盖 44px 选项触控区、键盘切换中英文及英文面板无横向溢出。Duo 外屏按 Release 双分支流程复测，结果包 `apps/studio-ios/evidence/player-zh-design-2026-11-20/zh-design-duo.xcresult` 含 `offline-player-settings-zh`、`saved-offline-fixture-star-map` 和 `saved-offline-fixture-civilization` 附件。

## 正式播放器与草稿试玩复测

2026-11-20 从 `dev@3dc4af9e` 的独立检出复测。PR #109 已在 `db80235d` 合入，其[原生 CI](https://github.com/YunYouJun/advjs/actions/runs/44476769550/job/135400790189)通过。采用星图关闭坐标回退的 #110 原生回归也[通过](https://github.com/YunYouJun/advjs/actions/runs/44581648417/job/135765857846)。本轮播放器改动为 `56fa9fca`、`0ac052ea` 和 `1b2bb422`，诊断回跳修复为 `eaddac0d`，iPad 窗口快捷键修复为 `09e15bab`，双分支夹具与 UI 用例见 `6688a350`、`4331ccd6` 和 `49f4e8a8`。文档提交 `3dc4af9e` 的 [CI](https://github.com/YunYouJun/advjs/actions/runs/44595125414) 按路径跳过原生任务。本轮使用 Xcode 27.1 和共享 iPhone 18 Pro、iPad Pro 11-inch（M5）的 iOS 27.0，通过 `simulator-session.mjs` 串行执行 Release XCTest。

### 用例与证据

| 用例                                             | 结果                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 章节表单与源码、健康诊断跳转（#93、#94）         | #109 已有章节保存及中文、emoji 后的行列定位证据，见下节。本轮 StudioKit 41 项通过，包括正文与未知字段保留、UTF-16 位置、草稿及已保存快照、冲突和重开。iPhone Release 的章节保存与健康诊断回跳通过，用时 52.8 秒和 28.8 秒。iPad 基线的 `testChapterSavePreservesFormAndSource` 在新建章节弹窗提交后停住，随后 XCTest 读取辅助功能快照挂起。留存 `baseline-ipad-chapter-ui.png` 和 `baseline-ipad-xcode.log`。                                                                                |
| 双分支保存夹具、章节切换、后退及重开（#98、#99） | iPhone 和 iPad Release 的最终双分支用例均通过。对白、立绘、BGM 206、切章、后退、重开、`civilization` 初始化、`star-map` 及关闭均有证据。见 `final-release-fixture-iphone.xcresult`、`final-release-fixture-ipad.xcresult`，截图 `saved-offline-fixture-dialogue`、`saved-offline-fixture-chapter-back`、`saved-offline-fixture-civilization`、`saved-offline-fixture-star-map`。独立 WebKit 浏览器和共享 Runtime 亦通过两支及变量验证，见 `player-webkit-smoke.log`、`fixture-runtime.log`。 |
| 取消、以草稿试玩、保存并试玩，关闭后定位（#99）  | iPhone Release 从模板创建并写章。取消保持文件字节，草稿显示新对白、可以选择灯塔分支，关闭回到原光标且磁盘仍是原字节。保存并试玩写入新正文和两个选项，随后播放器在 WebKit 导航前超时。见 `final-release-draft-iphone-xcode.log`、`final-release-saved-chapter.log`、剪辑 `draft-to-branch-demo.mp4`（从新建到草稿分支后返回），原始录像 `final-release-draft-iphone.mov`，截图名 `draft-playtest`、`draft-playtest-choice`。                                                                  |
| 冲突、编译失败与诊断回跳（#99）                  | iPhone Release 捕获缺少 `PlaytestCoordinator` 的崩溃（`playtest-diagnostic-crash.log`）。`eaddac0d` 注入当前窗口的协调器后，`testPlaytestRejectsConflictAndInvalidDraft` 通过。保存冲突保留外部文件，错误草稿没有启动播放器，点诊断跳到该草稿的准确行列。见 `final-release-diagnostic-iphone.xcresult`，截图 `playtest-save-conflict` 和 `playtest-invalid-draft-source`。                                                                                                                   |
| iPad 键盘与当前窗口（#94、#99）                  | 两窗口分别打开 Harbor 和 Moonlit。首次 ⌘R 没有发起试玩。将快捷键绑定到窗口内概览的试玩入口并让测试明确聚焦 Moonlit 后，Release 复测通过。日志只有一次试玩请求，首句来自 Moonlit，关闭后仍在该项目。见 `window-recheck-ipad.xcresult` 与截图 `ipad-focused-project-playtest`。测试用的是 XCTest 的模拟硬件按键。                                                                                                                                                                              |
| 播放器边界（#98）                                | iPhone 正式 App 的 5 项 Release 单测通过，含路径解析、越界符号链接、206 和 416，见 `recovery-release-app-tests-iphone.xcresult`。候选版只放行应用包入口的主框架导航，资源加载仍通过只读 scheme、内容规则和 CSP。独立编译验证要求未内置插件时不会生成可播放配置，见 `fixture-runtime.log`。                                                                                                                                                                                                   |
| 自动化回归                                       | Node 引擎 26 项、StudioKit 41 项（含 386 个 JavaScriptCore golden 用例）、Web Studio 898 项、模拟器会话 mock 26 项通过。                                                                                                                                                                                                                                                                                                                                                                     |

### 首帧与资源取样

保持原报告的首帧口径，从发起 WKWebView 导航到 Runtime 完成首节点的渲染回报。桥就绪之前单独计为 WebKit 启动和页面加载；桥就绪到首节点计为配置注入、Runtime 初始化与渲染。快照准备和编译在导航前单列。内存使用 StudioApp 自身的物理 footprint，记录 WebView 创建前、首节点、关闭两秒后，并通过弱引用判断实例是否仍可达。WebKit 子进程预算需要另行采样。

| 构建与场景                                                |                导航至桥就绪 | 桥就绪至首节点 | 首帧合计 |
| --------------------------------------------------------- | --------------------------: | -------------: | -------: |
| 基线 `3dc4af9e`，iPad Release 保存夹具首开                |                      4.28 s |         2.87 s |   7.16 s |
| iPad Release 候选首轮，保存夹具有额外分支与章节，开启录屏 |                     21.76 s |         0.88 s |  22.64 s |
| iPad Release `6688a350`，保存夹具首开，未录屏             |                     40.43 s |         0.99 s |  41.41 s |
| iPhone Release `6688a350`，保存夹具首开                   |                     13.73 s |         1.02 s |  14.76 s |
| iPhone Release `6688a350`，草稿首开                       |        等待导航许可 56.60 s |              — |     超时 |
| iPhone Release `49f4e8a8`，草稿首开，开启录屏             |                     40.81 s |         1.53 s |  42.33 s |
| iPhone Release `49f4e8a8`，同进程保存后重开，开启录屏     | 等待导航许可 32.07 s 时超时 |              — |     超时 |
| iPad Release `49f4e8a8`，保存夹具首开，未录屏             |                     28.56 s |         0.92 s |  29.48 s |
| iPad Release `09e15bab`，双窗口用概览 ⌘R 首开             |                      4.32 s |         0.63 s |   4.95 s |
| iPhone Release `09e15bab`，保存夹具首开，未录屏           |                     25.75 s |         1.02 s |  26.77 s |

两次 iPad 首开从发起导航到策略回调分别等待 1.49 s 与 19.12 s。候选首轮快照编译 0.04 s，从准备快照到发起导航 0.71 s。首节点过后收到媒体 206 响应，按 Home 后 WebKit 完成媒体挂起。此轮在检查 XCUIApplication 前台状态时中断，附件与录屏覆盖启动与媒体挂起。StudioApp footprint 从 106,678,912 bytes 升至 118,803,168 bytes，尚无该轮的关闭后样本。采用 `release-fixture-ipad.mov`、`release-fixture-ipad-xcode.log` 及两轮各自的 OSLog。

旧 iPad 超时日志记录发起导航至策略回调约 39.5 秒。本轮的未录屏复测重现 `PLAYER_TIMEOUT`，导航后 14.00 秒进入策略回调、15.74 秒进入文档资源处理、39.68 秒才提交页面。SwiftUI 显示超时后收到迟到的首节点，原 XCTest 等待窗口已用完。快照编译为 0.038 秒。见 `release-fixture-recheck-ipad.xcresult`、同轮 OSLog 和 `ipad-timeout-webkit.log`。

首帧均超过 2 秒。WebKit 在本地文档请求之前和之后均出现等待，单轮结果会受宿主负载影响。`56fa9fca` 在 WebView 挂载后发起导航，把音频解锁移出首帧等待路径，并在超时或 WebContent 进程终止时提供同一窗口的「重试」。重试使用同一次编译结果和新的受限 WebView。`0ac052ea` 直接返回随包的小型入口 HTML，记录应答状态，并在导航许可、页面提交、桥就绪时重置启动超时钟，因此测试时分别判定启动中断与首帧预算。`1b2bb422` 撤回未取得改善的延后导航实验，沿用初始化后立即请求页面的入口。iPhone 候选版保存夹具首节点后也收到 206，按 Home 与再激活分别收到挂起和恢复回报。原生菜单动作首次复测因 UIKit 的可访问性元素类型与标识不一致而中断，`49f4e8a8` 按标识或可见标签查询。

最终 iPhone 草稿首开编译 0.096 秒，随包入口 HTML 回应 200 后又等待 24.14 秒才提交页面。分阶段超时让仍在推进的首开完成。紧接着保存后重开的编译用时 0.057 秒，等待导航许可时再次超时。首开前 footprint 为 148,359,904 bytes，首节点为 150,178,600 bytes，关闭后约 2.67 秒为 149,506,856 bytes，较基线增加 1.15 MB。该时点 WebView 弱引用已为空。此值只覆盖 StudioApp 进程。以上取自 `final-release-draft-4502D5E9-9630-4AF0-9050-3C9109139FD0.log`。该 XCTest 在重开后超出运行时间限制，落盘另从测试容器核实。

最终 iPad 保存夹具的快照编译为 0.046 秒，等待策略回调 26.21 秒，入口 HTML 200 后 0.024 秒提交页面。首帧到达后观察到 206、按 Home 后媒体挂起、回到播放器后解除挂起。StudioApp 的物理 footprint 从 106,777,216 bytes 升至 119,474,912 bytes，关闭约 2.08 秒后为 123,587,344 bytes，较基线增加 16.81 MB。WebView 弱引用已为空。原始数据见 `final-release-fixture-7B3387F5-93E8-4CDF-AD40-579437A7D719.log`。

双窗口用例的快照编译耗时 0.032 秒，关闭约 2.14 秒后 StudioApp 为基线 +4.85 MB，WebView 弱引用已为空。见 `window-recheck-7B3387F5-93E8-4CDF-AD40-579437A7D719.log`。

最终 iPhone 保存夹具编译耗时 0.039 秒，入口 HTML 200 至提交仍有 15.23 秒。媒体分段读取、挂起及恢复均收到原生回报。关闭约 2.12 秒后 StudioApp 的物理 footprint 为 124,275,472 bytes，较 WebView 创建前的 109,775,464 bytes 增加 14.50 MB。WebView 弱引用已为空。见 `final-release-fixture-4502D5E9-9630-4AF0-9050-3C9109139FD0.log`。

### Issue 勾选

- **#99** 第二条的落盘和失败反馈可以勾选。取消和草稿路径保留原始文件字节，保存路径已写入新正文和分支，冲突与失败诊断均返回编辑。保存后重开仍出现超时，完整入口回归保持待验收。
- **#99** 双窗口快捷键和关闭后的项目、光标均有证据。指定方向、Home 指示条、从原生程序节点启动与系统断网录屏仍缺本轮完整设备证据。
- **#98** 的宿主安全边界和资源生命周期有部分证据。系统层断网、外部脚本和凭据隔离的完整设备用例、≤2 秒首帧及 WebKit 子进程内存仍需验证，因此 #98 的组合验收项保留未勾选。

### 复用夹具与后续顺序

运行 `pnpm -C apps/studio-ios build:samples` 可重新生成双分支项目。证据目录保留了逐文件校验一致的 `Offline Playtest/` 项目。目录包含 `adv.config.json` 和 `adv/`，可从「文件」原地打开，或由 `ChapterPlaytestUITests` 导入测试环境。选择「先看星图」或「初始化文明」，重开可进入另一支，章节菜单可切至 `lighthouse`。模拟器证据保存在本工作树的 `apps/studio-ios/evidence/offline-playtest-2026-11-20/`。Xcode 中断时留下的四份未完成结果包已逐文件校验并归档为 `incomplete-xcresult-staging.tar.gz`。

[#103](https://github.com/YunYouJun/advjs/issues/103) 的独立预验证已用同一夹具将快照 JSON 往返并在新 Runtime 恢复，检查节点、变量和舞台一致，并验证另一份程序和不存在节点的快照被拒绝。原生槽位、App 重启恢复及跨项目存储隔离以 #99 会话边界验收为前提。[#104](https://github.com/YunYouJun/advjs/issues/104) 接续核对轨迹、源码映射和报告。

## P3 音频资源库与章节音乐

记录日期为 2026-11-20。基线 `dev@3dc4af9e`，包含已合入的 #109。#97 从已保存章节或项目音频入口操作。系统导入使用仓库原有的 `theme.m4a` 测试素材，原始大小为 129,071 字节，SHA-256 为 `beb4418cdc622844ff0adf93c34a9fcbb1e22a76d74a41c0ee510fd45d928930`。

| #97 交付项                         | 验证结果                                                                                                                                                                                                                            |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A01、A02、W08 · 目录、导入、资源库 | iPhone 和 iPad 对照 Files 导入与目录坐标，逐字节检查媒体，并验证试听、进度拖动和切后台停止。iPhone 验证元数据编辑、标签搜索、类型筛选、离页停止、目录移除和重开。StudioKit 另检查缺失及损坏文件和引用保护。移除目录项保留原始媒体。 |
| A03、A04 · 方案与音乐审核          | iPhone 验证文本复制、许可和摘要回填及系统 Files 导出。共享引擎与 StudioKit 验证 JSON 内容、SHA-256 关联的批准和拒绝及重新打开。                                                                                                     |
| C06 · Markdown 章首音乐            | iPhone 和 iPad 完成局部变更预览、Markdown 写入、重开和有声试玩。StudioKit 复核编译结果及播放器资源 URL。                                                                                                                            |
| A05 · 项目混音                     | iPhone 和 StudioKit 核验增益、静音、独听和闪避的保存重开与运行时配置。共享音频引擎单测验证有效总线增益和对白的压低、恢复。                                                                                                          |

Xcode 27.1（27A9275）。引擎 758.7 KiB，预算 768 KiB。引擎单测 26 项、golden 389 项（Node 沙箱与 JavaScriptCore）、StudioKit 43 项、Web Studio 898 项、共享音频回归 63 项、模拟器会话 26 项通过。Web Studio 类型检查与 iOS Debug 模拟器构建通过。保留 `engine-build.log`、`engine.log`、`golden.log`、`studiokit.log`、`web-studio.log`、`web-typecheck.log`、`shared-audio.log` 和 `simulator-session.log`。

桌面 WebKit 回归播放真实音频。共享运行时测试验证多轨输出，以及对白期间压低音乐与环境音、结束后恢复。另用正式 `OfflinePlayer.bundle` 加载从磁盘重开的 Markdown 项目。导入素材的 SHA-256 一致，播放器报告章节 01 已加载。音乐总线实测增益约 0.65，环境音增益为 0，最终输出 RMS 约 0.0877。音乐静音后增益和 RMS 均为 0。单独启用音乐独听时，未静音的环境音总线增益为 0，取消独听后恢复为 1。记录为 `webkit-audio.log`、`standalone-player-audio.log`。

使用仓库的模拟器会话脚本和每设备锁复用 iOS 27.0 的 iPhone 18 Pro 与 iPad Pro 11-inch（M5）。

iPhone 完整用例 `testFilesMusicReviewBindingAndReopenedPlaytest` 通过，耗时 105.5 秒。从章节入口创建目录，复制音乐方案并将许可和摘要回填到导入表单。从系统 Files 选中 M4A，检查项目相对路径，逐字节比较导入文件。批准前核验试听门槛，切后台后试听凭据失效。恢复前台后重新试听、拖动、暂停继续、批准并应用 Markdown 变更。结束进程再重开 App，从章首试玩测得正式播放器 Web Audio 输出 RMS 约 0.1148。

`iphone-handoff.log` 和 `audio-handoff-iphone.xcresult` 保存 `audio-files-picker`、`audio-files-import`、`audio-music-approved`、`audio-markdown-binding-preview`、`audio-reopened-chapter-playtest` 和 `reopened-chapter-player-audio-rms`。另一个从已保存资源开始的 iPhone 用例也通过，记录在 `iphone-playtest.log` 和 `audio-playtest-iphone.xcresult`。

iPad 横屏用相同完整用例通过，耗时 120.7 秒。重开后正式试玩的 Web Audio 输出 RMS 约 0.1006。见 `ipad-handoff.log` 与 `audio-handoff-ipad.xcresult`，附件名称与 iPhone 一致。两台设备分时运行。

iPhone 用例 `testExportsBriefJSONAndReopensMixer` 通过，实际通过 Files 导出并读回 `music-brief.json`。在原生混音器修改音乐增益和独听、环境音静音及闪避增益，核对 `adv/audio/mixer.json`，重开 App 后核对独听开关。见 `iphone-export-mixer.log` 和 `audio-export-mixer-iphone.xcresult`。附件为 `audio-brief-export-picker`、`audio-music-brief-json` 和 `audio-mixer-persisted`。

iPhone 用例 `testEditsFiltersAndRemovesCatalogEntry` 通过。修改名称与标签后能试听，离开详情再进入时试听已停止。标签搜索与类型筛选返回预期条目。移出目录后重开资源库为空，原始媒体字节保留。见 `iphone-library.log` 与 `audio-library-iphone.xcresult`，标签搜索附件为 `audio-library-tag-search`。切换项目沿用同一离页停止逻辑。

早期复测曾出现系统 Files 本地位置缺失、系统无障碍查询超时、Runner 或 App 启动延迟。定位证据为 `iphone-final.log`、`ipad-native.log`、`audio-native-ipad.xcresult`、`audio-ipad-files-provider-stalled.png`、`ipad-runner.log`、`audio-runner-ipad.xcresult` 和 `ipad-runner-launch-sample.txt`。

## P3 与 P4 本地章节与试玩

2026-11-18 在 `origin/dev@c35c5045` 上开始，工作分支为 `codex/studio-ios-authoring`。Xcode 27.1，iOS 27.0（24A434），使用共享的 iPhone 18 Pro 与 iPad Pro 11-inch（M5），通过 `simulator-session.mjs` 串行执行。

| 检查                | 结果                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 共享引擎            | Node 23 项通过。386 个 golden 用例在 Node 与隔离沙箱一致。六种原生模板均可生成可执行程序。                                                                                                                                                                                                                                                                                                                                                                     |
| StudioKit           | macOS JavaScriptCore 34 项通过。检查中文、emoji 与 CRLF 正文保留，草稿和磁盘源码映射，写入冲突及重开恢复。                                                                                                                                                                                                                                                                                                                                                     |
| Web Studio 和工具链 | Web Studio 897 项，解析与 CI 合同 32 项，模拟器会话 26 项通过。                                                                                                                                                                                                                                                                                                                                                                                                |
| 正式 App 构建       | iOS Simulator 的 Debug 与 Release `build-for-testing` 通过。App 内含 `OfflinePlayer.bundle`，UI 测试目标含独立保存项目夹具。                                                                                                                                                                                                                                                                                                                                   |
| 独立 WebKit 渲染    | 用与正式 App 相同的播放器包和保存项目夹具验证对白、选择支、`star-map` 与 `civilization`，观察到背景与立绘读取，以及 BGM 的两条 Range 请求。测试只允许本机夹具服务的请求，观察到 0 条外网请求。                                                                                                                                                                                                                                                                 |
| iPhone 原生界面     | 创建章节后，确认表单标题和源码正文落在同一文件。健康页诊断准确跳到第 3 行、第 1 列。早期试玩遇到 WebContent 停在 PID 0 并触发超时。Release 复测通过取消、草稿试玩和保存并试玩，前两条路径的原文件字节保持一致，两次从播放器返回均保留原光标位置。Release 保存夹具通过项目入口展示对白、选择支和星图。附件 `saved-chapter-source`、`chapter-diagnostic-source-location`、`draft-playtest`、`saved-offline-fixture-dialogue`、`saved-offline-fixture-star-map`。 |
| iPad 原生界面       | 横屏完成章节保存和健康诊断定位。模拟键盘在源码编辑器聚焦时按 ⌘R，从光标所在行进入草稿试玩，显示新对白，原文件字节保持一致。选择保存并试玩后，文件包含新正文，两次关闭播放器均回到原光标位置。保存夹具从项目入口进入并走完选择支到星图。附件 `draft-playtest`、`saved-offline-fixture-dialogue`、`saved-offline-fixture-star-map`。                                                                                                                             |

首节点耗时从发起 WKWebView 页面加载计到播放器报告首个渲染节点。试玩快照在计时前构建。iPad 的 Debug XCTest 在同一 App 进程依次草稿试玩和保存并试玩，分别为 11.9 秒和 7.1 秒。iPhone 18 Pro 的 Release XCTest 在已启动的 iOS 27.0 模拟器上测得首次草稿试玩 2.95 秒，随后保存并试玩 2.78 秒，在另一个新 App 进程首次播放保存夹具 3.07 秒。三次 Release 测量均超过 2 秒首帧预算，原始时间戳见 `iphone-release-authoring-startup.log` 和 `iphone-release-fixture-startup.log`。

iPad 保存夹具的一次后续运行触发 `PLAYER_TIMEOUT`。当次系统日志中，从发起 WKWebView 加载到允许页面导航耗时约 39.5 秒。单独复测通过，结果和截图见 `ipad-fixture-recheck`。最终构建的章节保存、⌘R 试玩和诊断定位也分次通过，记录见 `ipad-authoring-verified.log` 和 `ipad-diagnostic-fixture-final.log`。

macOS WKWebView 使用正式 App 的自定义 scheme 处理器完成 `ready → loaded`，到达保存夹具的 `start#node-4`。同一 Swift 资源处理器验证了 206 Range 响应、416 越界响应，以及拒绝符号链接和非法路径。

系统层断网、双窗口快捷键路由、外接键盘、媒体生命周期、50 章项目的编辑性能和关闭播放器后的内存预算仍需设备证据。日志与截图暂存在 `apps/studio-ios/evidence/authoring-2026-11-18/`。部分 XCTest 运行在用例通过后卡在结果包导出，保留了控制台用例结果与命名的截图附件。

## 环境

| 项目         | 值                                                                                                                |
| ------------ | ----------------------------------------------------------------------------------------------------------------- |
| 主机         | macOS 26.6.2（25G83），Apple Silicon                                                                              |
| Xcode        | 27.1（27A9275），iOS SDK 27.1，Swift 6.4                                                                          |
| 模拟器运行时 | iOS 27.0（24A434）；另有 iOS 18.3。无 iOS 26 运行时。                                                             |
| 模拟器       | 本任务新建的 `ADVSpike iPhone 18 Pro`（iPhone19,2）与 `ADVSpike iPad Pro 11 M5`（iPad17,2），未使用其他会话的设备 |
| 实机         | iPhone 15 Pro（iPhone16,1）在 `devicectl` 中可见，状态 unavailable（未连接）；无 iPad                             |
| Node／pnpm   | 24.18.0／12.12.1                                                                                                  |
| 构建类型     | 探针 App 为 Debug（JavaScriptCore 与 WebKit 性能不受 Swift 构建配置影响，Release 数据待真机）                     |

## 基线

- 工作树 `claude/epic-bhabha-22e2ce`，基于 `dfc45b9e`，开始时干净。`dev` 主工作区有其他会话未提交的桌面端、文档站与 `packages/core`／`editor-sdk` 改动，本任务未读写、未暂存。
- 主计划与交接文档原先只存在于 `dev` 工作区（未跟踪）。按父会话要求，本分支逐字节复制提交（SHA-1 `6390a293…`、`5e81d79b…`），连同计划索引与 Studio 路线图条目；模拟器验收的修订单独提交。
- 新增目录只有 `apps/studio-ios/`（全部标注 SPIKE）与本报告、设计规格；未改动 `apps/studio`、`packages/*` 源码与 lockfile。为构建播放器执行过 `pnpm -C packages/unocss build`，产物在已忽略的 `dist/`。

## 引擎可行性

命令（仓库根目录）：

```bash
pnpm exec tsx apps/studio-ios/spike/engine/build.ts
pnpm exec tsx apps/studio-ios/spike/engine/build.ts --minify
pnpm exec tsx apps/studio-ios/spike/engine/golden.ts
```

```bash
xcodebuild test -project apps/studio-ios/spike/ios/StudioSpike.xcodeproj -scheme StudioSpike -destination 'platform=iOS Simulator,name=ADVSpike iPhone 18 Pro' -destination 'platform=iOS Simulator,name=ADVSpike iPad Pro 11 M5'
```

产物：`engine.js` 1,317,315 字节，`engine.min.js` 656,044 字节（gzip -9 后 165,675 字节）。宿主预置以 banner 形式置于所有模块之前。依赖闭包不含 `node:`、Vue、Pixi 模块（构建插件拦截）。体积前三：zod 553.8 KiB、`@advjs/core` 119.5 KiB、js-yaml 115.6 KiB（未压缩）。

Golden 用例共 160 个（`cases.json` SHA-256 `2d3bb9df…a795daf`，`expected.json` SHA-256 `a1f95bd2…bcba0d5`）：

| 组别                 | 用例 | 内容                                                                                                                      |
| -------------------- | ---- | ------------------------------------------------------------------------------------------------------------------------- |
| 项目编译             | 7    | golden-project、diagnostics valid／broken、Flow demo、仓鼠（模块配置快照）、仓鼠与 starter 的 `public/md/chapters` 旧布局 |
| 章节 AST             | 19   | 仓鼠与 starter 全部 `public/md/chapters/**/*.adv.md`                                                                      |
| 内容解析与序列化往返 | 124  | 62 个文件各解析、序列化一次：角色、场景、地点、音频、章节（仓鼠、golden-project、life-story、Flow demo）                  |
| 资源目录、结构化补丁 | 2    | 仓鼠 `assets.json` 规范化；frontmatter 与 JSON 字段补丁                                                                   |
| 宿主 API             | 6    | UTF-8 编码、SHA-256、`structuredClone`：空串、ASCII、CJK、emoji、孤立代理项、7 万字                                       |
| 错误归一             | 2    | 未知操作、非对象输入                                                                                                      |

一致性结果：

| 比较                                         | 结果                            |
| -------------------------------------------- | ------------------------------- |
| Node（TypeScript 源码）vs Node（打包产物）   | 160／160 逐字节一致             |
| Node vs macOS `jsc`（两种产物）              | 160／160 逐字节一致             |
| Node vs iOS 27 模拟器 JavaScriptCore，iPhone | 160／160 逐字节一致（两种产物） |
| Node vs iOS 27 模拟器 JavaScriptCore，iPad   | 160／160 逐字节一致（两种产物） |

过程中发现并修正的问题：首轮在无 Web API 环境中 6 个编译用例失败（`TextEncoder is not defined`），补齐宿主预置后通过；macOS `jsc` 首轮 1 个差异来自 V8 与 JavaScriptCore 的异常文本不同，改为输入校验与稳定错误码后通过。

性能与内存（`engine.min.js`，每次全新进程，`-autorunEngine`，各 3 次）：

| 设备（模拟器） | 加载 evaluate | 160 例冷运行 | 160 例热运行 | 仓鼠编译 冷／热    | golden-project 冷／热 | 进程内存 基线→加载后→冷运行后→热运行后→释放后            |
| -------------- | ------------- | ------------ | ------------ | ------------------ | --------------------- | -------------------------------------------------------- |
| iPhone19,2     | 41–82 ms      | 448–727 ms   | 268–328 ms   | 121–201／81–102 ms | 29–50／1.8–5.4 ms     | 22.3 → 44.6 → 107.7–120.0 → 112.0–128.3 → 105.6–122.6 MB |
| iPad17,2       | 49–56 ms      | 492–513 ms   | 233–260 ms   | 129–163／60–78 ms  | 33–43／1.5–8.1 ms     | 22.7 → 44.3 → 117.8–123.1 → 126.4–133.7 → 122.0–128.0 MB |

参考：同机 Node 运行源码时仓鼠编译 35 ms、golden-project 1.4 ms。模拟器与其他会话共用 CPU，数值波动较大。内存在释放 `JSContext` 后不回落，已登记为设计规格中的首要风险。

**真机待验**：加载、编译耗时与内存在 iPhone 15 Pro 与 iPad 上重测（Release 构建、Instruments Allocations 与 VM Tracker）。

## 播放器可行性

命令：

```bash
cd apps/studio-ios/spike/player && ../../../../node_modules/.bin/vite build
```

产物：`spike/out/player` 共 16 个文件、1.6 MB（主 JS 1,067.0 kB，gzip 330.9 kB；CSS 252.5 kB）。探针工程 `project` 为 Fixture `spike/fixtures/offline-player`：立绘 `xiaoyun.webp`、背景 `room.svg`、20 秒 AAC BGM、两个选择支、官方 `star-map/compare` 活动。

自动场景（`-autorunPlayer`）：引擎在 JavaScriptCore 中编译出游戏配置 → 打开 `advjs-player://project/__player/index.html` → `load` → 推进到选择支 → 原生存档 → 选择「先看星图」→ 完成活动 → 读档 → 越界探测 → 暂停 → 关闭。

| 检查项                            | iPhone 第 3 次                                                     | iPhone 第 4 次        | iPad 第 1 次（开机后首次） |
| --------------------------------- | ------------------------------------------------------------------ | --------------------- | -------------------------- |
| 结果                              | 通过                                                               | 通过                  | 通过                       |
| 页面 `ready`                      | 1,021 ms                                                           | 863 ms                | 3,437 ms                   |
| 打开到首个节点                    | 1,431 ms                                                           | 1,062 ms              | 3,918 ms                   |
| 播放器初始化                      | 397 ms                                                             | 190 ms                | 435 ms                     |
| 引擎加载 + 编译                   | 222 ms                                                             | 150 ms                | 205 ms                     |
| 安全上下文、`crypto.subtle`       | 是                                                                 | 是                    | 是                         |
| 背景、立绘                        | `room`、`xiaoyun.webp` 200                                         | 同左                  | 同左                       |
| BGM                               | `playing`，206 分段读取约 70 次                                    | 同左                  | 同左                       |
| 暂停后 BGM                        | `paused`                                                           | `paused`              | `paused`                   |
| 插件活动                          | `star-map/compare` 完成，`starMatched=true`、`starMatchScore=0.93` | 同左                  | 同左                       |
| 存档快照                          | 1,065 字节，写入 Application Support                               | 同左                  | 同左                       |
| 读档后光标                        | `start#node-4`，与存档一致                                         | 同左                  | 同左                       |
| 越界路径（4 种）                  | 全部 404                                                           | 全部 404              | 全部 404                   |
| 外部 `fetch`                      | 被拦截                                                             | 被拦截                | 被拦截                     |
| App 进程内存 打开前→试玩中→关闭后 | 20.5 → 33.0 → 32.9 MB                                              | 19.8 → 33.0 → 33.0 MB | 20.5 → 33.2 → 33.1 MB      |

截图（已移出仓库，链接指向提交 `d1c02b15` 中的原文件）：[iPhone 首个场景](https://github.com/YunYouJun/advjs/blob/d1c02b1513131fa4a23b6ec6c5a939e6c9dc850c/apps/studio-ios/spike/evidence/iphone-player-first-scene.jpg)、[星图活动](https://github.com/YunYouJun/advjs/blob/d1c02b1513131fa4a23b6ec6c5a939e6c9dc850c/apps/studio-ios/spike/evidence/iphone-player-star-map.jpg)、[读档后的选择支](https://github.com/YunYouJun/advjs/blob/d1c02b1513131fa4a23b6ec6c5a939e6c9dc850c/apps/studio-ios/spike/evidence/iphone-player-restored-choice.jpg)、[iPad 首个场景](https://github.com/YunYouJun/advjs/blob/d1c02b1513131fa4a23b6ec6c5a939e6c9dc850c/apps/studio-ios/spike/evidence/ipad-player-first-scene.jpg)。探针把播放器放在竖屏 16:9 小窗内，游戏内工具栏与活动面板重叠属于预期；全屏横屏呈现在 P4 实现。

发现：游戏内设置写入 `localStorage`（7 个键），非持久数据存储下关闭即丢失；iPad 上 WebView 的 UA 为 Macintosh。均已写入设计规格。

**真机待验**：断网（飞行模式）运行、首帧时间、WebContent 进程内存与关闭后回落、切后台媒体暂停、横屏全屏。

## 原生登录可行性

| 步骤                                                      | 结果                                                                                                                                                                                                                                                                       |
| --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 协议核对（`@yunlefun/sso` 0.6.2）                         | 顶层授权 + PKCE S256 + nonce；回跳片段 `#ylf_sso=` 只含一次性授权码；回调地址必须为 HTTPS；兑换接口 `https://api.yunle.fun/sso-ticket` 返回 CloudBase custom ticket。                                                                                                      |
| HTTPS 回调（`advjs-studio-web`，`studio.advjs.org/`）     | 失败，系统错误原文：Application with identifier org.advjs.studio.spike is not associated with domain studio.advjs.org. Using HTTPS callbacks requires Associated Domains using the `webcredentials` service type for studio.advjs.org.                                     |
| 自定义 scheme 回调（对照）                                | 会话正常弹出系统确认框「想要使用 www.yunle.fun 登录」（[截图](https://github.com/YunYouJun/advjs/blob/d1c02b1513131fa4a23b6ec6c5a939e6c9dc850c/apps/studio-ios/spike/evidence/iphone-signin-consent.jpg)）。未点击继续：后续需要用户本人账号，且回跳仍是 HTTPS，无法完成。 |
| 过早启动会话                                              | 窗口尚未成为 key 时启动返回 `WebAuthenticationSession` 错误 3（presentation context invalid）；P5 只在用户点击后启动。                                                                                                                                                     |
| `studio.advjs.org/.well-known/apple-app-site-association` | HTTP 200，`text/html`（SPA 回落页），不是 AASA。`advjs.yunle.fun` 同样。                                                                                                                                                                                                   |
| `www.yunle.fun/.well-known/apple-app-site-association`    | 有效 JSON，`applinks` 与 `webcredentials` 只列出 `QT792GAY4C.fun.yunle.apps` 与 `.native-dev`。                                                                                                                                                                            |
| 授权码兑换、CloudBase 会话                                | 未执行，依赖上一步回调。                                                                                                                                                                                                                                                   |

结论：协议与系统能力可行；端到端需要设计规格「服务端与账号依赖」一节的全部变更，以及用户在真机上本人登录。

## 登录配置准备（2026-10-21 下午）

用户答复：使用 Lan Yang 的团队，经管理后台走通配置。依据云生 iOS 已上线的同类接入（`YunYouJun/life` 的 `docs/guide/yunlefun-sso.md`）准备如下，均未部署：

| 项目                 | 结果                                                                                                                                                                                                                                                       |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Team                 | 钥匙串签名证书 `Apple Distribution: Lan Yang (QT792GAY4C)`，与云乐坊、云生 App 同一 Team。                                                                                                                                                                 |
| 兑换的 `Origin` 约束 | `sso-ticket` 只接受与授权码绑定的注册 Origin；云生原生端显式发送 `Origin` 头。原判断「需要服务端放行无 Origin 请求」作废，`sso-ticket` 不需改动。                                                                                                          |
| Studio 托管文件      | 新增 AASA、`/auth/callback` 回落页与 `_headers`；`pnpm studio:build` 通过，`dist/` 含这些文件，Service Worker 导航回落 `denylist` 含 `/auth/callback` 与 `/.well-known/`。                                                                                 |
| Registry 候选        | `apps/studio-ios/sso/production-advjs-studio-ios.draft.json` 基于 generation 15（`production:15:0878fb78ac3d5ac3924f`）只新增 `advjs-studio-ios`；`pnpm sso:registry validate` 通过，content hash `d26fea9a…d725f374`，security hash `4083fb82…17315613`。 |
| Provider 修复        | `www.yunle.fun` 分支 `feat/advjs-studio-ios-sso` 提交 `7edb8de`：应用探索页排除本客户端。新增测试在撤掉修复时失败、恢复后 8 项全部通过。                                                                                                                   |
| 探针签名             | Bundle ID 改为 `org.advjs.studio.dev`、Team `QT792GAY4C`；模拟器构建的 simulated entitlements 含 `application-identifier = QT792GAY4C.org.advjs.studio.dev` 与 `webcredentials:`／`applinks:studio.advjs.org`。                                            |
| 探针登录链路         | 改为 `advjs-studio-ios` 与 `/auth/callback`；兑换带 `Origin`，随后 `signin/custom`、`user/me`、`user/signout`，日志只记录状态码与字段是否存在。端到端运行需等上表各项上线，并由用户本人在系统浏览器中登录。                                                |

### 上线进度

用户于 2026-10-21 同意全部执行（发布托管文件、合入 Provider 修复、提交 Registry 草稿并发起生产审批），并确认云端项目采用工作副本、首版不采集遥测。

| 步骤            | 状态                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Studio 托管文件 | `dev` 有仓库规则禁止直推，经 [YunYouJun/advjs#77](https://github.com/YunYouJun/advjs/pull/77)（只含托管提交）合入 `dev`：`ef8a1500`，2026-10-21 17:03。                                                                                                                                                                                                                                                                                                                                                                     |
| Provider 修复   | [YunLeFun/www.yunle.fun#134](https://github.com/YunLeFun/www.yunle.fun/pull/134) CI 通过后合入 `main`：`d7ab1f13`。                                                                                                                                                                                                                                                                                                                                                                                                         |
| Registry 草稿   | `draft:nBvX9KppJE5ggLAz`，基线 `production:15:0878fb78ac3d5ac3924f`；远端 diff 只新增 `advjs-studio-ios`，content hash 与 security hash 和本地校验一致。                                                                                                                                                                                                                                                                                                                                                                    |
| 生产审批        | `approval:KaDDYBhEWAi-KJ8g`，绑定 `main` `d7ab1f13`，飞书通道，用户已批准；[Registry Release](https://github.com/YunLeFun/www.yunle.fun/actions/runs/39573813844) 于 17:02 启动。                                                                                                                                                                                                                                                                                                                                           |
| 回调地址修复    | 线上 `/auth/callback` 被 Cloudflare Pages 以 308 重定向到 `/auth/callback/`（目录索引）。改为发布 `auth/callback.html`，本地 `wrangler pages dev` 核对 200 与全部响应头；随 [YunYouJun/advjs#78](https://github.com/YunYouJun/advjs/pull/78) 合入 `dev`：`18d03656`。                                                                                                                                                                                                                                                       |
| Registry 发布   | 发布 PR [YunLeFun/www.yunle.fun#135](https://github.com/YunLeFun/www.yunle.fun/pull/135) 自动合入 `main`：`823803f`。[Registry Deploy](https://github.com/YunLeFun/www.yunle.fun/actions/runs/39575086812) 中 `desktop-auth`、`sso-registry-admin` 已更新，`sso-ticket` 的 COS 代码上传 60 秒超时，intent 记为 `deployment_failed`；`sso-ticket` 仍运行 generation 15，新客户端返回 `403 client_unknown`（fail-closed）。                                                                                                   |
| 部署重试        | 重跑失败运行在第一步「记录 merged」处被管理面拒绝（`release_status_conflict`），手工记录需要 CI 专用令牌。经用户同意修复流水线：[YunLeFun/www.yunle.fun#136](https://github.com/YunLeFun/www.yunle.fun/pull/136) 增加按 merge commit 重试的手动入口（只允许 `main` 上最新的发布，管理面仍只接受 `deployment_failed → deploying`），合入 `1928c7c`。以 `823803fc` [重试](https://github.com/YunLeFun/www.yunle.fun/actions/runs/39586705230)成功，三个生产消费者全部部署。                                                   |
| 线上校验        | 18:48 `verify-registry.mjs`：`advjs-studio-ios` 的注册回调返回 200（显式授权）；Web 根地址作回调 403 `return_url_not_allowed`、未注册来源 403、越权 scope 400、缺少 PKCE 400。不登录、不签发授权码。                                                                                                                                                                                                                                                                                                                        |
| Apple 关联      | AASA 17:07 上线，Apple CDN 18:38 起返回正确 JSON，`verify-deployment.mjs --apple-cdn` 六项全部通过。开发者模式直连源站时 `swcd` 下载始终未完成；改回 CDN 模式并抹掉模拟器重装后，19:01、19:03 两次仍未关联，19:04:32 第三次起系统接受 HTTPS 回调并弹出「StudioSpike 想要使用 www.yunle.fun 登录」（[截图](https://github.com/YunYouJun/advjs/blob/d1c02b1513131fa4a23b6ec6c5a939e6c9dc850c/apps/studio-ios/spike/evidence/iphone-signin-https-callback-accepted.jpg)）。当时本机 load average 约 480，`swcd` 下载明显变慢。 |

## 协作评估

```bash
pnpm exec tsx apps/studio-ios/spike/collab/yjs-interop.ts
```

Studio 使用的 yjs 13.6.32 打包后在 macOS `jsc` 中运行：应用 Node 生成的更新、插入与删除文本、回传增量，Node 应用后两端文本一致（含 emoji），`converged: true`。iOS JavaScriptCore 上的同一验证在协作立项时补做。

## 平台调研

| 项目           | 结果                                                                                                                |
| -------------- | ------------------------------------------------------------------------------------------------------------------- |
| Swift 配置     | 探针以 Swift 6、`SWIFT_STRICT_CONCURRENCY = complete`、部署目标 iOS 26.0 构建，零警告。                             |
| CI runner      | GitHub 2026-10-15 宣布 `xcode-27` runner 镜像 GA（Apple Silicon，macOS 27）；`macos-26` 镜像只有 Xcode 26.5／26.6。 |
| 系统版本分布   | Apple 2026 年 6 月数据：iOS 26 占全部兼容 iPhone 79%、近 4 年机型 86%；iPadOS 26 为 68%、79%。                      |
| Capacitor 分发 | 仓库无 `DEVELOPMENT_TEAM`，版本 1.0（1），发布清单未执行；用户确认从未上传 App Store Connect。                      |

来源：[Xcode 27 runner image generally available](https://github.blog/changelog/2026-10-15-xcode-27-runner-image-generally-available)、[iOS 26 adoption grows but still lags slightly behind iOS 18](https://9to5mac.com/2026/06/10/ios-26-adoption-grows-but-still-lags-slightly-behind-ios-18/)。

## P1：共享层下沉与引擎包

分支 `feat/studio-ios-p1`，基于 `origin/dev` `18d03656`，独立工作树，开始时干净；`dev` 检出目录中其他会话的未提交改动未读写。环境同上表，另建本任务专用模拟器 `ADV Studio iPhone 18 Pro`（`387BBFAB…`）与 `ADV Studio iPad Pro 11 M5`（`E0CA58D7…`），均为 iOS 27.0；未使用 P0 会话的 `ADVSpike` 设备。

### Web Studio 回归

| 检查                | 命令                                                                                                      | 结果                                                                                                                   |
| ------------------- | --------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| 基线（改动前）      | `pnpm -C apps/studio exec vitest run`                                                                     | 74 个文件、517 项通过                                                                                                  |
| 改动后              | 同上                                                                                                      | 69 个文件、472 项通过；移出的 5 个内容格式测试文件（45 项）改到 `tests/unit/parser/`，与新增的保留规则测试共 93 项通过 |
| Studio 类型检查     | `pnpm -C apps/studio exec vue-tsc --noEmit`                                                               | 0 错误                                                                                                                 |
| 共享包与 CLI        | `pnpm vitest run tests/unit/parser tests/unit/assets tests/unit/runtime tests/unit/cli tests/unit/client` | 93 个文件、584 项通过（先 `pnpm prepare:workspace unit`）                                                              |
| 资源与音频          | `pnpm vitest run tests/unit/assets tests/unit/audio`                                                      | 60 个文件、605 项通过，含新增的 HTTPS 链接差分测试                                                                     |
| CI 合约与工作区准备 | `pnpm vitest run tests/unit/tooling/`                                                                     | 23 个文件、180 项通过                                                                                                  |

行为变化（均为修复或收紧，见设计规格架构决策 7）：编辑保存保留未知 frontmatter 字段、未知角色小节与正文；自动修复写入失败的文件不再计入「已修复」；资源音乐来源链接只接受保守 HTTPS 形式（IP、国际化域名、需改写的路径被拒绝）。

### 引擎包

```bash
pnpm -C apps/studio-ios build:engine
pnpm -C apps/studio-ios test:engine
pnpm -C apps/studio-ios golden
```

| 项目      | 结果                                                                                                                                                                                                                       |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 产物      | `engine.js` 686,669 字节（670.6 KiB，压缩），预算 720 KiB；zod 319.7 KiB、`@advjs/core` 79.2 KiB、js-yaml 52.3 KiB                                                                                                         |
| 闭包检查  | 无 Node、Vue、Pixi 等模块；未压缩产物经 ESLint `no-undef` 检查，除登记的不可达引用外无 `URL`、`fetch`、定时器、DOM 引用。首轮检查发现资源目录音乐链接校验的 `new URL()` 在 JavaScriptCore 中可达，已改为纯 JavaScript 实现 |
| 接口      | v1，15 个操作，6 个稳定错误码；`engine.info` 握手                                                                                                                                                                          |
| Node 测试 | `test:engine` 14 项通过：闭包、体积、沙箱一致性、契约、错误码、往返保留、索引、校验与修复、草稿诊断定位、链接规范化、旧布局映射                                                                                            |

Golden 用例 335 个（`cases.json` SHA-256 `b19235ae…b3fe1ffff`，`expected.json` SHA-256 `68382d75…b75df8`，`engine.js` SHA-256 `af0c9626…31143e32`）：

| 组别                             | 用例 | 内容                                                                                                |
| -------------------------------- | ---- | --------------------------------------------------------------------------------------------------- |
| 项目编译                         | 8    | golden-project、diagnostics valid／broken、Flow demo、仓鼠模块配置、仓鼠与 starter 旧布局、往返样例 |
| 索引、校验、创作编译             | 7    | golden-project 与往返样例；含未保存草稿的诊断定位                                                   |
| 修复、补丁、播放器配置、资源目录 | 7    | 往返样例与仓鼠                                                                                      |
| 旧布局映射、章节 AST             | 21   | 仓鼠与 starter 全部 `public/md/chapters/**`                                                         |
| 内容解析与序列化                 | 274  | 70 个文件：解析、无源序列化、带源未修改（须逐字节等于原文）、带源修改后（须保留全部原有键与正文）   |
| 宿主 API                         | 6    | UTF-8、SHA-256、`structuredClone`：空串、ASCII、CJK、emoji、孤立代理项、7 万字                      |
| 错误                             | 12   | 未知操作、原型链操作名、非法 JSON、非对象、缺字段、类型错误、内容与 YAML 错误、项目格式与设置错误   |

往返样例 `apps/studio-ios/engine/fixtures/round-trip` 覆盖未知 frontmatter 字段、未知角色小节与标题前说明、正文中的描述、ID、两种立绘、关系（含失效目标）、资源 `includes` 分片和带外部链接的音乐元数据。

一致性结果：

| 比较                                                                   | 结果                                        |
| ---------------------------------------------------------------------- | ------------------------------------------- |
| Node（TypeScript 源码）vs Node 沙箱（压缩产物，仅 ECMAScript 与 Intl） | 335／335 逐字节一致                         |
| Node vs macOS JavaScriptCore（`swift test`）                           | 335／335 逐字节一致，StudioKit 8 项测试通过 |
| Node vs iOS 27 模拟器 JavaScriptCore，iPhone 18 Pro                    | 335／335 逐字节一致，8 项通过               |
| Node vs iOS 27 模拟器 JavaScriptCore，iPad Pro 11（M5）                | 335／335 逐字节一致，8 项通过               |

内存（`EngineMemoryTests` 单独运行，每轮新建 `EngineBridge` → 运行全部 golden 用例 → 关闭，单位 MB，进程 `phys_footprint`）：

| 设备              | 基线 | 第 1 轮 加载／运行／关闭 | 第 2 轮 关闭 | 第 3 轮 关闭 | 第 4 轮 关闭 | 第 5 轮 关闭 |
| ----------------- | ---- | ------------------------ | ------------ | ------------ | ------------ | ------------ |
| iPhone 18 Pro     | 27.7 | 47.3／117.2／113.4       | 99.2         | 96.3         | 99.6         | 61.7         |
| iPad Pro 11（M5） | 27.5 | 47.5／102.1／100.0       | 92.3         | 106.3        | 81.9         | 78.3         |

按项目独立虚拟机后不再逐轮累积（P0 为单个上下文中持续上涨且不回落）；关闭后不立即回到基线，由 JavaScriptCore 自行归还。复测加 `malloc_zone_pressure_relief` 无可测改善（第 5 轮关闭 99.3／94.0 MB），未采用。golden 负载远重于单个项目的日常操作，P7 以 Instruments 复测。

### CI

`.github/workflows/ci.yml` 新增并纳入 `launch-required`：

- `studio-unit`（Ubuntu）：`pnpm prepare:workspace studio-ios` → Studio 单测 → 构建引擎 → `test:engine`。
- `studio-ios-engine`（`xcode-27` runner）：构建引擎与 golden → `swift test`（macOS JavaScriptCore）→ `xcodebuild test`（脚本选出的 iPhone 与 iPad 模拟器），上传引擎报告、golden 摘要与 `.xcresult`。

CI 结果见 P1 合并 PR。

## P2：原生骨架、设计规范与项目管理

分支 `feat/studio-ios-p2`，基于 P1 合并后的 `origin/dev`（`d55f2969`）。模拟器与 P1 相同（`ADV Studio iPhone 18 Pro`、`ADV Studio iPad Pro 11 M5`，iOS 27.0），Xcode 27，Debug 构建。截图是 UI 测试附件（`XCTAttachment`，始终保留），不提交到仓库：本机在 `.xcresult` 中，CI 的 `studio-ios` artifact 上传 `UITests-iPhone.xcresult` 与 `UITests-iPad.xcresult`（保留 30 天），用 `xcrun xcresulttool export attachments --path <xcresult> --output-path <目录>` 导出。下表「附件」列为附件名。

### 共享层与引擎

项目模板、slug 规则与 `.advpkg.zip` 打包规则从 `apps/studio` 下沉到 `@advjs/core/project`（`templates.ts`、`slug.ts`、`package.ts`）；Web Studio 的 `utils/projectTemplate.ts`、`utils/slug.ts` 改为转出共享实现，`useProjectExport` 改用共享清单与路径规则，并拒绝不安全路径。

| 项目      | 结果                                                                                                                                                                                                                           |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 接口      | v1 新增 5 个操作：`project.templates`、`project.fromTemplate`、`project.slug`、`package.plan`、`package.inspect`，共 20 个；只增不改，版本号不变                                                                               |
| 产物      | `engine.js` 728,196 字节（711.1 KiB），预算由 720 KiB 调整为 768 KiB；增长主要来自模板正文（`@advjs/core` 79.2 → 114.5 KiB）                                                                                                   |
| Node 测试 | `test:engine` 17 项通过                                                                                                                                                                                                        |
| Golden    | 354 例，Node 源码与沙箱逐字节一致（`cases.json` `5dc56895…`、`expected.json` `d7baeee2…`、`engine.js` `151bd9e8…`）；变基到最新 `origin/dev` 后重建，三个摘要不变                                                              |
| StudioKit | `swift test`（macOS JavaScriptCore）23 项通过：golden 一致性、引擎桥、内存，以及项目存储与会话（新建、重新发现、改名含仅大小写、最近删除、导出导入往返、Web 包导入、原地打开、外部修改与冲突、项目已不存在、文件名忽略大小写） |
| Web 回归  | `pnpm -C apps/studio exec vitest run` 69 个文件、472 项通过                                                                                                                                                                    |

### App 工程

- `apps/studio-ios/StudioApp.xcodeproj`：Xcode 文件夹同步，本地包 `StudioKit`（领域与存储，依赖 ZIPFoundation 0.9.20，锁定版本）与 `StudioUI`（品牌色与组件）；目标 `StudioApp`、`StudioAppTests`、`StudioAppUITests`；Swift 6、完整并发检查、App 目标默认主 actor 隔离，Swift 编译零警告。
- 资源：App 图标沿用 Capacitor 版 1024 px 图标，强调色为品牌紫；比赛示例由 `pnpm -C apps/studio-ios build:samples` 经共享打包规则生成 `.advpkg.zip`，随 App 分发，安装走与导入相同的路径。
- String Catalog：159 个键，简体中文全部翻译，术语对照 `apps/studio/src/i18n/locales`（如「工作区」「我的」「项目健康」「最近删除」）。
- 设计规范：新增 [原生 Studio 设计规范](../about/design/studio-native.md)，根目录与 `apps/studio-ios` 的 AGENTS 增加指向它的规则。

### UI 测试

```bash
pnpm -C apps/studio-ios build:engine
pnpm -C apps/studio-ios build:samples
xcodebuild build-for-testing -project apps/studio-ios/StudioApp.xcodeproj -scheme StudioApp -destination id=<simulator>
xcodebuild test-without-building -project apps/studio-ios/StudioApp.xcodeproj -scheme StudioApp -destination id=<simulator> -only-testing:StudioAppUITests
```

单测与 UI 测试分两次 `test-without-building` 运行：同一次运行中 Xcode 27 在单测结束后偶发挂起（本机与 CI 一致处理）。

| 测试                                                                                                      | 设备                    | 结果     | 附件                                                                                                 |
| --------------------------------------------------------------------------------------------------------- | ----------------------- | -------- | ---------------------------------------------------------------------------------------------------- |
| `StudioAppTests`：文件夹列表、模板目录、文件类型                                                          | iPhone 18 Pro           | 3 项通过 | —                                                                                                    |
| `testCreateOpenRenameDeleteAndUndo`：空状态 → 模板新建并打开 → 改名 → 删除后撤销 → 再删除进入「最近删除」 | iPhone 18 Pro           | 通过     | `empty-library`、`project-overview`、`library-with-project`、`deleted-with-undo`、`recently-deleted` |
| `testEditAndSaveAFile`：逐级浏览文件夹，编辑后保存，草稿标记消失                                          | iPhone 18 Pro           | 通过     | `files-adv-folder`、`editing-with-draft`                                                             |
| `testFileChangedElsewhereWhileEditingKeepsBothVersions`：见下节                                           | iPhone 18 Pro           | 通过     | `conflict-banner`、`both-versions-kept`                                                              |
| `testChineseInterfaceAndRegionalFormats`：简体中文界面与相对日期                                          | iPhone 18 Pro           | 通过     | `zh-overview`、`zh-library`、`zh-settings`                                                           |
| `testLanguageEntryOpensSystemSettings`：「我的 → 语言」打开系统设置中本 App 的页面                        | iPhone 18 Pro           | 通过     | `settings`、`system-settings-for-app`                                                                |
| `testSwitchingLanguageInSystemSettings`：见「语言切换」                                                   | iPhone 18 Pro           | 通过     | `system-language-*`、`app-after-system-language-*`                                                   |
| `testFileSizeAndDateFollowTheLocale`：见「语言切换」                                                      | iPhone 18 Pro           | 通过     | `file-info-*`                                                                                        |
| `testThreeColumnsAndProjectWindows`：⌘N 新建、三栏、上下文菜单「在新窗口中打开」、项目窗口                | iPad Pro 11（M5），横屏 | 通过     | `ipad-three-columns`、`ipad-context-menu`、`ipad-project-window`                                     |

### 语言切换（S04）

- 「我的 → 语言」显示当前语言，点击后经 `UIApplication.openSettingsURLString` 打开系统设置中本 App 的页面；部分模拟器构建停在设置首页，测试此时经「App → ADV.JS Studio」进入。
- `testSwitchingLanguageInSystemSettings` 不带语言启动参数，按作者的实际操作在系统设置里把本 App 的语言依次切到 English 和简体中文；系统重启 App 后，Tab 名称（Workspace／Me → 工作区／我的）与项目行的相对日期（「Edited …」→「编辑于…」）随之改变。
- 数字格式：英文与简体中文的小数点、千分位符号相同（CLDR），二者之间看不出差别，因此 `testFileSizeAndDateFollowTheLocale` 另用德国地区格式验证数字跟随区域：同一 1.5 MB 文件在 en_US、zh_CN 显示「1.5 MB」，在 de_DE 显示「1,5 MB」；修改时间分别显示为 `10/22/2026, 12:00 AM`、`2026/10/22 0:00`、`22.10.2026, 0:00`（附件 `file-info-*`）。界面中的日期与数字都经 `FormatStyle` 按当前区域格式化，不拼接字符串。
- App 内即时切换语言未实现；如需要，先征得用户同意（见设计规格 S04）。

### 外部修改与冲突

- 项目会话以 `NSFilePresenter` 监听项目文件夹，外部修改经 400 ms 去抖后刷新；App 自己的写入经 `CoordinatedFiles` 并传入同一监听者，不被当作外部修改。
- StudioKit 测试覆盖：协调写入、未经协调的直接写入、App 自身写入不触发冲突、有未保存草稿时外部修改产生冲突，三种处理（保留我的、使用对方的、两者都保留）。
- UI 测试 `testFileChangedElsewhereWhileEditingKeepsBothVersions`：在 App 中编辑 `adv/world.md` 不保存，测试进程以 `NSFileCoordinator` 原子替换同一文件（等同「文件」App 或 iCloud 的写入）；App 显示冲突横幅，选择「两者都保留」后原文件为外部内容，草稿保存为 `world (mine).md`，文件列表中出现该文件。
- 「文件」App 中 iCloud Drive 项目的原地打开与安全作用域书签由 StudioKit `openInPlace` 测试覆盖（本机临时目录模拟）；跨设备修改与书签失效恢复列入 N7，在 P7 一并实测。

### iPad 与多窗口

- 三栏 `NavigationSplitView`：项目列表与「最近删除」、项目分区、内容；`Info.plist` 声明多场景，项目行上下文菜单与 ⌥⌘N 在新窗口中打开项目，每个窗口一个项目，窗口间会话互不影响（同一项目共用会话，最多保留 4 个）。
- 菜单命令：新建项目 ⌘N、在新窗口中打开 ⌥⌘N、导入 ⇧⌘I、从「文件」打开 ⌘O、保存 ⌘S、查找项目 ⌘F，以及系统侧栏切换；UI 测试以硬件键盘 ⌘N 新建项目。试玩 ⌘R 随 P4 播放器加入。
- 场景状态恢复：`SceneStorage` 保存 iPhone 的所选 Tab 与打开的项目、iPad 的侧栏选择与项目分区，以及项目窗口的分区；UI 测试中上一次运行留下的 Tab 会被恢复（测试因此在启动后先选 Tab）。
- 恢复时发现的问题与修复：上次留下的项目窗口在项目已删除后被系统恢复，显示「无法打开项目」和无效的「重试」（UI 测试清空数据后复现）。现在项目不存在时会话进入「已不存在」状态，项目窗口自动关闭；若此时没有显示项目列表的窗口，先打开一个。在其他窗口删除或移走项目时同样适用。StudioKit 新增对应测试。

### CI

P2 的首轮 CI（[YunYouJun/advjs#82](https://github.com/YunYouJun/advjs/pull/82)）发现三处问题，均已修复：

- **项目重名判断依赖卷是否区分大小写。** iOS 模拟器上 `ProjectStoreTests/rename()` 失败：改名为只差大小写的已有名称时，`fileExists` 没有拦住，移动时才报 Cocoa 516。iOS 真机卷区分大小写，项目又会在「文件」、iCloud 与其他电脑之间流转，因此改为列出目录后忽略大小写比较（`ProjectFolderName.isTaken`），项目改名、新建文件、文件改名统一使用；只改大小写的改名经中间名完成。新增测试，并在本机区分大小写的 APFS 磁盘映像上运行项目与会话测试（16 项通过）。
- **lint 检查了 Xcode 生成的资源目录 JSON。** `*.xcassets` 由 Xcode 按自身格式写入，加入 ESLint 忽略。
- **Web Studio `audioWorkspaceLifecycle` 的竞态测试按固定次数等待微任务**，在繁忙的 runner 上偶发失败，改为等待最终状态，再确认旧读取不会覆盖。

同时减少 CI 用量：

- 新增 `studio-changes` 作业（`scripts/ci/studio-changes.mjs`）：只有引擎打包的工作区源码、golden 用到的 fixture、`apps/studio-ios` 或共享构建配置变化时才运行 `studio-ios`；`studio-unit` 另覆盖 `apps/studio` 与全部工作区包。`launch-required` 改用 `scripts/ci/launch-required.mjs`，仅在 `studio-changes` 成功且报告无需运行时接受跳过；引擎测试校验打包进 `engine.js` 的每个源码文件都在过滤范围内，防止依赖新增后漏跑。
- `studio-ios` 作业：StudioKit（含 iOS JavaScriptCore golden 一致性）与 App 单测只在 iPhone 上跑一次；iPad 只跑自己的 UI 测试；去掉与 iOS 重复的 macOS `swift test`；依赖安装期间预先启动模拟器，减少「test runner timed out while preparing」这类等待（`dev` 上 P1 合并后的失败即为此）。

2026-10-28 继续核对 PR #82 的 [CI 失败运行](https://github.com/YunYouJun/advjs/actions/runs/39662323643)：构建和 App 单测成功，`testSwitchingLanguageInSystemSettings` 在系统设置中找不到语言入口。`UITests-iPhone.xcresult` 的失败附件 `App UI hierarchy for com.apple.Preferences` 确认已进入本 App 设置页，但页面只有 Siri、Search 和蜂窝数据，没有语言选项。单语言设备默认隐藏这个入口，不能仅增加等待时间修复。

在 Debug 和 Release 共用的 `Config/StudioApp-Info.plist` 中启用布尔值 `UIPrefersShowingLanguageSettings`，本地 `build-for-testing` 已核对最终 App 产物中的配置，按照 [Apple 的多语言应用说明](https://developer.apple.com/videos/play/wwdc2024/10185/)让系统始终显示 App 语言设置。App 单测校验生成的 Info.plist 配置和本地化资源，UI 测试仍真实切换 English／简体中文并验证界面及相对日期，仅在点击前增加有明确失败信息的存在性等待。修复以最新 PR head 的完整 CI 结果验收，不跳过语言测试或放宽 `launch-required`。

### 与清单的差异

- W06 独立部署包依赖 P4 的播放器打包，移到 P4；`.advpkg.zip` 导出已完成（分享面板与 `fileMover`）。
- W07 封面经相册选择器写入项目，随 P3 图片导入实现；「复制 ID」对应云端项目 ID，随 P5 云端能力实现。改名、描述、移除已完成。
- W08 概览目前显示章节、角色、场景、地点、音频、文件 6 项计数；Web 版 12 张内容卡片对应的列表与编辑入口随 P3 内容创作补齐。W09 的问题可跳转到文件，定位到行列随 P3 章节编辑器实现。
- 快速开始与 3 个比赛示例并入新建项目页（W03），模板「校园恋爱」打开后项目健康显示 4 个错误：模板引用了未附带的角色文件，Web Studio 同样如此，P3 修正模板。

## N1–N16 状态

| 编号 | 状态   | 备注                                                                                                                                                                                                                                                                                                                                                          |
| ---- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| N1   | 部分   | `Release` 模拟器包（`21.0 MB`）与 `AccessibilityAndPerformanceUITests` 3／3 已实测，50 章（`0.407 s`）与内存回落（`+0.87 MB`）达标；全一级入口 Release 手动冷启帧测与实机预算需合入后复核。                                                                                                                                                                   |
| N2   | 部分   | 对照清单已于 2026-10-21 经用户确认锁定。本地（W01–W11）、内容、章节、试玩、设置与 P6 分享／社区能力已全量接入原生界面；「暂不迁移」项显式注明边界；真实云端写操作受 `api.yunle.fun` SSO 阻塞。                                                                                                                                                                |
| N3   | 部分   | P1：内容往返保留规则在 Web Studio 与引擎共用；golden 335 例双端一致；P3/P4 已完成本地保存往返验证。                                                                                                                                                                                                                                                           |
| N4   | 通过   | 角色／场景／地点／音频增删改、HEIC／PNG／封面图与音频重开试玩已在前置 `#112`、`AudioAuthoringUITests` 与 `ContentAuthoringUITests` 验证通过。                                                                                                                                                                                                                 |
| N5   | 通过   | TextKit 2 高亮、后台诊断定位、角色／场景补全、输入辅助栏、查找替换、`⌘S`/`⌘R` 与 `50 章`（`0.407 s`）均已在章节测试与 `StudioAppTests` 验证通过。                                                                                                                                                                                                             |
| N6   | 通过   | 离线试玩（含 `star-map`／`civilization`、立绘、BGM、选择支、存读档、Inspector、独立部署包导出）在 Debug／Release 验证通过，切后台与退出后物理内存增量均值 `+0.87 MB`。                                                                                                                                                                                        |
| N7   | 部分   | P2：文件协调、外部修改刷新与草稿冲突（三种选择）有 StudioKit 测试与模拟器 UI 测试；iCloud Drive 跨设备修改与书签失效恢复待实机复测。                                                                                                                                                                                                                          |
| N8   | 部分   | SSO 配置／JWKS／Registry 架构、Keychain、Ed25519 验签、v1/v2 合约、SSE 恢复、Diff 事务应用撤销与云端工作副本同步已在 StudioKit 与 Mock UI 测试通过；真实环境本人登录、实扣点数 AI 任务与 `advjsAssets` 实传受 `api.yunle.fun` 服务端返回 404 阻塞。                                                                                                           |
| N9   | 部分   | `StudioCanonicalLinks` 固定 `https://studio.advjs.org`、QR 码／PNG 卡片及三路由通用链接 Mock UI 测试（2／2）通过；线上 AASA 公网生效待合入 `dev` 后部署。                                                                                                                                                                                                     |
| N10  | 通过   | iPad 三栏、双窗口独立会话与试玩、台前调度尺寸切换、`⌘N`/`⌘R`/`⌘S`、`LibraryView` `.advpkg.zip` 拖放及 `.hoverEffect` 已实现，并通过 `IPadLayoutUITests`。                                                                                                                                                                                                     |
| N11  | 通过   | `ProjectRowLabel` 辅助功能字号多行、`Reduce Motion` 守卫、`.sensoryFeedback` 触感及 `testAccessibilityXXXLAndDarkModeCoreFlow`（Dark + XXXL 全流程）通过。                                                                                                                                                                                                    |
| N12  | 不适用 | 用户确认 Capacitor 壳从未上传 App Store Connect，无数据需要迁移（`apps/studio/ios/` 与 `@capacitor/ios` 已随 PR #117 合入 `dev` `b34ab8b2` 退役移除）。                                                                                                                                                                                                       |
| N13  | 通过   | `PlayerSchemeHandler` 路径穿越与 symlink 拦截、`PlayerView` 只读隔离及未内置插件编译拒绝已由 `StudioAppTests` 与 `#98` 验证。                                                                                                                                                                                                                                 |
| N14  | 通过   | P1 共享包回归通过；PR #115（晴空蓝品牌）与 PR #117（去 Ionic，Web Studio 108 测试文件／905 用例、`studio-pages-build` 与桌面／浏览器 CI 全绿）均已合入 `dev`（`b34ab8b2`）。                                                                                                                                                                                  |
| N15  | 通过   | 5 分片并行 iOS CI（PR #119 与 PR #120 已合入 `dev`，PR #120 CI 23／23 与 PR #117 CI 27／27 全绿），覆盖 Node/JSC golden、`StudioKit`、`StudioAppTests`、全部 XCUITests（`iphone-other` 涵盖 `AccessibilityAndPerformanceUITests` 与 `ShareAndUniversalLinkUITests`），以及 `Debug-iphonesimulator/StudioApp.app <= 51200 KB` 包体门禁（CI 实测 `37376 KB`）。 |
| N16  | 部分   | `PrivacyInfo.xcprivacy`、`Info.plist` 合规键、App Review 2.5.2/3.1.1/4.8/5.1 复核、`CAPACITOR.md`／`RELEASE.md`／`roadmap.md` 已更新；`xcodebuild archive` 受 `org.advjs.studio` Associated Domains 描述文件缺失阻塞，TestFlight 上传待用户介入。                                                                                                             |

## 已知问题与待办

- 安装 iOS 26 模拟器运行时，在最低版本上运行同一探针。
- 登录配置已上线：Studio 托管文件（[YunYouJun/advjs#77](https://github.com/YunYouJun/advjs/pull/77)、[YunYouJun/advjs#78](https://github.com/YunYouJun/advjs/pull/78)），Provider 修复与 Registry 发布（[YunLeFun/www.yunle.fun#134](https://github.com/YunLeFun/www.yunle.fun/pull/134) 至 [#136](https://github.com/YunLeFun/www.yunle.fun/pull/136)）。
- 登录端到端：由用户本人在 `ADVSpike iPhone 18 Pro` 模拟器的系统登录页中登录云乐坊，记录兑换、`signin/custom`、`user/me` 与退出结果（探针只记录状态码与字段是否存在）；P1 起按主计划并行推进。
- Web Studio 编辑已有正文的章节时不写入表单中的标题与梗概（既有行为），原生端已用 `updateChapterMd`；P3 统一章节表单。（已解决：Web Studio `apps/studio/src/utils/contentFormMarkdown.ts` 已随 `bfb3dce5` 改为统一调用 `updateChapterMd`。）
- 引擎关闭后内存不立即回到基线（见 P1 内存表），P7 以 Instruments 复测。
- 「校园恋爱」模板引用了未附带的角色文件，新建后项目健康显示 4 个错误（Web Studio 相同），P3 修正模板。（已解决：`packages/core/src/project/templates.ts` 已随 `aae86dd7` 补齐 `ye-qing`、`lu-yuan`、`su-xiaoyu` 与 `homeroom-teacher` 角色文件。）
- UI 测试在 iPad 横屏下用 `XCUIApplication.screenshot()` 得到旋转且被裁切的图像，改用整屏截图。
