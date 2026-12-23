# AI-First Editor 与叙事地图架构规格

- 日期：2026-12-23
- 状态：已确认（2026-12-23）；Phase 0–3（含 Web Editor、MCP 与 iOS Studio 引擎／Swift StudioKit）已全部完成并验证
- 适用范围：Editor（`editor/core`、`apps/desktop`）、`@advjs/agent`、`@advjs/mcp-server`、叙事分支图（Story Map）与 `.chapter.json` 兼容边界
- 上游定位：[ADV.JS 产品定位](/about/product-positioning)、[AI 优先战略](/ai/ai-first-strategy)

## 1. 背景与核心结论

在 AI 编码与内容生成能力成熟的背景下，传统游戏引擎正在重新评估重型可视化编程（Visual Scripting）的投入产出比。例如 Unreal Engine 6 已决定移除 Blueprints，全面转向文本化语言 Verse、Scene Graph 与 AI/MCP 工作流。原因在于**连线式逻辑编程对 AI 极不友好**：拓扑状态难以 diff、难以稳定生成与重构，且人类与 AI 无法共享同一套可读的事实源。

但互动叙事领域需要明确区分两种本质不同的节点图：

| 图类型                          | 用途                                     | AI 时代的价值                                                                |
| ------------------------------- | ---------------------------------------- | ---------------------------------------------------------------------------- |
| **逻辑编程图（Visual Script）** | 用拖线拼装条件分支、变量运算、事件流     | 编写价值显著下降；纯文本（`.adv.md`）对 AI 与人类 diff 更可靠                |
| **叙事拓扑图（Story Map）**     | 展示章节结构、选项分支、结局可达性与断链 | 价值更高；人类难凭长文本一眼掌握全局拓扑，自动绘图是理解与审阅 AI 产出的刚需 |

**核心结论**：ADV.JS 的 Editor 不再投入重型拖拽连线编程，而是收敛为 **「AI 主导修改 + 自动生成的叙事分支图 + 极薄手动编辑」** 工作台。

## 2. 四条架构原则

### 2.1 单一真相源（Markdown-First）

标准项目以 `.adv.md`、角色／场景 Markdown、`adv/settings/game.json` 与 `adv/assets.json` 为唯一事实源。叙事分支图始终由 `compileProject` 产出的 `RuntimeProgram` **单向投影生成**，不持久化独立画布坐标，也不引入与源码并行的第二套编辑草稿状态机。

### 2.2 故事流程可视化是一等公民（不依赖 `.chapter.json`）

自动绘制并展示故事流程图是核心用户体验，而非附属工具。作者使用纯 `.adv.md` 项目即可获得完整的叙事分支图——复用并演进现有只读项目分支图能力（分层概览、段落聚合、静态可达性诊断与源码行定位），无需手动连线或维护 `.chapter.json`。

### 2.3 AI 主导修改 + 极薄手动编辑（Thin Direct Manipulation）

大块剧本创作、分支扩张、跨章节重构与批量资产绑定交由 AI 完成（内置 Agent 或外部 Codex、Claude Code 等通过 CLI／MCP 协作）。

为避免改一个错别字或换一张表情都要等待模型往返，Editor 保留**低心智负担的最后一公里微调**：

- **保留（直接落盘到单一真相源）**：
  - 点击节点跳转 Monaco 对应源码行列；
  - 轻量确定性属性微调（修改台词文字、替换立绘／背景／BGM、修正跳转目标）。
- **冻结／停止投入**：
  - 画布拖拽连线编程；
  - 画布自由排版坐标持久化；
  - 节点内嵌重型条件与动作表单；
  - 与 `.adv.md` 并行的双格式编辑状态机。

### 2.4 `.chapter.json` 原生 Flow 格式冻结定位

`.chapter.json`（见[原生 Flow 文件项目](/guide/flow-projects)）定位为**冻结维护的兼容与数据交换格式**：

- 保留 `compileProject` 编译链路与只读流程展示兼容；
- 不再扩展重型可视化编辑 UI；
- 现有 `NativeFlowEditor` 及其关联状态层的具体瘦身、降级或收口方案在 Phase 2 实施计划中逐文件落定。

## 3. 叙事地图（Story Map）四大核心能力

