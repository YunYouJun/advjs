# NVL 模式与长文本阅读表现层实施计划

2027-01-02 · 已完成（本地验证，待真机与截图复核） · 对应权威规格：[NVL 模式与长文本阅读表现层技术规格](/specs/2027-01-02-nvl-and-long-text-presentation) · 验证报告：[验收报告](/reports/2027-01-02-nvl-and-long-text-presentation)。

本计划仅定义执行顺序、文件范围、前置门禁与验收命令；类型、语义边界、诊断码与跨宿主契约统一以规格为准，不再重复抄写。

## 前置门禁

启动阶段 1 前，先冻结既有语料（`demo/starter`、`demo/hamster`、`demo/shared-stories`、`examples/ai-contest`）在 `syntax: 1` 下的 `program`、`hash`、`snapshot` 与 `readLog` 基线回归夹具，确保默认模式零字节变化。

## 阶段总览

| 阶段 | 核心交付                                                    | 依赖     |
| ---- | ----------------------------------------------------------- | -------- |
| 1    | 可逆行内 AST、规范纯文本、`stringifyDialogue`、节点级调度器 | 前置门禁 |
| 2    | `stage.reading` 状态机、章节元数据、版本门禁、快照与预览    | 阶段 1   |
| 3    | `AdvNvlBox`、文内选项、主题契约、独立 E2E 夹具与跨端播放器  | 阶段 2   |
| 4    | Starter 示范路线、Editor 模板、`adv play`、截图与文档闭环   | 阶段 3   |

## 阶段 1：可逆行内 AST、规范文本与节点级调度器

