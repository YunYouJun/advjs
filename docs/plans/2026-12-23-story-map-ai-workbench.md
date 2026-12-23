# 叙事地图 AI 工作台闭环实施计划

- 日期：2026-12-23（已根据 Codex Staff Review 修订）
- 状态：M3.1、M3.2 与 M3.3（含 Web Editor、MCP 与 iOS Studio 引擎／Swift StudioKit）已全部完成并验证（2026-12-23）
- 上游规格：[AI-First Editor 与叙事地图架构规格](/specs/2026-12-23-ai-first-editor-and-story-map)
- 前置计划：[Editor Flow 层收敛与瘦身实施计划](./2026-12-23-editor-flow-consolidation)（已完成并经过 Codex 审阅修复）
- 适用范围：`@advjs/core`（共享上下文与修订计算）、`editor/core`（叙事分支图、游戏预览联动）、`packages/agent`（提案审阅契约）、`packages/mcp-server`（只读节点上下文与提案工具）

## 1. 目标与复用边界

在不重新引入重型节点编程界面的前提下，把只读叙事分支图升级为 **AI 协作工作台闭环**：

```text
试玩雷达定位断点 / 跳转任意节点试玩
  → 图上选点生成带 projectRevision 的精确 AI 上下文锚点
  → 外部或内置 Agent 生成受严格 schema 约束的 Markdown 补丁提案
  → 叙事地图结合语义 Diff 与完整文本差异审阅，并支持草稿跳测
  → 经完整基线校验与零错误门禁后写入项目并自动重投影
```

复用与现状边界：

| 资产                 | 位置                                                            | 复用与修正                                                                                                            |
| -------------------- | --------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| 跨格式试玩快照原语   | `editor/core/app/utils/story-preview-address.ts`                | Phase 2 已抽离并修复响应式代理 `DataCloneError`；跳测时必须先完成 `loadGameFromConfig`，再从已安装程序构造快照        |
| 预览会话加载与横幅   | `editor/core/app/stores/useGameStore.ts`、`AdvGamePreview.vue`  | 复用 `loadGameFromConfig(config, { isCurrent, start: false, persistence: false })` 与会话横幅                         |
| 提案与基线冲突契约   | `packages/agent/src/proposals/review.ts`                        | **需加固**：当前仅阻止新增错误（不阻止既有错误）且保留可变 `candidate` 引用；Phase 3 必须改为零错误门禁并冻结审阅结果 |
| 项目写入与重投影     | `editor/core/app/stores/useProjectStore.ts`                     | 统一经 `writeProjectFiles` 写入并重投影；明确浏览器 OPFS／本地桥接仅保证**单文件原子替换**，并非跨文件 ACID 事务      |
| 只读叙事图投影与分页 | `editor/core/app/utils/project-flow.ts`、`project-flow-view.ts` | 复用 `projectFlowNodeSelection` 精准分页定位；但节点位置 ID 跨版本会漂移，Diff 不可仅按 `node.id` 匹配                |

## 2. 分里程碑实施方案

### M3.1｜试玩雷达（Playtest Radar：实时高亮 + 指哪玩哪）

#### 1. 实时播放高亮（Live Radar）

- 订阅 `$adv.store.state.cursor`（`chapterId` 与 `nodeId`，兼容 `.dialog-N` 展开后缀），复用 Phase 2 的**唯一匹配规则**：仅 `story`／`dialogue` 节点可高亮，精确匹配优先，避免共享父节点地址的多个 `choice` 同时高亮。
- 在章节／段落聚合视图高亮当前所在章节或段落卡片，同时提供文字标识（「当前播放」／`Playing`），不只靠颜色传达状态。
- 在 `ProjectFlowToolbar.vue` 新增「定位当前播放」按钮（仅预览已加载且存在有效光标时启用）：复用 `project-flow-view.ts` 的 `projectFlowNodeSelection` 切换到正确层级／页码，并等待 `AdvFlowEditor.vue` 布局完成后再居中。播放推进时**不自动重排，也不抢走用户视口**。

#### 2. 从任意节点启动试玩（Jump-to-Playtest）

- 新建 `editor/core/app/composables/useStoryMapPreview.ts`，严格按以下时序执行：
  1. 在入口将 Vue Flow 节点的响应式地址复制为普通对象 `{ chapterId, nodeId }`（避免 `DataCloneError`）；
  2. 调用 `resolveBrowserPreviewConfig` 准备预览配置；
  3. **先**执行 `game.loadGameFromConfig(config, { isCurrent, start: false, persistence: false })`，每次 `await` 后检查 `isCurrent()` 防止旧请求覆盖新会话；
  4. **再**从已安装的 `$adv.store.program` 与 `$adv.runtime.snapshot()` 调用 `createPreviewSnapshotAtAddress` 构造快照并执行 `$adv.runtime.restore(snapshot)`；
  5. 切换主区域至 `advjs.core/game`。
