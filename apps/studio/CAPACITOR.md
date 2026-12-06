# Capacitor 原生构建指南（Android）

ADV.JS Studio（`apps/studio`）使用 [Capacitor](https://capacitorjs.com/) 将 Web 应用打包为 **Android** 原生壳，同时保持纯 Web／PWA 构建与 Capacitor 运行时的懒加载隔离。

> **iOS / iPadOS 已迁至原生 SwiftUI 工程**：原 Capacitor iOS 壳（`apps/studio/ios/` 与 `@capacitor/ios`）已退役删除。iOS／iPadOS 开发、合规参考模板（`apps/studio-ios/Config/compliance-reference/`）与 TestFlight 发版请直接查阅 [`apps/studio-ios/`](../studio-ios/) 与 [`RELEASE.md`](./RELEASE.md)。

## 前置要求

- **Android**：JDK 17+ + Android Studio + Android SDK（API 33+）
- **资源生成**：`@capacitor/assets`（已加入 devDependencies）

## 快速开始

```bash
# 1. 构建 Web 产物
pnpm build

# 2. 初始化 Android 原生工程（首次）
pnpm cap:init:android  # 创建 android/ 目录

# 3. 生成图标和启动页（首次或更换素材后）
pnpm cap:assets        # 调用 @capacitor/assets 生成 Android 全套尺寸

# 4. 同步 Web 产物到原生工程
pnpm cap:sync

# 5. 打开原生 IDE 或运行到模拟器 / 真机
pnpm cap:open:android  # 打开 Android Studio
pnpm cap:run:android
```

## 配置

应用配置在 [`capacitor.config.ts`](./capacitor.config.ts):

```ts
{
  appId: 'org.advjs.studio',
  appName: 'ADV.JS',
  webDir: 'dist',
}
```

## 已集成插件

所有 `@capacitor/*` 插件均通过动态 `import()` 懒加载隔离在独立模块中，避免污染纯 Web／PWA 入口产物：

| 插件 | 用途 | 封装位置 |
| ---- | ---- | -------- |
| `@capacitor/status-bar` | 状态栏样式（自适应暗色模式） | `src/utils/capacitor.ts` → `initStatusBar()` |
| `@capacitor/keyboard` | 键盘行为（`KeyboardResize.Body` 模式） | `src/utils/capacitor.ts` → `initKeyboard()` |
| `@capacitor/haptics` | 触觉反馈（light/medium/heavy + notification） | `src/utils/capacitor.ts` → `hapticFeedback()` / `hapticNotification()` |
| `@capacitor/filesystem` | 原生文件系统 | `src/utils/fs/CapacitorFsAdapter.ts` |
| `@capacitor/app` | 应用生命周期 | 预留 |

## 资源生成 (`@capacitor/assets`)

替代过时的 `capacitor-resources`，统一使用 [`@capacitor/assets`](https://github.com/ionic-team/capacitor-assets):

```bash
pnpm cap:assets
# ↑ 等价于:
#   npx @capacitor/assets generate --iconBackgroundColor '#2563eb' \
#                                  --splashBackgroundColor '#ffffff' \
#                                  --android
```

源素材:

- `resources/icon.png` — 1024×1024 PNG（已就位）
- `resources/splash.png` — 2732×2732 PNG（已就位）
- *可选* `resources/icon-foreground.png` 和 `resources/icon-background.png` — 用于 Android 自适应图标

## 开发流程

1. **修改代码**：像平常一样开发 `src/`
2. **调试**：
   - 在浏览器开发：`pnpm dev`（最快迭代）
   - 在模拟器调试：改代码后 `pnpm build && pnpm cap:sync`，再在 Android Studio 里 Run
3. **热重载**（推荐）：参考 [Capacitor Live Reload](https://capacitorjs.com/docs/guides/live-reload)，在 `capacitor.config.ts` 中加入 `server.url` 指向本机 IP

## 平台特定验证清单

在 Android 真机／模拟器验证以下功能：

### Android

- [ ] 透明状态栏 overlay 模式工作正常
- [ ] 返回键行为正确（`vue-router` 导航栈 pop）
- [ ] Safe Area 适配刘海屏／挖孔屏
- [ ] `CapacitorFsAdapter` 可正常读写文件、文件选择器可用
- [ ] 键盘弹起时（`KeyboardResize.Body`）输入框不被遮挡
- [ ] **Service Worker 在 Capacitor 原生壳已被禁用**（由 `main.ts` 检测 `Capacitor.isNativePlatform()` 跳过 `useRegisterSW`，避免 WebView 缓存异常）

## 常见问题

**Q: Android Gradle 同步失败**
A: 确保 JDK 17+（`JAVA_HOME` 指向正确版本），首次同步需要网络下载依赖。

**Q: 修改 Web 代码后原生应用没更新**
A: 必须重新 `pnpm build && pnpm cap:sync`，然后在 Android Studio 里 Run（或重启 app）。

**Q: 旧文档中提到 `npx capacitor-resources` 或 `cap:*:ios`？**
A: `capacitor-resources` 已废弃，统一使用 `pnpm cap:assets`；iOS 原生壳已迁至 SwiftUI 工程 [`apps/studio-ios/`](../studio-ios/)，不再维护 `apps/studio/ios/`。

## 发布

- **Android**：参考 [Capacitor 官方指南](https://capacitorjs.com/docs/android/deploying-to-google-play)
- **Web / PWA 与原生 iOS（`apps/studio-ios/`）**：见 [`RELEASE.md`](./RELEASE.md)（原生 `StudioApp` target 已内置 `PrivacyInfo.xcprivacy`、`Config/StudioApp-Info.plist`、`InfoPlist.xcstrings` 及 `ITSAppUsesNonExemptEncryption=NO`）