| 能力                                 | 目标说明                                                                                                            | 当前状态                                                                              |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| **结构总览与可达性诊断**             | 章节概览 → 段落 → 详情分层自动排版，高亮断链、悬空目标、不可达分支与结局分布                                        | 已落地（含多章故事线联动，见[收敛计划](/plans/2026-12-23-editor-flow-consolidation)） |
| **试玩雷达（Playtest Radar）**       | 实时预览播放时在地图上高亮当前节点；支持点击任意节点直接从该节点启动试玩                                            | 已完成（Phase 3 M3.1）                                                                |
| **AI 提案结构 Diff 审阅**            | 将受约束的 `.adv.md` Proposal 投影为结构＋语义＋源码差异，审阅后写入并重投影                                        | 已完成（Phase 3 M3.3）                                                                |
| **AI 上下文锚点（Click-to-Prompt）** | 在图上点选节点或分支范围，生成精确 `file + line + nodeId` 与 `projectRevision` 上下文，供内置／外部 Agent／MCP 使用 | 已完成（Phase 3 M3.2）                                                                |

## 4. 产品协作边界

| 层级／产品          | 核心职责                                                                                                |
| ------------------- | ------------------------------------------------------------------------------------------------------- |
| **ADV.JS Platform** | 单一项目格式、确定性编译与校验（`compileProject`／`adv check`）、统一 `RuntimeProgram`、CLI 与 MCP 工具 |
| **ADV.JS Editor**   | 实时预览、叙事地图（四大能力）、AI 提案审阅、资产审阅与极薄手动直改；不绑死单一 AI 供应商               |
| **ADV.JS Studio**   | 移动优先的个人 AI 创作 SaaS，将底层工作流封装为对话式生成、轻量表单微调、试玩与分享                     |
| **ADV.JS Skills**   | 开放可复用的 Agent 工作流规范，贯穿内置与外部 Coding Agent                                              |

## 5. 分期演进与验收门禁

1. **Phase 0｜文档整理与索引重构**（已完成）：归档过时文档、清理冗余入口、补齐 `specs/`、`plans/`、`reports/` 索引与站点导航。
2. **Phase 1｜架构规格确认**（已确认）：确认本规格、同步更新[产品定位](/about/product-positioning)、[AI 优先战略](/ai/ai-first-strategy)与[叙事分支图指南](/guide/editor/flow)。
3. **Phase 2｜Editor Flow 层代码盘点与瘦身**（已完成并经过 Codex 审阅修复）：见 [Editor Flow 层收敛与瘦身实施计划](/plans/2026-12-23-editor-flow-consolidation)，已完成死代码清理、`NativeFlowEditor` 异步分包、跨格式试玩快照原语抽离与多章故事线联动。
4. **Phase 3｜AI 工作台闭环**（已完成并验证）：见 [叙事地图 AI 工作台闭环实施计划](/plans/2026-12-23-story-map-ai-workbench)，已打通「试玩雷达 → 图上选点上下文与提案契约 → 语义＋结构 Diff 审阅 → 零错误门禁写入重投影」跨 Web／MCP／iOS 闭环。

## 6. 归档文档中值得借鉴与沿用的设计沉淀

整理 [历史资料](/archive/) 时，以下 5 项设计经验仍具高复用价值，已纳入后续 Phase 2／Phase 3 规划：

1. **三层数据投影与单向压缩**（来自[节点编辑器 WIP 归档](/archive/guide/editor-flow-wip)）：原设想为「节点源 → 游戏 JSON → 运行时上下文」，现校正为「`.adv.md` 源码 → `RuntimeProgram` → 只读叙事地图 + 运行时上下文」，保留分层隔离、去除画布坐标持久化。
2. **节点／章节级 `plotSummary` 剧情摘要**（来自[生成策略归档](/archive/ai/generation-strategy)）：可作为可选 frontmatter／摘要字段，既提升叙事地图章节与段落卡片的可读性，也作为 Phase 3 Click-to-Prompt 的低 Token 上下文。
3. **左进度树 + 右流式预览 + 单步重试 + 前缀字节对齐 Prompt Caching**（来自 [2026 AI 应用大赛归档](/archive/studio/ai-contest-2026) §3.3、§4）：可中断（`AbortController`）、单步失败保留已生成内容、共享前缀缓存命中率 >70%，直接指导 Phase 3 Editor AI 提案生成交互。
4. **不可变 Proposal + 基线修订校验 + 用户审阅 Diff 后原子落盘**（来自[Studio 托管 AI 历史设计](/archive/2026-08-14-studio-managed-ai/design) §2.1、§3.1）：提案复用 `ProjectSourcePatch` 语义、任务生命周期与流式连接解耦、防静默覆盖，作为 Phase 3 Markdown 提案审阅的安全契约。
5. **多维只读自动拓扑视图**（来自[Studio 原开发路线快照](/archive/studio/2026-10-06-roadmap-snapshot)）：角色关系图谱、地点关系图、世界时间线均采用零手摆坐标的只读自动投影，印证了应将不同维度拆成轻量只读视图，而非塞进单一重型画布。
