# Editor Flow 层收敛与瘦身实施计划

- 日期：2026-12-23
- 状态：已完成并验证（2026-12-23）
- 上游规格：[AI-First Editor 与叙事地图架构规格](/specs/2026-12-23-ai-first-editor-and-story-map)
- 适用范围：`editor/core` 的 Flow、StoryLine、相关 composables／utils／stores 与对应测试

## 1. 代码现状逐文件盘点（27 个文件，5,049 行）

经代码检索与行数统计，当前 Editor 中与 Flow 和故事线相关的源码可分为 5 类：

### A. 主干：只读叙事分支图（10 个文件，2,212 行）— 保留并强化为主干

| 文件                                                                | 行数 | 当前职责                                                                |
| ------------------------------------------------------------------- | ---: | ----------------------------------------------------------------------- |
| `editor/core/app/components/system/flow/AdvFlowEditor.vue`          |  339 | 流程图总入口；当前按项目格式分支渲染只读图或静态导入 `NativeFlowEditor` |
| `editor/core/app/stores/flow.ts`                                    |  283 | `useFlowStore`，管理 `ProjectFlowGraph`、分层视图缓存、方向与视口记忆   |
| `editor/core/app/utils/project-flow.ts`                             |  571 | 从 `RuntimeProgram` 与章节源码构建只读图模型及静态可达性分析            |
| `editor/core/app/utils/project-flow-view.ts`                        |  440 | 章节概览 → 段落 → 详情分层投影、分页与密集连接汇总                      |
| `editor/core/app/composables/flow/useFlowLayout.ts`                 |  147 | 自动排版引擎与布局缓存                                                  |
| `editor/core/app/composables/flow/index.ts`                         |    1 | 导出出口                                                                |
| `editor/core/app/components/system/flow/ProjectFlowNode.vue`        |  152 | 只读节点卡片（类型图标、可达性状态、定位源码、展开、音频入口）          |
| `editor/core/app/components/system/flow/ProjectFlowToolbar.vue`     |   99 | 章节筛选、方向切换、自动排版、分页与刷新工具栏                          |
| `editor/core/app/components/system/flow/ProjectFlowRoutes.vue`      |   88 | 节点／汇聚边跳转明细抽屉                                                |
| `editor/core/app/components/system/flow/ProjectFlowDiagnostics.vue` |   92 | 编译诊断与源码定位列表                                                  |

### B. 极薄属性直改范式（1 个文件，156 行）— 保留并作为后续薄直改模板

| 文件                                                                   | 行数 | 当前职责                                                                                                             |
| ---------------------------------------------------------------------- | ---: | -------------------------------------------------------------------------------------------------------------------- |
| `editor/core/app/components/system/flow/ProjectFlowAudioInspector.vue` |  156 | 直接读取 `.adv.md` 目标行 → 表单微调 → `patchMarkdownAudioOperations` 带 `expected` 防并发覆盖写回，无第二套草稿格式 |

### C. `.chapter.json` 重型编辑器兼容层（12 个文件，2,441 行）— 抽离通用原语后冻结并异步隔离

| 文件                                                                 | 行数 | 当前职责                                              |
| -------------------------------------------------------------------- | ---: | ----------------------------------------------------- |
| `editor/core/app/components/system/flow/NativeFlowEditor.vue`        |  219 | `.chapter.json` 可视化编辑主容器                      |
| `editor/core/app/components/system/flow/NativeFlowCanvas.vue`        |  271 | 拖拽、连线与避障布线画布                              |
| `editor/core/app/components/system/flow/NativeFlowNode.vue`          |  172 | 可编辑 Flow 节点                                      |
| `editor/core/app/components/system/flow/NativeFlowEdge.vue`          |   38 | 自定义连线渲染                                        |
| `editor/core/app/components/system/flow/NativeFlowInspector.vue`     |  287 | 节点内重属性表单                                      |
| `editor/core/app/components/system/flow/NativeFlowJsonPreview.vue`   |  147 | 提案前后 JSON 预览                                    |
| `editor/core/app/components/system/flow/NativeFlowProposalPanel.vue` |  174 | 单章节提案 JSON 比较与载入草稿面板                    |
| `editor/core/app/composables/useNativeFlowAuthoring.ts`              |  362 | 独立草稿、撤销／重做栈、冲突校验与保存状态机          |
| `editor/core/app/composables/useNativeFlowPreview.ts`                |  111 | 草稿内存编译与选中节点试玩状态                        |
| `editor/core/app/utils/native-flow-layout.ts`                        |  184 | 原生 Flow 自动布局                                    |
| `editor/core/app/utils/native-flow-routing.ts`                       |  379 | 正交避障连线路由                                      |
| `editor/core/app/utils/native-flow-preview.ts`                       |   97 | 节点／`lineId` 到 `RuntimeAddress` 解析与试玩快照构造 |

**关键问题**：`AdvFlowEditor.vue:13` 当前使用静态 `import NativeFlowEditor from './NativeFlowEditor.vue'`，导致打开标准 Markdown 项目也会把这 2,441 行重编辑器打包进同一加载块。

