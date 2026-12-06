# ADV.JS Studio — 发版清单

> **平台分工说明（2026-12 更新）**：
>
> - **iOS / iPadOS**：已切换至原生 SwiftUI 工程 [`apps/studio-ios/`](../studio-ios/)，原 Capacitor iOS 壳（`apps/studio/ios/` 与 `@capacitor/ios`）已退役移除。iOS TestFlight／App Store 合规参考模板已迁入 [`apps/studio-ios/Config/compliance-reference/`](../studio-ios/Config/compliance-reference/README.md)，原生 iOS 发版与验收流程见 [`docs/plans/2026-10-21-studio-native-ios.md`](../../docs/plans/2026-10-21-studio-native-ios.md)。
> - **Web / PWA**：由本目录（`apps/studio`）构建发布，采用 Vue 3 + `vue-router` + Reka UI + UnoCSS + 自建 `S*` 组件层（无 Ionic 依赖）。
> - **Android**：继续通过 Capacitor 打包（见 [`CAPACITOR.md`](./CAPACITOR.md)）。

---

## 1. Web / PWA 发布前检查

```bash
# 在仓库根目录执行
pnpm install
pnpm --filter @advjs/studio build
pnpm -C apps/studio exec vitest run
```

校验要点：

- [ ] 生产构建（`apps/studio/dist/`）无构建错误，PWA Service Worker（`dist/sw.js`）生成正常
- [ ] `apps/studio` 单元测试全部通过
- [ ] 亮色／暗色模式、移动（`390×844`）与桌面（`1280×800`）视口下无横向溢出
- [ ] 试玩页内嵌 `AdvContainer`（`data-adv-ui="game"`）不污染宿主 `html.dark`
- [ ] 隐私政策链接（`https://advjs.org/privacy`）可访问，首次启动默认不开启遥测上报

---

## 2. Android（Capacitor）发布步骤

```bash
# 1. 构建 Web 产物
pnpm -C apps/studio build

# 2. 初始化 android/ 原生工程（首次）
pnpm -C apps/studio cap:init:android

# 3. 生成图标与启动页
pnpm -C apps/studio cap:assets

# 4. 同步 Web 产物与插件配置
pnpm -C apps/studio cap:sync

# 5. 打开 Android Studio 构建签名 AAB / APK
pnpm -C apps/studio cap:open:android
```

验证清单见 [`CAPACITOR.md`](./CAPACITOR.md)，上架 Google Play 时需补充 Data Safety 隐私声明。

---

## 3. 原生 iOS（TestFlight / App Store）引用

原生 iOS 工程独立位于 `apps/studio-ios/`：

- 隐私清单与 `Info.plist` 合规键参考：[`apps/studio-ios/Config/compliance-reference/`](../studio-ios/Config/compliance-reference/README.md)
  - `ITSAppUsesNonExemptEncryption = false`（仅 HTTPS 调用）
  - `NSPhotoLibraryUsageDescription`、`NSDocumentsFolderUsageDescription`
  - `PrivacyInfo.xcprivacy`（`NSPrivacyCollectedDataTypes` 为空，声明 Required-Reason APIs）
- iOS CI 与真机／模拟器验收标准：[`docs/plans/2026-10-21-studio-native-ios.md`](../../docs/plans/2026-10-21-studio-native-ios.md)
- 关键审核注意事项：
  - Studio 不做跨 App 追踪，无需 ATT
  - 托管 AI / 外部模型说明文案保持中性合规，不在 App 内引导绕过应用内购的外部支付入口