- **语义边界提示**：横幅明确标注跳测使用初始变量、不重放前序分支动作、存档仅当前会话有效；对插件活动、条件隐藏选项与不确定舞台状态提供明确降级提示。
- **紧凑交互**：`ProjectFlowNode.vue` 宽度固定 210px，不继续平铺多个图标按钮；将「从此处试玩」「复制 AI 上下文」「音频属性」等次要操作收进紧凑的 AGUI 溢出菜单（兼容键盘与 320px 窄面板）。
- **桌面安全边界**：Electron 桌面隔离预览（`window.advDesktop`）下默认禁用跳测并提示原因，不越界放宽预加载沙箱权限。

### M3.2｜AI 上下文锚点与共享提案协议基础

- 将上下文与修订计算下沉至 `@advjs/core`（复用 `packages/parser/src/content/chapter.ts` 与 `packages/core/src/project/compile.ts`），供 Editor 与独立发布的 `@advjs/mcp-server` 共享，避免 MCP 依赖 `editor/core`。
- `buildStoryMapPromptContext` 输出紧凑、确定性的 Markdown 上下文包，包含：
  1. 精确锚点（`chapterId`、`nodeId`、可选 `choiceId`、`source.path:line` 与统一规则计算的 `projectRevision`）；
  2. 可选 `plotSummary`（章节 frontmatter 摘要，沿用归档沉淀）；
  3. 受控局部源码窗口与总字节上限（统一约束源码、摘要、上下游边与诊断总量，严格控制在 MCP 256 KiB 限制内）；
  4. 直接入边／出边摘要与关联静态诊断。
- **统一修订范围**：明确 browser 与 Node 两端计算 `projectRevision` 的规范文件白名单（排除无关临时文件／构建产物），并定义只读 **Markdown Proposal Schema** 与模板生成方式，打通 M3.2 → M3.3 的互操作契约。
- 在 `@advjs/mcp-server` 新增只读工具 `adv_story_node_context`（复用同一共享构建函数与统一 256 KiB 输出守卫）。
- 节点操作菜单提供「复制 AI 上下文」（中性样式，遵循 [AGUI 设计规范](/agui/design)，无彩色 AI 装饰）。

### M3.3｜叙事地图结构 Diff 审阅与安全落盘

#### 1. 两层节点匹配 + 语义 Diff

- 不再假设编译器位置编号（`node-1`、`choice-1`）跨版本稳定。匹配顺序：
  1. 优先按显式锚点、`lineId`、显式 `choice.id` 精确匹配；
  2. 对无显式 ID 的普通节点／选项按章节段落做序列匹配（LCS）；
  3. 无法确定唯一对应关系时显式标记「歧义／待核对」，绝不静默伪造配对。
- **不止比较图拓扑**：`diffStoryProposal` 必须同时覆盖：
  - 图结构变更（节点／连线的新增、修改、删除、歧义）；
  - `RuntimeNode` 语义负载变更（条件表达式、动作参数、变量赋值、对白文本——防止如 `variables/set` 1→9 被静默吞掉）；
  - 完整源文件统一 diff（用户可在审阅时查看全部实际待写入内容）。

#### 2. 可信导入边界与冻结审阅

- 外部粘贴／导入的 JSON 提案必须经过严格校验：
  - 仅允许白名单补丁操作类型（拒绝未知 `kind` 与未授权字段）；
  - 仅允许修改标准项目章节来源白名单内的 `.adv.md` 文件（拒绝任意配置或越界文件重写）；
  - 严格限制提案体积、补丁条数与命令数量；
  - 审阅生成时对 `before`／`after`／`patches` 做**深冻结快照**，确保审阅后即便外部引用被修改，最终提交字节也严格等于用户已审阅内容。

#### 3. 零错误门禁与真实写入承诺

- **编译门禁**：采纳前要求提案编译结果 **error 诊断数为 0**（修正 `review.ts` 原仅拦截新增错误的口径），且无未保存源码草稿、无工作区切换、无基线修订漂移。
- **统一写入与诚实恢复**：经 `useProjectStore.writeProjectFiles` 写入并触发重新投影；明确标注浏览器 OPFS 与本地桥接仅保证**单文件原子替换**，并非跨文件 ACID 事务。多文件写入若中途失败，必须明确报告已完成／失败／未执行文件列表，保留提案草稿并提供手动恢复或撤销冲突处理路径。
- **AGUI 差异视觉规范**：遵循 [AGUI 设计规范](/agui/design)（绿色仅表达成功状态），Diff 标记不使用绿色表达新增，统一采用中性差异标签配 `+`／`~`／`−` 图标与文字说明（如 `+ 新增`、`~ 修改`、`− 删除`、`? 歧义`）。

