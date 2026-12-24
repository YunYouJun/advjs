# Studio 原生 App 执行交接

目标、任务和完成标准以[主计划](./2026-10-21-studio-native-ios)为准；本页只提供可复制的启动提示词，不维护第二份验收清单。

> [!IMPORTANT]
> 本计划依赖 macOS、Xcode 与 iOS 模拟器（`xcodebuild`、`swift test`、`apps/studio-ios/scripts/simulator-session.mjs`），请在具备模拟器的 macOS 环境运行，勿在无 Xcode 的 Linux 云端容器内执行 Swift 编译与模拟器验收。

## 续做提示词（当前起点：P3／P4 尾项 + P5–P8）

```text
在 /Users/yunyou/repos/github.com/YunYouJun/advjs 续做 iPhone／iPad SwiftUI 原生 ADV.JS Studio，直至完成主计划剩余阶段并满足 N1–N16 全部验收。

先阅读根目录与 apps/studio-ios 的 AGENTS.md、docs/plans/2026-10-21-studio-native-ios.md、docs/specs/2026-10-21-studio-native-ios-design.md、docs/about/design/studio-native.md 与 docs/reports/studio-native-ios-acceptance.md，并核对当前分支、提交历史与已有证据（P0 引擎与播放器可行性、P1、P2，以及 P3 音频／离线内容与 P4 离线试玩主体已完成，不重做已验证项）。

从当前未勾选阶段顺序推进：
1. P3／P4 尾项：补齐剩余内容表单／图片导入／TextKit 2 章节编辑体验、独立部署包导出（W06）、⌘R 运行、完整 Inspector 与 2 秒首帧性能复测，并核验 iPad 窄窗与多窗口（N4、N5、N6、N10）。
2. P0 登录实测 + P5 账号与托管 AI：完成 ASWebAuthenticationSession + Keychain 真实登录（需本人登录或服务端配置时记录阻塞并询问用户）、@advjs/agent 托管 AI 协议与 SSE 断网／切后台恢复、原生提案 diff 审阅与撤销、云端资源发布（N8）。遵循 /specs/2026-12-24-studio-authoring-agent，直接复用现有 Managed v2 与 StudioKit StoryProposal 审阅原语，不再实现独立的六角色 REST 客户端，并同步收敛 M2（ProposalReviewView 走 applyStoryProposalReview）、M3（全链路项目与账号身份绑定）及 M6（POST 前持久化请求键与 reconcileRequired 阻断）门禁。
3. P6 分享、社区与协作：规范 HTTPS 分享链接与通用链接、原生分享卡片／二维码、清单内社区能力，按规格落实或明确记录协作边界（N9）。
4. P7–P8 体验打磨、CI 与发布切换：性能与 VoiceOver／动态字体验收（N11）、App Review 合规清单（从 apps/studio-ios/Config/compliance-reference 吸收 PrivacyInfo.xcprivacy 与 Info.plist 键）、补齐 iOS CI workflow（N15）、上传 TestFlight 内部测试并核验 App Store Connect 处理完成、更新路线图与文档（N16）。注意：Web Studio 去 Ionic 与 Capacitor iOS 退役另见 docs/plans/2026-12-03-studio-web-remove-ionic.md。

主计划中的范围、架构决策、体验预算和 N1–N16 是唯一验收标准。保持所有本地模拟器测试通过 apps/studio-ios/scripts/simulator-session.mjs 串行执行；持续更新主计划与验收报告。遇到需要本人登录、服务端变更、签名或 App Store Connect 权限等真实阻塞时记录证据并询问用户，不绕过。不得 force push，不得自动提交 App Review 或公开发布到 App Store。
```
