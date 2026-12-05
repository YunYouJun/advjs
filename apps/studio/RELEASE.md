# ADV.JS Studio — TestFlight 内部测试发布清单

> iPhone／iPad 端已采用独立 SwiftUI 原生工程 `apps/studio-ios/StudioApp.xcodeproj`（原 Capacitor `apps/studio/ios/` 与 `ios-templates/` 已退役，合规件已吸收进 `apps/studio-ios/`）；Android 仍沿用 `CAPACITOR.md`。
>
> 目标:**TestFlight 内部测试组(最多 100 人)**。内部测试**无需** Beta App Review,只要应用在 App Store Connect 通过基础校验即可分发。

---

## 0. 前置环境

- [ ] macOS + Xcode 26+（与 Apple Developer Program 账号 / Team `QT792GAY4C`）
- [ ] Bundle ID `org.advjs.studio`（以及调试后缀 `org.advjs.studio.dev`）已在 Apple Developer Portal 注册，并启用 **Associated Domains** 能力
- [ ] App Store Connect 已创建 `org.advjs.studio` App 记录（SKU、主语言、分类）
- [ ] 若构建 Android：`pnpm cap:init:android` 与 JDK 17+ / Android Studio 仍按 [`CAPACITOR.md`](./CAPACITOR.md) 执行

---

## 1. 准备原生 iOS 引擎与播放器资源

```bash
# 以下命令均从 ADV.JS 仓库根目录执行
pnpm install
pnpm prepare:workspace studio-ios
pnpm -C apps/studio-ios build:engine
pnpm -C apps/studio-ios build:player
pnpm -C apps/studio-ios build:samples
```

---

## 2. 合规件核对（已内置进 SwiftUI 工程）

- **Entitlements**：`apps/studio-ios/Config/StudioApp.entitlements` 已声明 `applinks:studio.advjs.org` 与 `webcredentials:studio.advjs.org`
- **Info.plist 与本地化权限说明**：`apps/studio-ios/StudioApp.xcodeproj`（`ITSAppUsesNonExemptEncryption = NO`）、`apps/studio-ios/Config/StudioApp-Info.plist` 与 `apps/studio-ios/StudioApp/InfoPlist.xcstrings` 已内置中英双语 `NSCameraUsageDescription`、`NSPhotoLibraryUsageDescription`、`NSDocumentsFolderUsageDescription`
- **PrivacyInfo.xcprivacy**：`apps/studio-ios/StudioApp/PrivacyInfo.xcprivacy` 已直接纳入 `StudioApp` target bundle，声明 `NSPrivacyTracking = false`、`NSPrivacyCollectedDataTypes = []` 与 4 类 Required-Reason API（`CA92.1`、`C617.1`、`35F9.1`、`E174.1`）

---

## 3. Xcode 签名与项目设置

打开 `apps/studio-ios/StudioApp.xcodeproj`:

- [ ] **Signing & Capabilities** → 勾选 `Automatically manage signing`，选择 Team `QT792GAY4C`，确认已为其签名证书签发包含 **Associated Domains** 能力的 Provisioning Profile
- [ ] **General → Identity** → Bundle Identifier 为 `org.advjs.studio`，`MARKETING_VERSION` 与 `CURRENT_PROJECT_VERSION` 已按发版要求递增
- [ ] **General → Deployment Info** → iOS Deployment Target `26.0`（支持 iPhone + iPad）

---

## 4. 真机自测(走一遍 `CAPACITOR.md` 清单)

至少在 **一台 iPhone 真机** + **一台 iPad** 上跑通:

- [ ] 启动后无白屏、无崩溃
- [ ] Safe Area 适配(刘海 / Home Indicator 不遮挡)
- [ ] 暗色模式自动切换正常
- [ ] 创建项目 → 写一章 → 退出再进入项目仍在(Capacitor Filesystem 写入 `Documents/advjs/<projectId>/`)
- [ ] 选择封面图(从相册)→ 系统弹权限 → 选图后正确显示
- [ ] AI 设置页填入 DeepSeek 测试 Key → 测试连接成功
- [ ] **首次启动不再弹 telemetry 弹窗**(已默认 deny)
- [ ] **「我的 → 设置 → 隐私」入口存在**,内部 toggle 可切换
- [ ] 触觉反馈在编辑器交互时触发
- [ ] 旋转屏幕不导致布局错乱(iPad)