## 3. 验证与验收清单

- **单测**：
  - `story-map-preview.test.ts`：覆盖先加载再快照时序（无 `ADV_RUNTIME_SNAPSHOT_MISMATCH`）、响应式代理输入（无 `DataCloneError`）、并发取消 `isCurrent`、跨项目切换、初始变量语义边界与桌面禁用态；
  - `story-map-prompt-context.test.ts`：覆盖 `choiceId` 区分、`projectRevision` 前后端一致性、`plotSummary` 与总字节预算裁剪；
  - `story-map-diff.test.ts`：覆盖位置 ID 漂移匹配、歧义标记、`variables/set` 1→9 语义变更检出、未知补丁 kind 拒绝、审阅后修改 candidate 不影响提交、零错误门禁、并发基线漂移与部分写入失败恢复；
  - `@advjs/mcp-server` 对应工具限额（256 KiB）与只读注解测试。
- **Playwright E2E**：覆盖实时高亮唯一性（含多选项与多句对白）、`projectFlowNodeSelection` 精准分页居中、跳测并还原背景、复制上下文、导入提案 JSON → 差异审阅 → 采纳落盘重投影，以及 320px 窄面板换行、键盘操作与亮暗主题检查。
- **工程检查**：`pnpm typecheck && pnpm -C editor/core build && pnpm docs:check`。

## 4. 非目标（Non-Goals）

- 不在 Editor 内嵌聊天对话框或绑定单一模型供应商（保持外部 Agent／CLI／MCP 与通用 Proposal 契约开放）；
- 不在叙事分支图上新增拖拽连线或节点内重型编辑表单；
- 不在 M3.1 放宽 Electron 预览沙箱的预加载权限边界。

## 5. 实施与验证记录

### M3.1｜试玩雷达（2026-12-23，已完成）

- 实现内容：
  - `editor/core/app/stores/useGameStore.ts`、`AdvGamePreview.vue`：泛化 `flowDraftPreview` 与横幅，区分 `story-map` 节点跳测提示与 `native-flow` 草稿试玩；
  - `editor/core/app/composables/useStoryMapPreview.ts`：先 `loadGameFromConfig(..., { isCurrent, start: false, persistence: false })` 再从已安装程序构造快照，对响应式地址／变量／程序统一解包避免 `DataCloneError`，桌面隔离预览下明确禁用；
  - `editor/core/app/components/system/flow/ProjectFlowNode.vue`、`ProjectFlowToolbar.vue`、`AdvFlowEditor.vue`：实现唯一高亮的「当前播放」文字标识与描边、「定位当前播放」按钮（复用 `projectFlowNodeSelection`，不被动抢占视口），以及收纳「从此处试玩」的紧凑 `AGUIDropdownMenu`；
  - `editor/core/uno.config.ts`：补齐 `STORY_NODE_META` 与 `i-ri-play-line` 至 safelist，修复抽离图标映射后 UnoCSS 静态扫描遗漏问题。
- 验证结果：
  - 定向单测（17 文件）：17/17 文件、179/179 用例通过（含新增 `story-map-preview.test.ts`、`story-map-radar.test.ts`）；
  - ESLint（本次修改／新增 TS & Vue 文件）：0 errors、0 warnings；
  - `pnpm typecheck && pnpm -C editor/core build`：通过；确认 `AdvFlowEditor`（`Cjy9hb2V.js`，89.4 KB）不含原生编辑器，`NativeFlowEditor` 独立拆出（`CW2WmJTD.js`，57.3 KB）；
  - 图标 CSS 检查：全部 18 个叙事图与操作菜单图标均已生成；
  - Playwright E2E：`editor-project-flow.spec.ts` 5/5 通过（8.7s），`editor-audio-workspace.spec.ts` 2/2 通过。

### M3.2｜共享上下文锚点：Core + Web Editor + MCP + iOS StudioKit（2026-12-23，已完成）

- 实现内容：
  - `@advjs/core` 新增 `packages/core/src/project/story-node-context.ts`：提供跨端（Browser／Node／JavaScriptCore）无 Node 依赖的 `computeCanonicalProjectRevision`（WebCrypto SHA-256，仅覆盖规范项目文件）与 `buildStoryNodeContext`（锚点、`choiceId`、`plotSummary`、行号窗口、上下游边、诊断与 UTF-8 字节预算）；
  - Web Editor：`project-flow.ts` 补充 `choiceId`，`ProjectFlowNode.vue` 操作菜单增加「复制 AI 上下文」，`AdvFlowEditor.vue` 调用 `@advjs/core` 导出写入剪贴板并弹出摘要 Toast；
  - MCP Server：新增只读工具 `adv_story_node_context`（`packages/mcp-server/src/story-context-tools.ts`，256 KiB 总线输出上限守卫）；
  - iOS Studio：`apps/studio-ios/engine/src/operations.ts` 新增向后兼容操作 `project.storyNodeContext`（`ENGINE_API_VERSION = 1` 不变）；`StudioKit` 新增 `EngineStoryNodeContext` 及 `EngineBridge.storyNodeContext`／`ProjectSession.storyNodeContext`（`Sendable`）。
