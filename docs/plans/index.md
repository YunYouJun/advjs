# 实施计划

本目录保存 ADV.JS 的任务分解、验收标准和执行交接。计划以日期和主题命名，与生成工具无关；功能状态以正文记录、当前实现和验收证据为准，不能由计划文件的存在推断已经完成。

## Editor 与桌面客户端

- [Editor 表单布局统一](./2026-10-28-editor-form-layout)：共享字段行、布局与控件尺寸 token，以及真实正常／窄面板验收。
- [Editor 共享微动效](./2026-10-27-editor-motion)：共享动效 token、浮层、对话框与通知的轻量反馈及减少动态效果验收。
- [Editor 真实项目分支图与源码定位](./2026-10-09-editor-project-flow)。
- [Editor 世界观、场景与章节创建](./2026-10-09-editor-content-creation)。
- [Editor 内嵌预览与通用游戏操作栏](./2026-10-07-editor-preview)。
- [桌面多项目窗口与状态反馈](./2026-10-07-desktop-project-windows)。
- [Electron 桌面客户端实施计划](./2026-10-06-electron-desktop)：本地打开、资源编辑、保存刷新、游戏预览与 Web 导出。
- [Electron 执行交接提示词](./2026-10-06-electron-desktop-handoff)：启动执行会话；目标与验收只维护在主计划。
- [Editor UI 插件机制](./2026-10-05-editor-ui-plugins)。

## Studio 创作伙伴与原生 App

- [Studio Web 去 Ionic 与清理 Capacitor iOS 壳实施计划](./2026-12-03-studio-web-remove-ionic)：将 `apps/studio` 迁出 `@ionic/vue`／`ionicons`，统一到 Vue 3 + Reka UI + UnoCSS + `S*` 组件层，并退役 Capacitor iOS 壳；已完成（[验收报告](/reports/studio-web-remove-ionic)）。
- [Studio Web 去 Ionic 执行交接提示词](./2026-12-03-studio-web-remove-ionic-handoff)：启动执行会话；目标与验收只维护在主计划。
- [Studio 六角色创作伙伴实施计划](./2026-10-27-studio-creative-team)：导演统筹、六角色交付、可恢复任务与单 Agent 对照评测；待实施。
- [Studio iPhone／iPad 原生 App 实施计划](./2026-10-21-studio-native-ios)：SwiftUI 原生界面、JavaScriptCore 引擎、WKWebView 试玩与 TestFlight 发布。
- [Studio 原生 App 执行交接提示词](./2026-10-21-studio-native-ios-handoff)：启动执行会话（当前续做 P3／P4 尾项与 P5–P8，需 macOS + Xcode）；目标与验收只维护在主计划。

## 音频与首发

- [语音供应商资源清理与音文同步](./2026-10-27-voice-lifecycle-alignment)：可选清理、真实时间轴与逐字高亮。
- [多轨音频与 AI 配音实施计划](./2026-08-12-audio-system-implementation)。
- [音乐创作与背景音乐／主题曲工作流](./2026-10-12-ai-background-music-generation)：用户创作与 AI 方案交接、导入、试听采用和 Flow 播放；自动生成适配器另列后续任务。
- [首发 P0 执行清单](./2026-08-11-launch-readiness-p0)。

## 运行时与示例记录

- [统一运行时基础](./2026-07-16-unified-runtime-foundation)。
- [运行时导航、持久化与宿主统一](./2026-07-16-runtime-navigation-persistence-hosts)。
- [Activity Renderer 与 Studio 插件](./2026-07-17-activity-renderers-and-studio-plugins)。
- [运行时观测与 Studio 诊断](./2026-07-17-runtime-observability-and-studio-diagnostics)。
- [跨周目进度](./2026-07-17-runtime-meta-progression)。
- [Starter 与仓鼠展示示例](./2026-07-17-starter-and-hamster-showcase)。
- [仓鼠原文目录](./2026-07-17-hamster-source-catalog)。
- [仓鼠完整剧情](./2026-07-17-hamster-complete-story)。
- [ADV 内容创作技能](./2026-07-17-adv-content-skills)。

## 首页

- [首页 AI 模式 P0：无尽列车](./2026-10-22-home-ai-mode-p0)：自带密钥、按站生成 `.adv.md`、流式写入与按需加载。

技术背景见[规格与设计记录](/specs/)，文档维护遵循[写作指南](/contributing/writing-guide)。

Studio 方向统一见[开发路线](/guide/studio/roadmap)；已被取代的阶段表与运维材料见[历史资料](/archive/)。
