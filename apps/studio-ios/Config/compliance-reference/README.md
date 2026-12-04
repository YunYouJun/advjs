# iOS Compliance Reference Templates

本目录保存原 Capacitor iOS 壳（`apps/studio/ios-templates/`，已随 Web Studio 去 Ionic 与 Capacitor iOS 退役计划移除）中与 App Store 审核合规相关的参考模板，供原生 SwiftUI App（`apps/studio-ios`）在 P8 合规清查与发布阶段吸收进 `apps/studio-ios/Config/StudioApp-Info.plist` 与原生 App target：

| 参考文件                | 建议落地位置                                    | 说明                                       |
| ----------------------- | ----------------------------------------------- | ------------------------------------------ |
| `Info.plist.patch.xml`  | `apps/studio-ios/Config/StudioApp-Info.plist`   | App 元信息 + Usage Descriptions + 出口加密 |
| `PrivacyInfo.xcprivacy` | `apps/studio-ios/StudioApp/`（加入 App target） | iOS 17+ 强制要求的隐私清单                 |

> 本目录位于 `apps/studio-ios/Config/compliance-reference/`，不处于 Xcode `PBXFileSystemSynchronizedRootGroup`（仅 `StudioApp`、`StudioAppTests`、`StudioAppUITests` 为同步目录），不会在未审核前自动打入原生包体。

## 关键决策（继承自原合规清单）

- **`ITSAppUsesNonExemptEncryption = false`** — Studio 仅使用 HTTPS 调用第三方 AI API，不含自定义加密算法，免出口合规年度报告
- **`NSPhotoLibraryUsageDescription`** — Studio 支持从相册选择封面图与角色头像
- **`NSCameraUsageDescription`** — 暂不需要（未实现拍照功能，如以后加可补）
- **`NSAppTransportSecurity`** — 不放宽 ATS，确保所有第三方 API 走 HTTPS
- **PrivacyInfo 中的 `NSPrivacyAccessedAPITypes`** — 声明 `UserDefaults` 与 `FileTimestamp` 原因码（`CA92.1` / `C617.1` / `0A2A.1`）；在原生 P8 吸收时请结合 SwiftUI 实际调用的 Required Reason APIs 复核
