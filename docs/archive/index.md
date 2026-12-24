---
search: false
---

# 历史资料

这里保留已被取代的方案和阶段快照，供追溯决策与验收证据。正文中的版本、测试数量、完成标签和部署状态属于当时记录，不代表当前功能开放或生产授权。

## Studio 阶段记录

当前方向统一见 [Studio 开发路线](/guide/studio/roadmap)。以下快照归档于 2026-10-06，保留原始阶段表和未完事项：

- [原开发路线](./studio/2026-10-06-roadmap-snapshot)：Phase、M、N 系列里程碑、延期方向和当时的实现说明。
- [移动端阶段计划](./studio/2026-10-06-phase-plan-snapshot)：逐阶段任务、文件清单与验证方法。
- [赛事 TODO](./studio/2026-10-06-todo-snapshot)：2026-05-07 的 Sprint 待办、测试快照和人工验收项。
- [2026 AI 应用大赛参赛记录](./studio/ai-contest-2026)：Source-to-Project Pipeline 赛事文档与交付清单。
- [90 秒 Demo 视频分镜脚本](./studio/demo-script)：赛事演示分镜、双语解说与 Dogfood 模板。

## 早期设计与策略记录

以下文档保留早期构想和探索过程，已被当前规范或指南取代：

- [生成策略（JSON vs Markdown）](./ai/generation-strategy)：早期关于 JSON、Markdown 与混合 Fountain 方案的讨论；当前权威结论见 [AI 优先战略](/ai/ai-first-strategy)与[创作文件格式规范](/ai/formats)。
- [节点编辑器（早期 WIP 构想）](./guide/editor-flow-wip)：早期拖拽式节点编程设想；当前说明见[叙事分支图](/guide/editor/flow)与 [AI-First Editor 与叙事地图架构规格](/specs/2026-12-23-ai-first-editor-and-story-map)。
- [早期开发待办](./dev-todo-legacy)：早期零散备忘；当前任务与验收统一见[实施计划](/plans/)。

## Studio 六角色创作伙伴（旧方案）

2026-10 的六角色固定 DAG 编排、强制多阶段审批流与 A/B/C 托管试跑方案已于 2026-12-24 归档，现行权威入口为 [Studio 创作 Agent 架构规格](/specs/2026-12-24-studio-authoring-agent) 与 [渐进迁移实施计划](/plans/2026-12-24-studio-authoring-agent-migration)（Issue [#159](https://github.com/YunYouJun/advjs/issues/159)）：

- [六角色创作伙伴实施计划（旧）](./2026-10-studio-creative-team/2026-10-27-studio-creative-team)：原 #38 主计划、任务编号与阶段进度快照。
- [云乐坊真实 AI 积分试跑（旧）](./2026-10-studio-creative-team/2026-10-28-studio-creative-pilot)：小样本成本核验与实际费用审计记录。
- [导演交付建议（旧）](./2026-10-studio-creative-team/2026-10-28-studio-creative-director-summary)：`director/summarize-production` 只读交付建议设计。
- [创作能力模型执行契约与试跑记录（旧）](./2026-10-studio-creative-team/2026-10-28-studio-creative-execution)：模型执行配置、事务故障与跨日恢复历史记录。
- [旧版创作伙伴原生 iOS 接入清单](./2026-10-studio-creative-team/2026-10-29-studio-creative-native-integration)：旧版跨端交接边界（其中「无完整原生 App」描述已过时）。

## Studio 托管 AI

2026-08-14 的独立 Runtime 方案已被后续共享 Runtime 收敛方案取代。当前产品边界以 [AI 服务说明](/guide/studio/ai-service)为准，客户端实现职责见 [Studio 架构](/guide/studio/architecture)；原文中的跨仓库权威链接继续保留。

| 资料用途   | 原始记录                                                                                                                                                                                                                                  |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 需求与设计 | [需求](./2026-08-14-studio-managed-ai/requirements)、[设计](./2026-08-14-studio-managed-ai/design)                                                                                                                                        |
| 执行与验收 | [任务](./2026-08-14-studio-managed-ai/tasks)、[实施日志](./2026-08-14-studio-managed-ai/implementation-log)、[验收矩阵](./2026-08-14-studio-managed-ai/acceptance-matrix)、[能力盘点](./2026-08-14-studio-managed-ai/studio-ai-inventory) |
| 发布与预检 | [生产门禁](./2026-08-14-studio-managed-ai/production-gates)、[T19 预检](./2026-08-14-studio-managed-ai/t19-preflight)、[Staging](./2026-08-14-studio-managed-ai/staging-runbook)                                                          |
| 历史运维   | [回滚](./2026-08-14-studio-managed-ai/rollback-runbook)、[对账](./2026-08-14-studio-managed-ai/reconciliation-runbook)、[告警](./2026-08-14-studio-managed-ai/alerts)                                                                     |

新的任务与设计分别进入[实施计划](/plans/)和[技术规格](/specs/)，不在历史材料里继续追加现行规则。