**必抽离的 2 项高价值资产**（供 Phase 3 复用）：

1. `native-flow-preview.ts` 中的 `nativeFlowPreviewCursor` + `derivePresentationState` 跳转试玩快照原语——本身与 `.chapter.json` 无关，抽离后可直接赋能 Phase 3 `.adv.md` 试玩雷达；
2. `NativeFlowProposalPanel.vue` 中的「基线版本冲突校验 + 节点／行级 Diff 定位」契约——作为 Phase 3 Markdown 提案审阅的 UI 与协议蓝本。

### D. 左侧「故事线」树面板（2 个文件，189 行）— 修复并收薄，联动主干叙事地图

| 文件                                                        | 行数 | 当前职责         |
| ----------------------------------------------------------- | ---: | ---------------- |
| `editor/core/app/components/panel/view/AEViewStoryLine.vue` |  184 | 左侧树形大纲视图 |
| `editor/core/app/components/panel/view/StoryLineView.vue`   |    5 | 视图容器包装     |

**关键缺陷**：`AEViewStoryLine.vue:22` 写死了 `$adv.gameConfig.value.chapters?.[0]`，多章项目只能看到第一章；且点击树项没有源码定位或联动分支图的动作。

### E. 确认无引用的历史死代码（2 个文件，51 行）— 直接清理

| 文件                                        | 行数 | 当前职责                                                                              |
| ------------------------------------------- | ---: | ------------------------------------------------------------------------------------- |
| `editor/core/app/constants/data/default.ts` |   36 | `defaultElements`（遗留 `fs/select_file`、`image/sharp`、`fs/copy` 样例，全仓无引用） |
| `editor/core/app/types/flow/index.ts`       |   15 | `AdvFlowItem`（全仓无引用）                                                           |

> 说明：`editor/core/app/templates/flow/` 仍被 `tests/unit/desktop/desktop-project-creation.test.ts` 引用，本阶段不动，后续单独评估是否退役新建 Flow 项目模板。

## 2. 分里程碑实施方案

### M2.1 首屏减负、兼容隔离与死代码清理

1. 删除 `editor/core/app/constants/data/default.ts` 与 `editor/core/app/types/flow/index.ts`。
2. 将 `AdvFlowEditor.vue:13` 的静态导入改为 `defineAsyncComponent(() => import('./NativeFlowEditor.vue'))`，验证 `editor/core` 构建产物中 `NativeFlowEditor` 独立分包，标准 Markdown 项目打开流程图不加载重编辑代码。
3. 在 `NativeFlowEditor.vue` 顶部增加轻量提示条（遵循 [AGUI 设计规范](/agui/design)，兼容 320px 窄面板），标明当前为 `.chapter.json` 兼容编辑视图，常规项目推荐使用 Markdown 叙事分支图。
4. **向后兼容护栏**：
   - 保留视图 ID `advjs.core/flow-editor`（`layout-state.ts` 持久化及多处单测依赖）；
   - 保留中文标签「流程图」（现有 7 个 Playwright E2E 用例按 `getByRole('tab', { name: '流程图', exact: true })` 定位）；
   - 仅将 `editor/core/app/extensions/builtin/core.ts` 中英文标签从 `Flow Editor` 调整为 `Story Map`，与 `ProjectFlowToolbar.vue` 的 `Story graph` 语义对齐。

### M2.2 抽离跨格式试玩快照原语与统一 `AEViewStoryLine` 联动

1. 从 `editor/core/app/utils/native-flow-preview.ts` 抽离格式无关的 `resolvePlayableCursor` 与 `createPreviewSnapshotAtAddress` 至 `editor/core/app/utils/story-preview-address.ts`；`native-flow-preview.ts` 改为薄包装调用，确保既有 `tests/unit/editor/editor-native-flow-preview.test.ts` 零修改通过。
2. 重构 `AEViewStoryLine.vue`：移除写死 `chapters?.[0]` 的逻辑，改为优先消费 `useFlowStore().graph`（多章节 + 剧情节点 + 选项，跟随 `$adv.store.state.cursor` 高亮当前运行章节与节点）；点击节点触发 `useProjectSourceNavigation` 定位源码或联动 `flowStore` 聚焦对应章节，空项目与未编译项目优雅降级。
3. 固化 `ProjectFlowAudioInspector.vue` 的「只读图节点 → 局部无损 patch 抽屉」约定（未保存草稿阻止 + `expected` 文本防并发覆盖 + 写回后触发重投影），作为后续薄属性微调的统一扩展范式。

### M2.3 冻结守卫与验收清单

- **冻结规则**：`NativeFlow*` 系列文件此后仅修复安全或构建阻断级回归，不再新增节点类型、拖拽连线特性或节点内重表单。
- **验收命令**：

