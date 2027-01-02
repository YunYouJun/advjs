# 技术规格与设计记录

本目录保存 ADV.JS 的技术方案、需求基线和架构决策。每份文档的状态和适用范围以正文为准；历史方案中的接口、命令和部署信息应结合当前实现核对。

## Editor 与 AI 工作台

- [AI-First Editor 与叙事地图架构规格](./2026-12-23-ai-first-editor-and-story-map)（Phase 0–3 已落地，单测／引擎／Swift／既有流程 E2E 已验证）：明确 AI 主导修改、只读优先叙事分支图、薄手动编辑边界与 `.chapter.json` 冻结定位。
- [Codex 资产工作流与云端 Agent 路线图](./2026-08-13-codex-asset-workflow-roadmap)（Phase 1-A 已实施）：资产工作流与外部 Agent/MCP 边界；其余阶段未授权实施。

## 运行时、跨平台与音频

- [NVL 模式与长文本阅读表现层技术规格](./2027-01-02-nvl-and-long-text-presentation)（已实现，[报告](/reports/2027-01-02-nvl-and-long-text-presentation)）：`syntax: 2`／`v3` 门禁、NVL 章节元数据与地址引用状态、可逆行内富文本、表面预设与跨宿主契约。
- [跨平台游戏设置](./2026-12-23-player-settings)（第一至三阶段已实现）：Web 游戏客户端与 Studio iOS 离线播放器的统一设置协议。
- [统一运行时与扩展体系](./2026-07-16-unified-runtime-design)（已实现）：纯数据 `RuntimeProgram`、`Snapshot`、确定性执行与插件活动协议。
- [多轨音频与 AI 配音系统](./2026-08-12-audio-system-design)（分阶段实施中）：运行时与两端音频管理、版本化音色设计及 COS 发布链路已实现，部署验收单独记录。

## Studio 创作伙伴与原生 App

### 原生 App

- [Studio iPhone／iPad 原生 App 设计规格](./2026-10-21-studio-native-ios-design)（已确认，模拟器验收中）：功能清单、P0 JavaScriptCore 可行性结论与架构决策。

### Studio 创作 Agent 与候选采用

总架构决策见[Studio 创作 Agent 架构规格](./2026-12-24-studio-authoring-agent)，渐进任务分解见[渐进迁移实施计划](/plans/2026-12-24-studio-authoring-agent-migration)（Issue [#159](https://github.com/YunYouJun/advjs/issues/159)）。以下 5 份领域规格由新架构保留复用，实际证据见各自文档及[实施报告](/reports/)：

- [Studio 创作 Agent 架构规格](./2026-12-24-studio-authoring-agent)（已完成迁移并收口，#159 已关闭）：单主创 Agent（`AuthoringMode` on Managed v2）、独立验证器、异步媒体任务与统一候选采用契约。
- [制作组候选采用与恢复协议](./2026-10-27-studio-creative-adoption)（部分实施）：不可变候选修订、事务写入、恢复与条件撤销。
- [美术方案的本机图片回流](./2026-10-27-studio-creative-art-import)（部分实施）：本机候选、字节核验、Catalog／绑定审阅与正式试玩显示。
- [配音方案的真实对白回流](./2026-10-27-studio-creative-voice-import)（部分实施）：真实对白导入、VoiceTake 试听选用与 Flow 稳定台词 ID 回流。
- [图片与配音的本机中断恢复](./2026-10-27-studio-creative-media-recovery)（部分实施）：Web IndexedDB 中断恢复与统一里程碑回执。
- [指定核心路径执行与报告](./2026-10-27-studio-creative-playtest)（部分实施）：隔离候选执行、源位置与配音检查报告。

被取代的导演交付建议、试跑执行契约与旧版原生接入清单已归档至[历史资料](/archive/#studio-六角色创作伙伴旧方案)。

## 首页 AI 与旗舰示例

- [首页 AI 模式：无尽列车、人生模拟器与自由输入](./2026-10-22-home-ai-mode-design)（已确认；P0 已通过本地验收）：自带密钥分段续写 `.adv.md` 的架构设计。
- [仓鼠旗舰 Demo 与创作调试体验](./2026-07-17-hamster-showcase-demo-design)（已确认）：旗舰作品与跨宿主调试体验设计。
- [仓鼠完整改编与内容流水线](./2026-07-17-hamster-full-adaptation-design)（已确认）：A+ 双模式与原作 19 章节改编流水线。

## Studio 托管 AI

当前产品边界见 [AI 服务说明](/guide/studio/ai-service)，客户端数据流见 [Studio 架构](/guide/studio/architecture)。已被取代的需求、设计、任务和运维材料集中在[历史资料](/archive/#studio-托管-ai)，不再与当前规格并列。

任务分解见[实施计划](/plans/)，验收记录见[验收报告](/reports/)，长期 UI 等设计契约见[设计文档](/about/design/)。