---

## 5. Archive 与上传

```bash
# 在 Xcode 中:
# Product → Destination → Any iOS Device (arm64)
# Product → Archive
# Window → Organizer → 选刚生成的 Archive → Distribute App
#   → App Store Connect → Upload → 选签名 Profile → Upload
```

上传后等 5–15 分钟 App Store Connect 处理完成 → 进入 TestFlight 标签页:

- [ ] 上传的版本(`0.1.0 (1)`)出现在 Builds 列表
- [ ] 状态从 "Processing" → "Ready to Submit"
- [ ] 填入 What to Test(中英文)、测试人邮箱
- [ ] 创建 Internal Testing 测试组,加自己 + 团队成员

---

## 6. 内部测试分发

- [ ] App Store Connect → TestFlight → Internal Group → Add Testers(邮箱必须是 App Store Connect 用户角色)
- [ ] 测试员邮箱收到 TestFlight 邀请邮件 / 推送
- [ ] 在测试机上装 [TestFlight](https://apps.apple.com/app/testflight/id899247664),用同一 Apple ID 接受邀请并安装 ADV.JS

> 内部测试**不需要** Beta App Review。只要构建被 App Store Connect 接受、在测试组里发布,测试员立刻可以装。

---

## 7. 已知未做(发布后 follow-up)

| 项                                       | 影响范围                                                                  |
| ---------------------------------------- | ------------------------------------------------------------------------- |
| Android 原生工程                         | 一并上 Google Play Internal Testing 时再做 `pnpm cap:init:android`        |
| 隐私政策上线后端                         | `https://advjs.org/privacy` 要部署 docs 站点更新后才生效;App 内已埋好链接 |
| 服务条款 (ToS)                           | 内部测试不强制,但开外部测试 / App Store 上架前要写                        |
| App Store 截图(6.7" iPhone + 12.9" iPad) | 上架时必须;TestFlight 内测可不传                                          |
| `release:ios` 自动化(fastlane/match)     | 后续每次发版可省手工 archive                                              |
| 崩溃 / 体验埋点(Sentry / TelemetryDeck)  | 当前依赖自家 telemetry,可补云端聚合                                       |
| 已登录账户购买 credit 的代理后端         | AI Key 自填的下一步,等用户量起来再做                                      |
| TestFlight 外部测试(最多 10000 人)       | 需 Beta App Review,发布前补隐私政策 + 完整 ToS                            |
| Android Play Privacy Declarations        | Android 上架时另填一份 Data Safety 表单                                   |

---

## 8. 每次 TestFlight 发新版的最短动作

```bash
# 改 Info.plist 中的 CFBundleVersion(自增 1)
# 改 package.json 与 SettingsAboutPage.vue 的版本号(若是 marketing 版本变化)

pnpm -C apps/studio build
pnpm -C apps/studio cap:sync ios

# 然后 Xcode → Product → Archive → Distribute App → Upload
```

---

## 9. 应急:被审核打回(外部测试 / 上架时)

最常见原因与对策:

- **缺隐私 / 缺 Usage Description** → 比对 `ios-templates/Info.plist.patch.xml`,补缺失的 `NS*UsageDescription`
- **PrivacyInfo 与 App Privacy 问卷不一致** → App Store Connect → App Privacy 把数据收集都选"Data Not Collected"
- **App Tracking Transparency** → Studio 不做跨 app 追踪,无需 ATT
- **第三方 AI Key 被认为是引导外部交易** → 在 AI 设置页加文案:"You bring your own key for direct API access. ADV.JS Studio does not process payment for third-party AI providers." 已在 `useAiSettingsStore` 注释里说明,UI 文案保持中性

---

更新这份清单的频率:**每次发版前 review 一遍**。