- 验证结果：
  - `@advjs/core`、`@advjs/mcp-server` 与 `editor/core` 生产构建全部通过；
  - 定向单测：`tests/unit/core/story-node-context.test.ts`（5/5）、`tests/unit/mcp/mcp-story-context.test.ts`（2/2）、`tests/unit/editor/story-map-radar.test.ts`（3/3）及 `story-map-preview`／`editor-project-flow*` 共 8/8 文件、57/57 用例通过；
  - iOS Studio 引擎与 Swift：`build:engine`（705.8 KiB / 768 KiB 预算）、`test:engine`（29/29）、`golden`（389 用例，`sandboxMismatches: []`）、`swift test --package-path apps/studio-ios/Packages/StudioKit`（14 Suites / 60 用例）全部通过；
  - ESLint（0 errors、0 warnings）、`pnpm typecheck` 与 `pnpm docs:check` 全部通过。

### M3.3｜Markdown 提案语义＋结构 Diff 审阅与安全落盘（2026-12-23，已完成）

- 实现内容：
  - `@advjs/core` 新增 `packages/core/src/project/story-proposal.ts`（零 `node:*` 依赖，导出自 `@advjs/core/project`）：严格 schema v1 校验与白名单（仅 `raw-text`／`frontmatter-set`、仅规范 `.adv.md` 章节路径、体积 ≤ 256 KiB、补丁 ≤ 50 条）、`createMarkdownStoryProposalTemplate`、两层节点匹配（显式锚点／`lineId`／显式 `choice.id` → 归一化位置 `next` 的语义 LCS → 多节点移位显式 `ambiguous` 标记）、完整 `RuntimeNode` 语义负载 Diff（检出如 `variables/set` 1→9）、有界行级文本 Diff、**零错误编译门禁**（`afterErrorCount === 0` 且无修订漂移／空变更），以及对审阅快照与 `writes` 的递归深冻结；
  - Web Editor：`ProjectFlowProposalDrawer.vue`（默认折叠，中性 AGUI 差异标签 `+ 新增`／`~ 修改`／`− 删除`／`? 歧义`，不使用绿色表达新增，诚实标注逐文件原子替换边界）、`ProjectFlowNode.vue` 节点级中性 Diff 徽标、`AdvFlowEditor.vue` 集成基线模板复制、审阅定位与写入前工作区身份／未保存草稿／修订重校验守卫；
  - MCP Server：`packages/mcp-server/src/story-context-tools.ts` 新增只读工具 `adv_story_proposal_plan`（`readOnlyHint: true`，256 KiB 输出上限守卫，不写入磁盘）；
  - iOS Studio：`apps/studio-ios/engine/src/operations.ts` 新增向后兼容操作 `project.reviewStoryProposal`（`ENGINE_API_VERSION = 1` 不变）；`StudioKit` 新增 `EngineMarkdownStoryPatch`／`EngineMarkdownStoryProposal`／`EngineStoryProposalReview` 及 `EngineBridge.reviewStoryProposal`／`ProjectSession.reviewStoryProposal`（`Sendable`）。
- 验证结果：
  - `@advjs/core`、`@advjs/mcp-server` 与 `editor/core` 生产构建全部通过；
  - 定向单测（9/9 文件，49/49 用例）：含 `story-proposal.test.ts`（6/6）、`story-map-proposal-drawer.test.ts`（2/2）、`mcp-story-context.test.ts`（3/3）及既有雷达／上下文／故事线／试玩快照测试；
  - iOS Studio 引擎与 Swift：`build:engine`（`725 KiB` 量级 / `768 KiB` 预算）、`test:engine`（31/31）、`golden`（389 用例，`sandboxMismatches: []`）、`swift test --package-path apps/studio-ios/Packages/StudioKit`（14 Suites / 61 用例）；
  - ESLint（0 errors、0 warnings）、`pnpm typecheck` 与 `pnpm docs:check` 全部通过；
  - 集成验证范围说明：Playwright `editor-project-flow.spec.ts`（5/5）覆盖既有分层浏览、草稿保护、320px 窄面板、切换项目与刷新回归；新增提案审阅／语义 Diff／雷达／上下文锚点／门禁守卫与 iOS 桥接逻辑由定向 Vitest、引擎与 Swift `StudioKit` 测试覆盖。