**目标**：实现规格[第 3 节](/specs/2027-01-02-nvl-and-long-text-presentation#_3-advscript-语法、可逆-ast-与迁移契约)与[第 4 节](/specs/2027-01-02-nvl-and-long-text-presentation#_4-行内富文本渲染与节点级调度契约)的行内链路，默认 `syntax: 1` 行为不变。

**修改范围**

- `packages/types/src/ast/index.ts`、`packages/types/src/config/theme.ts`、`packages/types/src/config/theme-contract.ts`（先落地 3 个 `--adv-text-*` 默认值）
- `packages/parser/src/inline.ts`、`packages/parser/src/Serialize.ts`、`packages/parser/src/line-id.ts`（`stringifyDialogue()`）
- `packages/core/src/compiler/markdown.ts`、`markdown-edit.ts`、`markdown-snapshot.ts`
- `packages/client/utils/rich-text.ts`（新建）、`packages/client/components/animation/PrintWords.vue`、`packages/client/components/adv/AdvBlack.vue`、`packages/client/components/internals/dialog/AdvDialogBox.vue`

**验收标准**

- `syntax: 1` 基线夹具哈希与快照完全一致；`syntax: 2` 覆盖格式、注音、5 种语气、节奏指令、`\{` 转义、非指令上下文屏蔽与未知花括号透传。
- 全量／增量编译一致，含格式／词条／行 ID 的回写用例（`markdown-inline.test.ts`）与 `migrateStoryText()` 回归通过。
- 稳定 `<ruby>`／词条容器不被切片拆分，组件卸载／节点替换触发 0 次 `end`，`AdvBlack` 多行节奏不再被后续行抢跑。

```bash
pnpm build:advjs
pnpm vitest run packages/parser/test packages/core/test/runtime tests/unit/parser tests/unit/core tests/unit/client tests/unit/production/migration.test.ts
pnpm -C apps/studio test:unit --run
pnpm -C apps/studio-ios build:engine && pnpm -C apps/studio-ios test:engine
pnpm typecheck
```

## 阶段 2：Runtime 阅读状态机、章节元数据、快照与静态预览

**目标**：实现规格[第 1 节](/specs/2027-01-02-nvl-and-long-text-presentation#_1-范围、非目标与兼容性矩阵)与[第 2 节](/specs/2027-01-02-nvl-and-long-text-presentation#_2-runtime-阅读状态、章节元数据与持久化契约)的 `v3` 门禁、`stage.reading` 状态机、快照校验、静态预览诊断与客户端过渡消费链。

**硬性门禁**：在阶段 3 完成 `AdvNvlBox.vue` 前，禁止把任何默认模板或现有示例切换为 `schemaVersion: 3`。

**修改范围**

- `packages/runtime/src/types/stage-types.ts`、`state.ts`、`program.ts`（`RuntimeChapter.reading`、`schemaVersion: 2 | 3`）
- `packages/runtime/src/create.ts`、`stage-validation.ts`、`presentation.ts`、`transition.ts`、`snapshot.ts`
- `packages/types/src/runtime/index.ts`、`packages/types/src/ast/index.ts`
- `packages/parser/src/Serialize.ts`、`packages/core/src/compiler/types.ts`、`markdown.ts`、`link.ts`
- `packages/client/runtime/effects.ts`（新增 `readingCueRef` 消费一次性过渡与回退 `cut`）

**验收标准**

- 兼容矩阵通过：旧版 `v2` Runtime 拒载 `v3` 程序，新版 Runtime 兼容 `v2` 程序与既有 `v2/v3/v4` 快照；多源文件章节冲突与缓存命中保留元数据有单测覆盖。
- 覆盖全部 `action`、64 条 FIFO 淘汰与页首孤立 `divider` 清理、32 条静态预警、跨章直跳中间锚点、回退恢复、原型键与悬空地址拒绝、`v4` 继承检查点校验及分支／循环静态预览降级诊断。
- 实测 1,000 检查点 NVL 场景的压缩后体积、序列化与恢复耗时（对比 `bench:story`），确认是否需要后续增量编码。

```bash
pnpm runtime:build && pnpm types:build && pnpm parser:build && pnpm core:build
pnpm vitest run packages/core/test/runtime tests/unit/runtime tests/unit/production
pnpm -C apps/studio-ios build:engine && pnpm -C apps/studio-ios test:engine && pnpm -C apps/studio-ios golden
pnpm typecheck
```

## 阶段 3：NVL 阅读组件、文内选项、主题契约与跨端播放器

**目标**：实现规格[第 5 节](/specs/2027-01-02-nvl-and-long-text-presentation#_5-nvl-阅读容器、文内选项与主题-token)与[第 6 节](/specs/2027-01-02-nvl-and-long-text-presentation#_6-跨宿主契约)的播放器界面、主题校验与独立 E2E 夹具（不依赖阶段 4 的示范内容）。

**修改范围**

- `packages/types/src/config/theme.ts`、`theme-contract.ts`（补齐 10 个 `--adv-nvl-*` 及对比度配对表）
- `packages/advjs/node/game-ui/check.ts`
- `packages/client/utils/nvl-scroll.ts`（新建）、`packages/client/components/adv/AdvNvlBox.vue`（新建）
- `packages/client/components/adv/AdvChoice.vue`、`packages/client/components/game/AdvGame.vue`、`packages/client/components/adv/AdvHistory.vue`、`packages/client/composables/useAdvAuto.ts`
- `packages/client/styles/dialog-reading.scss`、`packages/client/styles/game-ui.scss`
- `apps/studio-ios/player/src/NativePlayer.vue`、`apps/studio/src/components/ChapterReader.vue`（兼容性核验）
- `docs/about/design/game-ui.md` 与独立 NVL E2E 剧本夹具（`tests/fixtures/`）

**验收标准**

- `overlay`、`paper`、`letter` 主预设与 `journal`、`terminal` 纯 CSS 预设在 `1280×720`、`844×390`、`390×844`、`320px` 视口及局部亮／暗模式下无溢出、对比度满足 WCAG 2.2 AA、双游戏实例与 AGUI 隔离。
- 验证活跃段严格判定（重复地址、`waiting-choice`／`waiting-activity`／`ended` 不误播不误推）、点击冒泡阻止、手动回看暂停 Auto、块级滚动与键盘／触控最小高度（竖屏 `>= 48px`，其余 `>= 44px`）。
- 续读 E2E 验证既有显式读档恢复流程，不扩大 `packages/client/pages/game.vue` 的自动持久化范围；附改版前后与多视口截图附件（不提交截图入库）。

```bash
pnpm prepare:workspace unit
pnpm exec tsc -p tests/tsconfig.game-theme.json --noEmit
pnpm vitest run tests/unit/client/game-ui-theme.test.ts tests/unit/client/game-ui-interactions.test.ts tests/unit/gui/agui-controls.test.ts
pnpm e2e tests/e2e/game-ui.spec.ts --project=chromium
pnpm -C apps/studio test:unit --run
pnpm -C apps/studio-ios build:player && swift test --package-path apps/studio-ios/Packages/StudioKit
```

## 阶段 4：Starter 示范路线、Editor 模板、CLI、截图与文档闭环

**目标**：在不破坏现有三章约束的前提下接入示范路线，补齐作者工具与验证报告，最后更新公开文档。

**修改范围**

- `demo/starter/public/md/chapters/letter.adv.md`：新增独立可达的 NVL／书信示例路线，保留原 ADV 基线（不新增第四章、不改 `demo/star-letter`）。
- `editor/core/app/extensions/builtin/story.ts`、`editor/core/app/utils/story-templates.ts`、`editor/core/app/composables/editor/useEditorMenubar.ts`（模板注册与插入），并核验 `editor/core/app/utils/project-flow.ts` AST 节点 ID 定位一致性。
- `packages/advjs/node/cli/play.ts`、`packages/advjs/node/runtime/player.ts`（`adv play` 契约测试）。
- `packages/advjs/node/game-ui/screenshot.ts`（新增可达 `nvl`、`letter` 场景，显式断言 `shots` 完整、`missing` 与 `consoleErrors` 为空）。
- `docs/guide/advscript/syntax.md`、`docs/guide/runtime/presentation.md`（仅在阶段 1–3 通过后更新）及 `docs/reports/` 验收报告。

**验收标准**

- `demo-project-layout.test.ts` 与 Starter 原有／新增路线 E2E 全通过；`adv check` 零错误；`adv theme screenshot` 产出完整 `nvl` 与 `letter` 附件。
- 全量测试、类型、Lint 与文档构建全部通过：

```bash
pnpm vitest run --project advjs
pnpm -C apps/studio test:unit --run
pnpm -C apps/studio-ios build:engine && pnpm -C apps/studio-ios test:engine && pnpm -C apps/studio-ios golden && pnpm -C apps/studio-ios build:player && swift test --package-path apps/studio-ios/Packages/StudioKit
pnpm e2e tests/e2e/starter.spec.ts tests/e2e/game-ui.spec.ts --project=chromium
pnpm typecheck
pnpm lint
pnpm docs:check
pnpm docs:build
```