```bash
# 1. 定向单测回归（含新增 story-preview-address 与 editor-story-line）
pnpm vitest run tests/unit/editor/story-preview-address.test.ts tests/unit/editor/editor-story-line.test.ts tests/unit/editor/editor-project-flow*.test.ts tests/unit/editor/editor-flow-*.test.ts tests/unit/editor/editor-native-flow*.test.ts tests/unit/editor/editor-source-navigation.test.ts tests/unit/editor/editor-ui-plugins.test.ts

# 2. 类型检查与 Editor 构建（核对 NativeFlowEditor 已拆为独立异步 chunk）
pnpm typecheck && pnpm -C editor/core build

# 3. 相关 Playwright E2E 回归
pnpm e2e -- tests/e2e/editor-project-flow.spec.ts tests/e2e/editor-flow-hierarchy.spec.ts tests/e2e/editor-starter-flow.spec.ts tests/e2e/editor-retained-views.spec.ts tests/e2e/editor-native-flow.spec.ts
```

- **新增单测**：
  - `tests/unit/editor/story-preview-address.test.ts`：覆盖多章 Markdown `RuntimeProgram` 任意地址跳测快照与静默节点跳过；
  - `AEViewStoryLine` 多章渲染、运行光标高亮与点击定位测试。
- **视觉验收**：在正常桌面宽度与 320px 窄面板、亮暗主题下检查 `NativeFlowEditor` 兼容提示条与重构后的 `AEViewStoryLine`（遵循 [AGUI 设计规范](/agui/design)）。

## 3. 非目标（Non-Goals）

- 本阶段不删除仍被 `.chapter.json` 兼容测试覆盖的 `NativeFlow*` 文件；
- 本阶段不实现 Phase 3 的 AI 提案 Markdown Diff 渲染、Click-to-Prompt 与图上点击跳测交互（仅在 M2.2 预先抽好底层 `story-preview-address.ts` 原语）。

## 4. 验证记录（2026-12-23）

| 检查项         | 命令／位置                                                                                                                | 结果                                                                                                                                                     |
| -------------- | ------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 死代码清理     | 移除 `editor/core/app/constants/data/default.ts`、`editor/core/app/types/flow/index.ts` 及对应 barrel 导出                | 已完成                                                                                                                                                   |
| 异步分包隔离   | `editor/core/dist/_nuxt/`                                                                                                 | `AdvFlowEditor`（`CTzKj2JU.js`，84.6 KB）不含原生编辑器；`NativeFlowEditor` 独立拆出（`DhUn_Vrl.js`，57.9 KB + `NativeFlowEditor.BlNOblS0.css`，9.4 KB） |
| 定向单测       | `pnpm vitest run ...`（15 个测试文件）                                                                                    | 15/15 文件、167/167 用例通过（含新增 `story-preview-address.test.ts` 与 `editor-story-line.test.ts`）                                                    |
| 类型检查与构建 | `pnpm typecheck && pnpm -C editor/core build`                                                                             | 退出码 0，通过                                                                                                                                           |
| ESLint         | 修改与新增的 9 个 TS/Vue 文件                                                                                             | 0 errors、0 warnings                                                                                                                                     |
| Playwright E2E | `pnpm exec playwright test tests/e2e/editor-project-flow.spec.ts tests/e2e/editor-native-flow.spec.ts --project=chromium` | 12/12 通过（17.6s），覆盖 320px 窄面板亮暗主题、跨章定位、草稿冲突与提案审阅                                                                             |

> 说明：`editor-flow-hierarchy.spec.ts`、`editor-starter-flow.spec.ts`、`editor-retained-views.spec.ts` 未在本次定向回归中重复运行；`AEViewStoryLine` 重构暂未单独截取浏览器视觉截图，可在合并前全量视觉回归时补充。

## 5. Codex 审阅修复记录（2026-12-23）

经 Codex（`gpt-6.3-astra`，只读 `xhigh`）交叉审阅后，已完成以下 Phase 2 修复与回归测试：

1. 修复 `AEViewStoryLine.vue` 播放高亮不唯一问题：排除共享父地址的 `choice` 节点，优先精确匹配 `story`/`dialogue` 节点。
2. 修复 `AEViewStoryLine.vue` 刷新期间仍可定位旧行号问题：加载中及导航忙时阻止跳转并标记 `aria-busy`。
3. 修复 `AEViewStoryLine.vue` 空项目／编译失败时残留旧项目 `$adv.gameConfig` 章节问题：仅在无工作区独立预览时回退。
4. 修复 `story-preview-address.ts` 直接对 Vue 响应式代理调用 `structuredClone` 触发 `DataCloneError` 的问题：入口统一转为普通 `{ chapterId, nodeId }` 对象。
5. `AdvFlowEditor.vue` 改为调用幂等 `ensureProjectLoaded`，避免与故事线同时挂载时重复构图。
6. 抽离共享节点图标映射 `editor/core/app/utils/story-node-icons.ts`，供 `AEViewStoryLine.vue` 与 `ProjectFlowNode.vue` 共用。
7. `NativeFlowEditor.vue` 兼容提示条补齐中英文，措辞调整为「兼容维护模式」。
