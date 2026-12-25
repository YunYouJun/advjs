# Studio 原生 App 执行交接

目标、任务和完成标准以[主计划](./2026-10-21-studio-native-ios)为准；本页只提供可复制的启动提示词，不维护第二份验收清单。

> [!IMPORTANT]
> 本计划依赖 macOS、Xcode 与 iOS 模拟器（`xcodebuild`、`swift test`、`apps/studio-ios/scripts/simulator-session.mjs`），请在具备模拟器的 macOS 环境运行，勿在无 Xcode 的 Linux 云端容器内执行 Swift 编译与模拟器验收。

## 续做提示词（当前起点：仅余外部／人工门禁项）

```text
在 /Users/yunyou/repos/github.com/YunYouJun/advjs 收口 iPhone／iPad SwiftUI 原生 ADV.JS Studio 剩余的人工与外部权限门禁项（主计划 P1–P4、P6、P7、P8 合规与 CI、以及 #159 的 M1–M6 均已在代码与模拟器／CI 验证通过，不重做已验证项）。

先阅读根目录与 apps/studio-ios 的 AGENTS.md、docs/plans/2026-10-21-studio-native-ios.md、docs/specs/2026-10-21-studio-native-ios-design.md、docs/about/design/studio-native.md 与 docs/reports/studio-native-ios-acceptance.md，核对最新主干状态后，仅推进以下 4 项外部／人工门禁：
1. P0 登录实测：在 iOS 模拟器（ASWebAuthenticationSession + Keychain）由用户本人完成云乐坊 SSO 登录，记录兑换、signin/custom、user/me 与退出结果（不绕过认证）。
2. P5 真实云端闭环：在真实登录账号下复核托管 AI（Managed v2）实扣点数任务、SSE 恢复与 advjsAssets 短期上传（reserveUpload → PUT → finalizeUpload）端到端实传，以及线上 AASA 公网生效验证。
3. P8 签名与 TestFlight：由用户在 Xcode 为 org.advjs.studio 配置含 Associated Domains 能力的描述文件并完成 App Store Connect 认证后，执行 xcodebuild archive 与 TestFlight 内部测试上传，核验处理完成。
4. 可选最低版本核验：安装 iOS 26 模拟器运行时后运行同一探针，并按需以 Instruments 复测引擎关闭后内存回落。

主计划中的范围、架构决策、体验预算和 N1–N16 是唯一验收标准。保持所有本地模拟器测试通过 apps/studio-ios/scripts/simulator-session.mjs 串行执行；持续更新主计划与验收报告。遇到需要本人登录、服务端变更、签名或 App Store Connect 权限等真实阻塞时记录证据并询问用户，不绕过。不得 force push，不得自动提交 App Review 或公开发布到 App Store。
```
