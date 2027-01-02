# 实施计划

本目录保存 ADV.JS 的任务分解、验收标准和执行交接。计划以日期和主题命名，与生成工具无关；功能状态以正文记录、当前实现和[验收报告](/reports/)为准，不能由计划文件的存在推断已经完成。

## 引擎与旗舰游戏

- [生产能力与《云乐坊：星海来信》实施计划](./2026-12-31-engine-production)（实施中）

## Editor 与桌面客户端

- [叙事地图 AI 工作台闭环实施计划](./2026-12-23-story-map-ai-workbench)（已完成并验证）：已打通试玩雷达、跨 Web／MCP／iOS StudioKit 共享 AI 上下文锚点，以及语义＋结构 Diff 审阅与零错误门禁安全落盘。
- [Editor Flow 层收敛与瘦身实施计划](./2026-12-23-editor-flow-consolidation)（已完成并验证）：清理死代码、`NativeFlowEditor` 异步分包隔离、抽离跨格式试玩快照原语并重构多章故事线联动。
- [Editor 表单布局统一](./2026-10-28-editor-form-layout)（已完成，[报告](/reports/2026-10-28-editor-form-layout)）：共享字段行、布局与控件尺寸 token。
- [Editor 共享微动效](./2026-10-27-editor-motion)（已完成，[报告](/reports/2026-10-27-editor-motion)）：共享动效 token、浮层、对话框与通知反馈。
- [Editor 音频工作区视觉精修](./2026-10-27-editor-audio-polish)（已完成）：官方插件目录、批量配音与试听播放器的 AGUI 视觉精修。
- [Editor 批量配音与官方插件目录](./2026-10-27-editor-voice-catalog)（本机已验收）：批量配音入口与官方发现目录。
- [Editor 真实项目分支图与源码定位](./2026-10-09-editor-project-flow)（本地已验收）：只读剧情分支图、分层概览、源码定位与静态可达性诊断。
- [Editor 世界观、场景与章节创建](./2026-10-09-editor-content-creation)（本地已验收，[报告](/reports/editor-content-creation)）：Web 与桌面原生「故事 → 创建」三入口。
- [Editor 内嵌预览与通用游戏操作栏](./2026-10-07-editor-preview)（已验收，[报告](/reports/editor-preview)）：内嵌、独立与实时预览。
- [Editor 中央欢迎页与示例项目](./2026-10-07-editor-welcome)（已验收，[报告](/reports/editor-welcome)）：空窗口中央欢迎页与默认示例项目模板。
- [桌面多项目窗口与状态反馈](./2026-10-07-desktop-project-windows)（已验收，[报告](/reports/desktop-project-windows)）：多项目窗口与状态栏反馈。
- [Electron 桌面客户端实施计划](./2026-10-06-electron-desktop)（已完成，[报告](/reports/electron-desktop-acceptance)）：本地打开、编辑、保存刷新、预览与 Web 导出。
- [Electron 执行交接提示词](./2026-10-06-electron-desktop-handoff)（交接提示词）：引用主计划启动执行会话。
- [Editor UI 插件机制](./2026-10-05-editor-ui-plugins)（首版已实施）：桌面 Editor UI 插件注册与文档。

## Studio 创作伙伴与原生 App

