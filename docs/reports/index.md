# 验收报告与审计记录

本目录保存 ADV.JS 的实际验证结果、环境信息、排查审计和迁移记录。计划目标见[实施计划](/plans/)，架构与需求基线见[技术规格](/specs/)。

## 引擎与旗舰游戏

- [生产能力与《云乐坊：星海来信》验证](./2026-12-31-engine-production)

## Editor 与桌面客户端

- [AI 示例项目与故事树快速编辑验证](./2026-12-27-story-quick-edit)记录《末班渡船》复验步骤、跨章试玩和存档隔离结果。
- [编辑器表单布局检查报告](./2026-10-28-editor-form-layout)：对应[表单布局统一计划](/plans/2026-10-28-editor-form-layout)。
- [Editor 共享微动效验收](./2026-10-27-editor-motion)：对应[微动效计划](/plans/2026-10-27-editor-motion)。
- [旧 Editor 分支选择性迁移记录](./2026-10-11-legacy-editor-migration)：`codex/three-kingdoms-editor` 逐项审计与迁入记录。
- [桌面多项目窗口与状态反馈验证](./desktop-project-windows)：对应[多项目窗口计划](/plans/2026-10-07-desktop-project-windows)。
- [桌面客户端发布与 CI 验证](./desktop-release-ci)：桌面打包与 CI 发布流程验证。
- [Electron 桌面客户端验收报告](./electron-desktop-acceptance)：对应 [Electron 实施计划](/plans/2026-10-06-electron-desktop)。
- [Editor 中央欢迎页与示例项目验证](./editor-welcome)：对应[欢迎页计划](/plans/2026-10-07-editor-welcome)。
- [Editor 内容创建验收](./editor-content-creation)：对应[世界观、场景与章节创建计划](/plans/2026-10-09-editor-content-creation)。
- [Editor 剧本插入与模型预览验证](./editor-authoring-tools)：剧本片段插入与模型预览验收。
- [Editor 人物头像验证记录](./editor-character-avatars)：人物头像展示与编辑验收。
- [Editor 内嵌预览与游戏操作栏验证](./editor-preview)：对应[内嵌预览计划](/plans/2026-10-07-editor-preview)。
- [Editor 保留视图生命周期验证](./editor-retained-views)：标签切换视图保留与释放验证。
- [编辑器 Vue DevTools 开关验证](./editor-vue-devtools)：DevTools 开关与行为验收。

## Studio 与原生 iOS

- [Studio 图片托管技术验证](./2026-12-27-studio-image-hosting)记录场景上传与项目同步的接口差异、本地图片往返和项目重开结果。
- [Studio Web 去 Ionic 与清理 Capacitor iOS 壳验收报告](./studio-web-remove-ionic)：对应[去 Ionic 主计划](/plans/2026-12-03-studio-web-remove-ionic)。
- [Studio iPhone／iPad 原生 App 验收报告](./studio-native-ios-acceptance)：对应[原生 App 实施计划](/plans/2026-10-21-studio-native-ios)。
- [原生 Studio 本地内容切片验收](./studio-ios-local-content)：#95 本地角色、场景、地点与知识库内容切片验证。
- [Studio Pages 构建耗时调查与优化](./2026-10-12-studio-pages-build)：Cloudflare Pages 构建瓶颈定位与优化。

## 音频与 AI 配音

- [语音资源清理与逐字高亮验收](./2026-10-27-voice-lifecycle-alignment)：对应[语音清理与音文同步计划](/plans/2026-10-27-voice-lifecycle-alignment)。
- [Breeze 作者语音集成验收](./2026-10-26-breeze-authoring-integration)：Breeze 本地作者语音集成验证。
- [音频管理与统一协议验收](./2026-10-11-audio-runtime-implementation)：对应[多轨音频与 AI 配音计划](/plans/2026-08-12-audio-system-implementation)。
- [音频管理与 TTS 插件审核](./2026-10-11-audio-authoring-audit)：规范与作者插件接入审核记录。
- [2026-10-11 音频运行时迁移记录](./2026-10-11-audio-migration)：仓鼠示例 16 章 BGM 映射核验记录。

## 运行时、控件、诊断与首页 AI

- [NVL 模式与长文本阅读表现层验收报告](./2027-01-02-nvl-and-long-text-presentation)：记录 `syntax: 2`、`stage.reading`、`AdvNvlBox` 与跨宿主验证结果及 1,000 检查点实测数据。
- [AdvScript 解析器与章节缓存验证](./2026-12-30-markdown-parser-evaluation#p0)记录换行规范化、源码映射、编辑性能和旧存档迁移结果。
- [《仓鼠》游戏界面与角色验收](./hamster-stage)记录多尺寸画面、图片下载量、剧情分支和存档验证。
- [《仓鼠》存档历史去重验收](./runtime-checkpoint-history)：对应 #150，验证 v3 检查点历史前缀共享与存档体积缩减。
- [《仓鼠》剧情时间线验收](./runtime-timeline)：对应 #152，验证 v4 块共享与跨章节访问 ID 回溯。
- [《仓鼠》存档索引与正文分离验收](./runtime-save-index)：对应 #153，验证三浏览器槽位摘要与满槽轮换开销。
- [有声视频导出验收](./video-export)记录剧情路线、浏览器音频、录制质量和音画同步。
- [首页无尽列车 P0 验收](./2026-11-18-home-ai-p0-acceptance)：对应[首页 AI 模式 P0 计划](/plans/2026-10-22-home-ai-mode-p0)。
- [阅读跳过与玩家操作验收](./2026-11-18-reading-skip-controls)：对应[阅读跳过计划](/plans/2026-11-18-reading-skip-controls)。
- [游戏设置页预览验收](./game-settings-preview)：游戏设置页与 Editor 内嵌实时预览验收。
- [Slider 封装验收](./slider-controls)：游戏 `AdvSlider` 与编辑器 `AGUISlider` 封装验证。
- [现有 3D 游戏接入运行时验证](./2026-10-08-headless-game-integration)：`@advjs/core/runtime` 嵌入 `dayun-kicker` 验证记录。
- [ADV.JS 剧情与资源静态诊断验证报告](./static-diagnostics-validation)：`adv check` 五类静态诊断验证。

## 构建、发布与依赖维护

- [工作区提交前验证](./2026-10-08-prepush-verification)：提交前多模块联合校验快照。
- [Studio、Editor、VRM 的 Pages 构建触发规则](./2026-10-12-pages-build-watch)：三个 Cloudflare Pages 项目的线上触发规则记录。
- [主要依赖升级验证记录](./2026-10-13-core-dependency-upgrade)：核心依赖升级验证快照。
- [ADV.JS 模块问题修复与验证](./module-validation)：全仓 `pnpm typecheck` 错误修复与验证。
