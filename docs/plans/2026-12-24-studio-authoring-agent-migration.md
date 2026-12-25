# Studio 创作 Agent 渐进迁移实施计划

- 日期：2026-12-24
- 状态：已完成并收口（2026-12-24；M1–M6、P0–P6、双仓旧 creative-team 清理 `8a382de9`／`YunLeFun/api@245b413` 与 `ai-runtime` 生产部署均已验证完成，Issue #159 已关闭）
- 权威规格：[Studio 创作 Agent 架构规格](/specs/2026-12-24-studio-authoring-agent)
- 跟踪 Issue：[#159 feat(studio): 重构创作 Agent 为单主创 + 独立验证 + 统一候选采用架构](https://github.com/YunYouJun/advjs/issues/159)
- 前置约束：本计划独立于 [Studio 原生 App 实施计划](./2026-10-21-studio-native-ios)的 P0–P8 阶段编号；执行前须遵守 M1–M6 红线，不得在迁移完成前删除 `packages/agent/src/creative-team/` 或破坏 `scripts/sync-creative-team-contracts.mjs`。

## 代码资产盘点（KEEP / SIMPLIFY / RETIRE）

### `packages/agent/src/creative-team/`

| 分类                 | 文件                                                                                                                                                        | 处理说明                                                                                                    |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| **KEEP / EXTRACT**   | `contracts.ts`（来源指纹与依赖部分）、`candidates.ts`、`edits.ts`、`text-edits.ts`、`merges.ts`、`milestones.ts`、`adoption.ts`、`review.ts`                | 提取不可变候选、失效传播、显式合并、条件撤销、四态恢复与宿主媒体核验不变量，逐步解除 `CreativeTeamRun` 依赖 |
| **KEEP / EXTRACT**   | `playtest.ts`、`playtest-contracts.ts`、`playtest-snapshot.ts`、`narrative-concerns.ts`、`playtest-narrative.ts`、`playtest-voice.ts`、`playtest-repair.ts` | 提取确定性双结局执行、配音覆盖检查、成对来源引文与复测引用，作为独立 Verifier 底座                          |
| **KEEP / EXTRACT**   | `media.ts`、`voice-lines.ts`、`voice-direction.ts`、`validation.ts`                                                                                         | 保留 `CreativeMediaEvidence`、稳定台词匹配、路径白名单与权限检查                                            |
| **SIMPLIFY / UNIFY** | `outputs.ts`、`delivery.ts`、`director-summary.ts`、`responses.ts`、`wire.ts`、`client.ts`、`index.ts`                                                      | 产物 schema 按类型拆分并解绑角色名；默认交付摘要改确定性清单；旧客户端隔离为兼容层；收窄 `index.ts` 导出    |
| **RETIRE / ARCHIVE** | `orchestration.ts`、`CREATIVE_PARTNER_IDS` 强制身份、`CREATIVE_PARTNER_CAPABILITIES` 唯一权限表                                                             | 冻结扩建；待历史任务、未确认意图与账务排空后退役，不再作为新功能默认执行入口                                |

### 其他模块

| 模块 / 文件                                        | 分类                   | 处理说明                                                                         |
| -------------------------------------------------- | ---------------------- | -------------------------------------------------------------------------------- |
| `packages/agent/src/managed/v2.ts`                 | **KEEP / UNIFY**       | 作为 Web 与 Studio iOS 统一 REST/SSE 执行主干                                    |
| `packages/agent/src/capabilities/catalog.ts`       | **KEEP / UNIFY**       | 第一阶段继续保留五项已登记能力作为执行入口                                       |
| `packages/agent/src/proposals/review.ts`           | **SIMPLIFY / UNIFY**   | 与 `story-proposal.ts` 及 Creative Team 采用语义收敛到统一候选外围契约           |
| `packages/agent/src/evaluation/execution.ts`       | **SIMPLIFY / EXTRACT** | 提取隔离工作区、受限编辑与编译／验证工具；注意生产执行器须重设调用上限防预算耗尽 |
| `packages/agent/src/evaluation/crew.ts` 与盲评脚本 | **RETIRE / ARCHIVE**   | 冻结为离线实验资产，保留 fixture、失败样本与评分方法，解除对产品交付的强制依赖   |

## 渐进迁移分期（P0–P6）

| 阶段   | 目标与关键改动                                                                                                                         | 对应门禁   | 验收标准                                                                                                              |
| ------ | -------------------------------------------------------------------------------------------------------------------------------------- | ---------- | --------------------------------------------------------------------------------------------------------------------- |
| **P0** | 冻结旧六角色 DAG 扩建，固定当前回归基线与 `scripts/sync-creative-team-contracts.mjs` 兼容契约                                          | —          | 旧 Web 页面、历史任务读取、恢复与 `v2` fixture 全部可用，无行为破坏                                                   |
| **P1** | 拆分 `projectRevision` / `contextFingerprint` / `candidateFingerprint` / `requestFingerprint` / 媒体 SHA-256；全链路绑定项目与账号身份 | M1、M3、S4 | Web、Node、JSC 对规范输入产出一致修订；旧请求/返工意图键不发生空集哈希碰撞；新增跨引擎 golden 通过                    |
| **P2** | **离线架构验证 PR**：以「雨夜车站」打通 Web Studio / iOS StudioKit / Editor 候选审阅、收敛 iOS 采用路径并复用四态恢复事务              | M2、M4     | 同一章节候选完成语义 Diff、零错误编译、双结局试玩、条件采用与撤销；互换结局被检出；同内容异项目被拦截；改稿冲突不覆盖 |
| **P3** | 单主创 Agent（`AuthoringMode`）接入现有 Managed v2，保留旧 Web 兼容路由并修复 iOS 持久化请求键／对账阻断与 SSE 偏移单位                | M6、S1–S3  | 五项既有能力回归通过；新模式仅按服务端登记开放；强杀恢复、对账阻断及 emoji／组合字符断流测试通过                      |
| **P4** | 提取独立 Verifier（编译诊断、指定结局执行、配音／媒体覆盖、成对来源引文），解除 48 KiB 限制对本地验证的绑定                            | S5、S7     | Web、CLI、Editor、MCP 与原生宿主可脱离 `CreativeTeamRun` 独立执行验证并输出 `unverified` 范围；离线评测指标基线保留   |
| **P5** | 解耦异步媒体 Job 与人工导入生命周期，将权限校验升级为联合校验，统一进入候选采用层                                                      | S6         | 图片与配音可独立登记、试听、选用、采用与过期；无关章节改稿后可重新审阅复用；遵守账户并发与预算准入                    |
| **P6** | 在完成 `YunLeFun/api` 契约解耦、历史任务／未确认意图／账务排空与 iOS `applicationID` 核验后，退役旧制作组编排协议                      | M5         | 兼容客户端与历史数据仍可解释；不再导出遗留 DAG 编排入口；跨仓库同步测试与构建通过                                     |

### 首个建议 PR（P2 离线架构验证）

优先以 `packages/agent/test/fixtures/creative-team/v2/`（「雨夜车站」）做一个完全离线、零模型费用、零新增服务端协议的验证 PR，串通以下五项场景：

1. 同一份章节候选在 Web Studio、iOS StudioKit 与 Editor/MCP 中的规范修订、语义 Diff 与零错误编译；
2. 互换两个选项的目标结局后，编译虽为 0 错误但独立试玩必须拦截为 `ending_mismatch`；
3. 切换到内容完全相同的另一项目 ID 时，审阅与采用入口必须拒绝串用；
4. 审阅后本地改稿产生的冲突必须拦截且不覆盖作者新稿；
5. 中断恢复覆盖 `before / after / partial / conflict` 四态语义与条件撤销。

## 必须保留的回归测试清单

迁移各阶段均须保持以下回归入口有效并按改动范围执行：

- `packages/agent/test/agentProposalReview.test.ts`
- `packages/agent/test/creativeMilestoneAdoption.test.ts`
- `packages/agent/test/creativeMilestoneMerge.test.ts`
- `packages/agent/test/creativePlaytest.test.ts`
- `apps/studio/src/__tests__/creativeTeamSingleTaskInterop.test.ts`
- `apps/studio/src/__tests__/creativeMediaRecovery.test.ts`
- `apps/studio/tests/e2e/creative-team.spec.ts`
- `tests/unit/core/story-proposal.test.ts`
- `tests/unit/mcp/mcp-story-context.test.ts`
- `apps/studio-ios/Packages/StudioKit/Tests/StudioKitTests/` 中的 `AgentContractTests`、`EngineBridgeTests`、`EngineParityTests`

涉及共享引擎模块改动时，按 `apps/studio-ios/AGENTS.md` 执行引擎构建、测试、golden 校验与 Swift 测试；破坏性引擎操作变更须同步升级引擎 API 版本。

## 验收与风险控制

- **不提前宣称上线**：架构规格确认或离线验证通过均不代表生产 AI 服务或托管媒体能力已开放，真实环境验证结果统一写入 `docs/reports/`。
- **不破坏外部同步**：P6 前保持 `scripts/sync-creative-team-contracts.mjs` 同步的 21 个 TS 文件与 4 个 fixture 路径稳定。
- **保留历史审计证据**：不删除或篡改 `docs/archive/2026-10-studio-creative-team/` 中的失败样本与实际费用记录。