- [Studio Web 去 Ionic 与清理 Capacitor iOS 壳实施计划](./2026-12-03-studio-web-remove-ionic)（已完成，[报告](/reports/studio-web-remove-ionic)）：迁出 `@ionic/vue`／`ionicons`，统一到 Reka UI + UnoCSS + `S*` 组件层。
- [Studio Web 去 Ionic 执行交接提示词](./2026-12-03-studio-web-remove-ionic-handoff)（交接提示词）：引用主计划启动执行会话。
- [Studio 创作 Agent 渐进迁移实施计划](./2026-12-24-studio-authoring-agent-migration)（已完成并收口）：P0–P6、双仓旧制作组清理（`8a382de9` / `YunLeFun/api@245b413`）与生产部署已关闭收口（Issue [#159](https://github.com/YunYouJun/advjs/issues/159)）；旧六角色方案与试跑记录已归档至[历史资料](/archive/#studio-六角色创作伙伴旧方案)。
- [Studio iPhone／iPad 原生 App 实施计划](./2026-10-21-studio-native-ios)（进行中，[报告](/reports/studio-native-ios-acceptance)）：SwiftUI 原生界面、JavaScriptCore 引擎、WKWebView 试玩与发布。
- [Studio 原生 App 执行交接提示词](./2026-10-21-studio-native-ios-handoff)（交接提示词）：P1–P4、P6、P7 与 M1–M6 已完成，仅余真机/云端与签名门禁项，需 macOS + Xcode。

## 音频与首发

- [语音供应商资源清理与音文同步](./2026-10-27-voice-lifecycle-alignment)（已完成，[报告](/reports/2026-10-27-voice-lifecycle-alignment)）：可选清理、真实时间轴与逐字高亮。
- [音乐创作与背景音乐／主题曲工作流](./2026-10-12-ai-background-music-generation)（本地已验收）：创作方案交接、文件导入、试听采用与播放绑定。
- [多轨音频与 AI 配音实施计划](./2026-08-12-audio-system-implementation)（分阶段实施中，[报告](/reports/2026-10-11-audio-runtime-implementation)）：AudioEngine、多轨混音与本地／托管配音链路。
- [首发 P0 执行清单](./2026-08-11-launch-readiness-p0)（执行清单）：`advjs`、`@advjs/editor`、`@advjs/mcp-server` 与核心 Skills 首发门禁。

## 运行时、阅读体验与示例

- [NVL 模式与长文本阅读表现层实施计划](./2027-01-02-nvl-and-long-text-presentation)（已完成，[报告](/reports/2027-01-02-nvl-and-long-text-presentation)）：前置基线冻结、可逆行内调度、`stage.reading` 状态机／`v3` 门禁、`AdvNvlBox` 与 Starter／Editor／CLI／iOS 本地验证通过。
- [交互叙事与视频演化实验计划](./2026-12-24-interactive-narrative-video-experiments)（基础底座已合入，实验一待手工执行）：确立可执行交互叙事定位、暂缓公共 Shot IR、补齐可重放执行记录底座并定义四项可终止视频验证实验。
- [《仓鼠》第一章视频改编实验包](./2026-12-24-hamster-ch1-video-experiment-kit)（待执行）：实验一手工改编材料包，提供第一章锚点、建议镜头表与返工记录表。
- [阅读跳过与玩家操作移植](./2026-11-18-reading-skip-controls)（已完成，[报告](/reports/2026-11-18-reading-skip-controls)）：浏览器、Editor、Studio 内嵌预览与 Extras 回想控制。
- [统一运行时基础](./2026-07-16-unified-runtime-foundation)（已完成）：纯数据 `RuntimeProgram` 契约、编译器与确定性 Runtime。
- [运行时导航、持久化与宿主统一](./2026-07-16-runtime-navigation-persistence-hosts)（基线计划）：精确跳转、快照检查点与 CLI／浏览器宿主统一。
- [Activity Renderer 与 Studio 插件](./2026-07-17-activity-renderers-and-studio-plugins)（基线计划）：插件活动 UI 注册与 Studio 白名单安装。
- [运行时观测与 Studio 诊断](./2026-07-17-runtime-observability-and-studio-diagnostics)（基线计划）：共享 Trace/Inspector 与诊断视图。
- [跨周目进度](./2026-07-17-runtime-meta-progression)（基线计划）：变量白名单跨周目持久化。
- [Starter 与仓鼠展示示例](./2026-07-17-starter-and-hamster-showcase)（示例计划）：分离入门模板与旗舰仓鼠示例。
- [仓鼠原文目录](./2026-07-17-hamster-source-catalog)（示例计划）：19 章节结构台账与角色／场景卡。
- [仓鼠完整剧情](./2026-07-17-hamster-complete-story)（示例计划）：可追溯源锚点的 19 章节改编与 A+ 路线。
- [ADV 内容创作技能](./2026-07-17-adv-content-skills)（技能计划）：`adv-adapt`、`adv-art` 与 `adv-hamster-demo`。

## 首页 AI

- [首页上手引导与 AI 辅助快速开发演示设计方案](./2027-01-01-home-onboarding-and-ai-workflow)（已完成并本地验证）：首屏三路线导引、四幕因果联动动画工作流、试玩区轻量首触引导与能力清单收拢。
- [首页 AI 模式 P0：无尽列车](./2026-10-22-home-ai-mode-p0)（本地已验收，[报告](/reports/2026-11-18-home-ai-p0-acceptance)）：自带密钥、按站生成 `.adv.md`、流式写入与按需加载（后续 P1 人生模拟器、自由输入与 P2 导出/分叉/续玩已于 `0a8a1148` 合入主分支）。

技术背景见[规格与设计记录](/specs/)，验证证据见[验收报告](/reports/)，文档维护遵循[写作指南](/contributing/writing-guide)。

Studio 方向统一见[开发路线](/guide/studio/roadmap)；已被取代的阶段表与运维材料见[历史资料](/archive/)。
