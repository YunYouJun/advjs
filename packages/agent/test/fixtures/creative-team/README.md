# 创作 Agent 与历史制作组评测固定输入

当前基线为 `v2/`（「雨夜车站」）。该 fixture 继续作为[创作 Agent 渐进迁移实施计划](../../../../../docs/plans/2026-12-24-studio-authoring-agent-migration.md)（特别是 P2 离线架构验证）与历史回归的冻结 golden fixture。

`v1/` 保留冻结字节与哈希：免费编译审计发现默认入口为 `leave#ending-leave`，因此在任何模型评测前由 `v2/` 固定 `station#arrival` 入口。两版均未产生收费调用或创作品质结果；旧六角色主计划已归档至 `docs/archive/2026-10-studio-creative-team/`。
