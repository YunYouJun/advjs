# Studio 创作 Agent 架构规格

- 日期：2026-12-24
- 状态：已确认（架构转向，进入渐进迁移；未实施目标契约以本文与迁移计划跟踪，不得视作已上线）
- 适用范围：`@advjs/core/project`、`@advjs/core`、`@advjs/assets`、`@advjs/audio`、`@advjs/agent`、`apps/studio`、`apps/studio-ios`、`editor/core`、`@advjs/mcp-server`
- 跟踪 Issue：[#159 feat(studio): 重构创作 Agent 为单主创 + 独立验证 + 统一候选采用架构](https://github.com/YunYouJun/advjs/issues/159)
- 迁移计划：[Studio 创作 Agent 渐进迁移实施计划](/plans/2026-12-24-studio-authoring-agent-migration)
- 上游定位：[AI-First Editor 与叙事地图架构规格](./2026-12-23-ai-first-editor-and-story-map)、[Studio AI 服务说明](/guide/studio/ai-service)
- 替代关系：本规格取代 [#38](https://github.com/YunYouJun/advjs/issues/38) 原定的六角色固定 DAG 编排、强制多阶段审批流、导演强制总结任务、A/B/C 托管试跑控制流与旧版原生独立制作组 REST 客户端方案；历史记录见[历史资料归档](/archive/#studio-六角色创作伙伴旧方案)。

## 背景与架构转向结论

原 #38（六角色创作伙伴）试图以「导演、编剧、角色设计师、美术指导、配音导演、试玩员」建立独立的 REST 任务图状态机、多阶段审批工作流与托管 A/B/C 盲评试跑。核对现有源码与历史试跑结果后，决定停止扩建固定六角色 DAG 编排，转向 **「单主创 Agent + 独立验证 + 异步媒体任务 + 统一候选采用」** 架构。

支撑该转向的关键事实如下：

1. **当前编排已受限于串行执行**：现有实现中 `CreativeTeamAvailability.maxConcurrentTasks` 固定为 `1`，`nextCreativeTeamTask()` 每次只调度单个可执行任务，`reduceCreativeTeamRun()` 承担全部派发、结算、返工、候选、采用、撤销与收尾，承担了多角色协调成本却没有获得并行收益。
2. **历史试跑未证明多角色收益**：2026-11-01 的真实积分试跑累计实扣 `158.806` 积分（详证保留在[试跑归档](/archive/2026-10-studio-creative-team/2026-10-28-studio-creative-pilot)），单 Agent 因预算耗尽失败，制作组因人物关系结构错误失败，双方均未产生可接受的完整作品或有效盲评结论。
3. **ADV 创作是强耦合的顺序任务**：大纲、世界观、人物设定、章节对白与分支共享大量隐性语境。在单一连续会话中按需切换模式、读取文件与工具，既能保持叙事连贯、减少交接损耗，也更利于前缀缓存复用。

六种创作职责仍具备明确的产品心智价值，降维保留为前端交互模式与工具约束，不再各自拥有独立的 Agent 身份、任务图生命周期和服务端调度协议。

### 允许保留的三类按需子任务

多 Agent／子任务仅在以下三类窄场景按需启用，且**默认只读、具备严格输出 schema、预算与截止时间上限，不得直接写盘、递归派发或拥有独立采用权**：

1. **独立审查（Fresh-context Verifier）**：使用全新上下文检查人物一致性、剧情矛盾与伏笔回收，不读取主创 Agent 的推理历史、自我评价或自评分。
2. **大规模只读分析**：长篇作品按章节分片提取事实、时间线与潜在冲突，返回带源码位置的结构化发现。
3. **作者显式要求的多方案探索**：作者明确要求生成多个相互独立的结局、角色方案或视觉方向候选时，允许并行产出独立候选。

## 目标架构与跨端边界

```mermaid
flowchart TD
  Web["Studio Web (apps/studio)"]
  IOS["Studio iOS (apps/studio-ios)"]
  Editor["Editor / MCP"]

  Web --> Managed["Managed Agent v2"]
  IOS --> Managed
  Editor --> Local["本地 / 外部 Agent"]

  Managed --> Primary["单主创 Agent (AuthoringMode)"]
  Context["Story Map 上下文 / 项目事实"] --> Primary

  Primary --> Candidate["不可变候选 (AuthoringCandidate)"]
  Local --> Candidate

  Candidate --> Verify["确定性验证 (compileProject + Runtime)"]
  Candidate --> Critic["独立语义审稿 (Fresh-context Verifier)"]
  Candidate --> Media["异步媒体任务 / 人工导入"]

  Verify --> Review["统一提案审阅 (Diff + 诊断 + 依赖)"]
  Critic --> Review
  Media --> Review

  Review --> Approval["作者明确批准"]
  Approval --> Tx["宿主工作区事务 (四态恢复)"]
  Tx --> Source["单一事实源 (Markdown / Catalog / Voice Ledger)"]
  Source --> Context
```

### 包与产品职责边界

| 模块 / 产品                      | 权威职责                                                                                       |
| -------------------------------- | ---------------------------------------------------------------------------------------------- |
| `@advjs/core/project`            | 规范修订计算、叙事节点上下文构建、结构化编辑、编译与语义／结构 Diff                            |
| `@advjs/core`                    | 确定性 `Runtime` 执行、指定路径回放与可复现轨迹                                                |
| `@advjs/assets`、`@advjs/audio`  | Catalog、稳定媒体身份、`VoiceTake`、声音指纹与过期规则                                         |
| `@advjs/agent`                   | 任务契约、上下文策略、候选生命周期、审阅、独立验证报告与采用协调                               |
| `YunLeFun/api`（共享 Runtime）   | 模型执行、提示词、能力登记、权限、预算、幂等、结算与 Prompt Caching 优化                       |
| Studio Web / Studio iOS / Editor | 本地工作区、草稿、真实媒体解码与试听、审阅交互与最终条件事务写入                               |
| `@advjs/mcp-server`              | 向外部 Agent 暴露只读上下文（`adv_story_node_context`）与提案规划（`adv_story_proposal_plan`） |

跨端约束：

- **Studio iOS**：不将 `@advjs/agent` 整包引入 iOS Engine（`apps/studio-ios/engine/`）；原生 App 直接复用现有 `StudioKit` 的 `ManagedAgentClient`、`AgentV2Projector`、`AgentSSEParser`、`AgentCoordinator` 与 `EngineBridge` 原语解阻 P5，**不再实现独立的六角色 REST 客户端**。
- **Editor / MCP**：保持开放、只读、不绑定 Studio 账号、积分或 `YunLeFun/api`；写入统一交由 Editor 的 `ProjectWorkspace` 执行。

## 单主创 Agent、交互模式与上下文策略

### 产品层 `AuthoringMode`

将原有角色身份收敛为单主创入口上的交互模式（以下为目标类型草案，非当前仓库已有导出）：

```ts
type AuthoringMode
  = | 'plan'
    | 'write'
    | 'character'
    | 'art-brief'
    | 'voice-brief'
    | 'revise'
```

- `mode` 仅用于选择上下文切片、提示词模板、允许的工具集与预期产物类型；服务端仍按 capability、工具、路径、产物类型与宿主能力做联合权限校验。
- 第一阶段继续复用 `packages/agent/src/capabilities/catalog.ts` 中的既有五项能力与 `packages/agent/src/managed/v2.ts` 的 REST/SSE 投影协议；未在服务端登记的新模式不得假装可用或自动降级为浏览器直连模型。
- 例如作者要求「让某一角色的这段对白更克制」，只需定位稳定台词 ID、读取人物档案与邻近上下文、产出受限候选、编译展示语义 Diff 并标出受影响的 `VoiceTake` 过期状态，无需前置生成导演计划或跑满全角色流程。

### 四层上下文与 Prompt Caching

复用 `packages/core/src/project/story-node-context.ts` 的 `buildStoryNodeContext()`（含 `chapterId`、`nodeId`、`choiceId`、`plotSummary`、源码窗口、入边／出边、关联诊断与 UTF-8 字节预算／截断标记）作为通用上下文底座，不再扩建旧版 `createCreativeTeamHandoff()`。

| 层级 | 内容                                               | 变更频率       |
| ---- | -------------------------------------------------- | -------------- |
| L0   | AdvScript 规则、工具 schema、安全边界与输出规范    | 随版本变化     |
| L1   | 世界观、已确认人物事实、大纲与风格约束             | 随相关文件变化 |
| L2   | 目标节点、分支上下文、源码窗口与必要上游候选       | 随任务变化     |
| L3   | 作者指令、最新编译／试玩诊断、待修复问题与预算状态 | 随执行变化     |

- **模型上下文与写入基线分离**：模型可仅读取目标切片，但可信宿主仍须持有足以完成编译、Diff 审阅与条件写入的完整快照。
- **Prompt Caching 归属 Runtime 优化**：稳定规则、工具定义与固定序列化置于前缀，时间戳、请求 ID、余额与用户指令后置，并按模型、提示词版本、权限范围与项目隔离缓存。通过 `AgentUsageSummary.cachedInputTokens` 观测收益（历史文档中的 70% 命中率仅作实验观测指标，不设生产发布硬门槛）。

### 结构化编辑优先

- 优先让模型提交结构化编辑意图（如稳定 `lineId`、原文与替换文本），由共享确定性工具定位并生成候选文件。
- 保留 `packages/core/src/project/story-proposal.ts` 既有的严格章节契约（如 256 KiB、50 条补丁、章节路径限制与深冻结机制），不为兼容角色或媒体而放宽章节限制。
- 允许大段重写走 `raw-text`，但须经过路径白名单、体积与来源基线校验。

## 统一候选与采用契约

仓库目前存在三条候选／提案实现路径：`packages/agent/src/proposals/review.ts`、`packages/agent/src/creative-team/` 与 `packages/core/src/project/story-proposal.ts`。新架构以 Story Map 的审阅原语与 Creative Team 的采用恢复语义为基础，统一外围生命周期，**不将三者压扁成无限制的 `ProjectSourcePatch[]`**。

### 目标契约草案（`AuthoringCandidate`）

以下为目标契约草案，并非当前仓库已导出类型：

```ts
interface AuthoringCandidate<TPayload = CandidatePayload> {
  schemaVersion: 1
  id: string
  projectId: string
  origin: {
    kind: 'managed' | 'local' | 'import' | 'author'
    taskId?: string
  }
  baseline: {
    revisionScheme: string
    projectRevision: string
    dependencies: readonly SourceDependency[]
  }
  fingerprint: string
  editedFrom?: CandidateReference
  upstream: readonly CandidateReference[]
  payload: TPayload
}

type CandidatePayload
  = | { kind: 'story', proposal: MarkdownStoryProposal }
    | { kind: 'character', proposal: CharacterProposal }
    | { kind: 'project', proposal: ProjectChangePlan }
    | { kind: 'media', proposal: MediaAdoptionPlan }
    | { kind: 'advisory', content: AuthoringAdvice }
```

核心不变量：

- **候选内容不可变**：作者手工修订产生新版本并通过 `editedFrom` 保留血缘；选定、拒绝、采用与过期状态由独立决定记录维护。
- **可选 `taskId`**：托管任务、外部 Agent/MCP、本机导入与作者修订共用同一审阅与采用入口，无需伪造零费用任务。
- **按 payload 分域规划写入**：普通章节修改优先使用 `reviewMarkdownStoryProposal()`；人物创建、章节注册、Catalog 与配音账本各自走受限规划器，最终保留 `before: string | null`、`after: string | null` 以支持新建与删除。

### 冻结写入集合与四态恢复

统一采用流程：

```text
Candidate
  → Schema 与权限校验
  → 物化隔离快照
  → 编译与语义／结构 Diff
  → 冻结审阅写入集合
  → 作者批准
  → 重验工作区与修订基线
  → 条件提交
  → 核验持久化结果
  → 记录采用回执
```

需要云端回执的操作保留 `prepare → local commit → confirm`；纯本地 Editor 提案直接使用宿主事务。统一保留四态恢复语义，并诚实表达浏览器文件系统不具备跨文件 ACID：

| 恢复状态   | 处理策略                                           |
| ---------- | -------------------------------------------------- |
| `before`   | 尚未写入，可明确继续或放弃                         |
| `after`    | 目标已全部落盘，仅补确认回执，禁止重复写入         |
| `partial`  | 核对目标仍属于审阅过的两版之一后再继续或还原       |
| `conflict` | 检测到作者或外部修改，保留新稿，禁止自动覆盖或补偿 |

## 独立验证器（Independent Verifier）

验证与生成解耦，提升为 Web、CLI、Editor、MCP 与原生宿主共享的一等能力。

| 验证层级           | 执行者                                   | 产出证据                                       |
| ------------------ | ---------------------------------------- | ---------------------------------------------- |
| 语法、引用、可达性 | `compileProject()`                       | 编译诊断与精确源码位置                         |
| 选择路径与指定结局 | `createAdvRuntime()`                     | 实际命令序列、状态快照与终止轨迹               |
| 图片、音频与绑定   | 可信宿主                                 | 原始字节 SHA-256、解码尺寸／时长与绑定核验结果 |
| 人设与剧情连续性   | 新上下文独立模型（不看生成者自评与历史） | 成对来源引文、疑点说明与待作者确认项           |
| 创作品质           | 作者                                     | 明确审阅、确认／排除与采用决定                 |

实证依据：基于冻结 fixture `packages/agent/test/fixtures/creative-team/v2/project.json`（「雨夜车站」）的对照实验显示，将两个选项的目标结局互换后，`compileProject()` 为 `0` 错误且 Story Proposal 的 `canApply` 为 `true`，但指定结局执行立刻检出 `0/2 ending_mismatch`。这证明**可编译的合法修改仍可能破坏作者规定的玩法结果**。

边界约束：

- 将 `runCreativePlaytest()` 从 `CreativeTeamRun` 与 `parseCreativeProject()` 耦合中逐步解耦，并解除 `parseCreativeProject()` 的 48 KiB 整项目限制对本地验证逻辑的绑定（模型请求单独限额）。
- 报告始终保留 `unverified` 字段，严禁把核心轨迹通过误写为画面、声音、宿主交互或全剧情一致性已通过。

## 异步媒体任务与人工导入

美术与配音采用独立于主创对话流的生命周期，未开放托管生成能力时保留人工导入主流程：

```text
Art / Voice Brief
  → 人工导入 或 受控托管 Job
  → 私有暂存区
  → 原始字节解码 + SHA-256 + 许可／来源核验
  → 媒体候选（与任务状态分离）
  → 预览 / 试听
  → 显式采用
  → Catalog / Voice Ledger / 章节或 Flow 绑定
```

必须保留的行为不变量：

- 媒体任务完成、登记、试听、选用（`selectedTake`）、采用与远程发布是彼此独立的状态。
- 关联台词、发音词典、声音 Profile 或授权变更会使对应候选过期；无关章节改稿后允许重新审阅并继续复用媒体候选。
- 撤销只恢复经过审阅的绑定与文件内容，不删除原始媒体字节。
- 异步托管媒体 Job 须继续遵守服务端账户并发与预算准入，不得另起队列绕过账务控制。

## 迁移红线与跨端安全不变量

### MUST_FIX（M1–M6）

| 编号 | 约束                     | 仓库现状与强制要求                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ---- | ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M1   | 拆分并统一修订／指纹语义 | 仓库现存四套哈希实现（`proposals/review.ts`、`creative-team/wire.ts`、`core/src/project/story-node-context.ts` 与 `AgentModels.swift`），文件覆盖范围与前缀不同。必须拆清 `projectRevision`、`contextFingerprint`、`candidateFingerprint`、`requestFingerprint` 与媒体原始字节 SHA-256；**禁止全局搜索替换 `computeAgentProjectRevision()`**——`apps/studio/src/stores/useCreativeTeamStore.ts:238` 与 `apps/studio/src/composables/useCreativePlaytest.ts:217` 正借用其计算 `{ request }` 与 `{ reference }` 意图键，直接替换到 `computeCanonicalProjectRevision()` 会导致不同请求撞成同一空集哈希。 |
| M2   | 收敛 iOS 采用路径        | `apps/studio-ios/Packages/StudioKit/Sources/StudioKit/Projects/ProjectSession.swift` 中 `applyStoryProposalReview(_:)` 含草稿、冲突、规范修订与条件回滚保护，而 `ProposalReviewView.swift` 仍在调用较弱的 `applyProposal(summary:patches:)`。必须收敛为同一可信审阅提交原语；允许部分勾选时须对选定集合重新编译并生成新审阅。                                                                                                                                                                                                                                                                        |
| M3   | 全链路身份绑定           | Web `useAgentProposalSession.ts` 与 iOS `AgentWorkspaceView.swift` 审阅入口须强制校验原始项目身份；相同内容的不同项目可能拥有相同 revision。全程绑定 `accountId + applicationId + projectId + workspace + taskId + generation`，覆盖 iPad 多窗口、换号、切项目与迟到 SSE。                                                                                                                                                                                                                                                                                                                           |
| M4   | 保留事务与四态恢复       | 统一候选层不得退化为 `createStudioAgentProjectWorkspace()` 的逐文件补偿，应复用 `commitStudioProjectFiles()` 的项目写队列、条件检查与补偿，并完整保留 `before / after / partial / conflict` 四态恢复。                                                                                                                                                                                                                                                                                                                                                                                               |
| M5   | 跨仓兼容与 iOS 应用边界  | `scripts/sync-creative-team-contracts.mjs` 向外部 `YunLeFun/api` 同步 21 个 TS 文件与 4 个 fixture，迁移完成前禁止直接删除或移动 `packages/agent/src/creative-team/`；iOS 当前 SSO `clientID` 为 `advjs-studio-ios`、AI `applicationID` 为 `advjs-studio-web`，须由 Runtime 明确确认应用登记、audience 与来源策略。                                                                                                                                                                                                                                                                                  |
| M6   | iOS 请求持久化与对账阻断 | `AgentCoordinator.startTask()` 须在首次 POST 前持久化幂等键与请求指纹，防强杀丢任务；`AgentTaskStatus.reconcileRequired` 在 Swift 中属非 active 状态，新任务准入须独立检查账务状态与预占，对账完成前阻断新派发。关闭生成能力后仍须允许查询历史、取消与恢复。                                                                                                                                                                                                                                                                                                                                         |

### SHOULD_FIX（S1–S7）

| 编号 | 关注点           | 要求                                                                                                                              |
| ---- | ---------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| S1   | 旧 Web 入口兼容  | 保留 `/tabs/workspace/creative-team` 兼容路由，渐进迁移 `CreativeTeamPage.vue`、`ContentEditorModal.vue` 与 `ProjectOverview.vue` |
| S2   | Store 边界收敛   | 统一任务主干，候选、验证与媒体按领域分 Store，旧制作组 Store 隔离在兼容层                                                         |
| S3   | SSE 偏移语义对齐 | TS 使用 UTF-16 `.length`，Swift 使用 `String.count`，协议须明确偏移单位并补充 emoji、组合字符与断流恢复测试                       |
| S4   | iOS EngineParity | `apps/studio-ios/engine/golden/cases.ts` 保留旧 fixture，并补齐规范修订、上下文与提案审阅的跨引擎 golden                          |
| S5   | 上下文与限额解耦 | 解除 `parseCreativeProject()` 48 KiB 整项目限制与本地验证逻辑之间的绑定，模型请求单独限额                                         |
| S6   | 联合权限校验     | 权限判定从角色名映射升级为 capability、工具、路径、产物类型与宿主能力的联合校验                                                   |
| S7   | 评测指标保留     | 保留冻结任务、固定结局、缺陷召回、误报、费用与作者修改量等离线指标，避免只看模型生成成功率                                        |

## 既有规格承接与归档映射

### 保留并承接的 5 份领域规格

- [候选采用与恢复协议](./2026-10-27-studio-creative-adoption)：不可变候选修订、显式合并、事务写入、恢复与条件撤销。
- [本机图片回流](./2026-10-27-studio-creative-art-import)：图片解码核验、Catalog、稳定 `assetId` 与试玩显示。
- [真实对白回流](./2026-10-27-studio-creative-voice-import)：稳定台词 ID、`VoiceTake` 试听选用、Flow 回流与改字过期。
- [本机中断恢复](./2026-10-27-studio-creative-media-recovery)：Web IndexedDB 暂存恢复与统一回执语义。
- [指定核心路径执行与报告](./2026-10-27-studio-creative-playtest)：隔离候选执行、指定结局、源引文核对与复测报告。

### 已归档的 5 份旧记录

均已迁至 `docs/archive/2026-10-studio-creative-team/` 并保留历史状态与费用证据：

- [六角色创作伙伴实施计划（旧）](/archive/2026-10-studio-creative-team/2026-10-27-studio-creative-team)
- [云乐坊真实 AI 积分试跑（旧）](/archive/2026-10-studio-creative-team/2026-10-28-studio-creative-pilot)
- [导演交付建议（旧）](/archive/2026-10-studio-creative-team/2026-10-28-studio-creative-director-summary)
- [创作能力模型执行契约与试跑记录（旧）](/archive/2026-10-studio-creative-team/2026-10-28-studio-creative-execution)
- [旧版创作伙伴原生 iOS 接入清单](/archive/2026-10-studio-creative-team/2026-10-29-studio-creative-native-integration)
