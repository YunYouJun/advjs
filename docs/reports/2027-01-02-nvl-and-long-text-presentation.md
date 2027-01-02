# NVL 模式与长文本阅读表现层验收报告

2027-01-02 · 本地验证 · 对应[技术规格](/specs/2027-01-02-nvl-and-long-text-presentation)与[实施计划](/plans/2027-01-02-nvl-and-long-text-presentation)。

## 环境与范围

- 环境：macOS（arm64）、Node.js（LTS）、pnpm 12、Playwright Chromium。
- 范围：前置基线冻结、阶段 1（可逆行内 AST 与节点级调度器）、阶段 2（`stage.reading` 状态机与 `schemaVersion: 3` 门禁）、阶段 3（`AdvNvlBox`、`nvl-scroll`、10 个 `--adv-nvl-*` token 与对比度校验）、阶段 4（Starter `letter.adv.md` 书信路线、Editor 模板、`adv play` 测试、主题截图状态与公开文档），以及提交前 2 轮 Codex 代码审查与修复。
- 未发布 npm 包，未部署线上站点。

## 关键实测数据

### 1,000 检查点 NVL 快照压缩体积与耗时

| 场景                           | 未压缩 JSON | gzip 压缩后 | 快照生成 + 序列化 | 完整校验 + 恢复 |
| ------------------------------ | ----------: | ----------: | ----------------: | --------------: |
| 1,000 步 NVL 滚动（64 条上限） | 2,801,514 B |    35,831 B |           61.4 ms |         56.2 ms |

结论：经现有存档 gzip 压缩后约 35 KB，恢复校验 56.2 ms，无需改动 Snapshot Schema 或新增 `stage.reading` 增量编码。

## 验证命令与结果

| 命令 / 套件                                                                                                                                                    | 结果                                                                                               |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `pnpm build:advjs`                                                                                                                                             | 通过                                                                                               |
| `pnpm exec tsc -p tests/tsconfig.game-theme.json --noEmit`                                                                                                     | 通过                                                                                               |
| `pnpm -C apps/studio exec vue-tsc --noEmit`                                                                                                                    | 通过（修复 `AdvPreviewPanel.vue` 递归读取 `PhrasingContent` 后零错误）                             |
| `pnpm typecheck`                                                                                                                                               | 通过（零错误）                                                                                     |
| `pnpm vitest run packages/parser/test packages/core/test/runtime tests/unit/runtime tests/unit/production tests/unit/client tests/unit/demo tests/unit/editor` | 通过（209 文件 / 1,365 项用例，含新增 `editor-story-templates` 5 项及 Codex 审查回归用例）         |
| `pnpm -C apps/studio test:unit --run`                                                                                                                          | 通过（96 文件）                                                                                    |
| `pnpm -C apps/studio-ios build:engine && pnpm -C apps/studio-ios test:engine && pnpm -C apps/studio-ios golden && pnpm -C apps/studio-ios build:player`        | 通过（`engine.js` < 768 KiB 预算，35/35 引擎测试，396 个 golden cases 零不匹配，播放器构建成功）   |
| `swift test --package-path apps/studio-ios/Packages/StudioKit`                                                                                                 | 通过（80 项测试 / 16 个套件）                                                                      |
| `cd demo/starter && adv check`                                                                                                                                 | 通过（3 个脚本文件、运行时编译与引用全部 0 错误）                                                  |
| `pnpm e2e tests/e2e/nvl-reading.spec.ts tests/e2e/starter.spec.ts --project=chromium --workers=1`                                                              | 通过（`nvl-reading` 桌面 1280×720 与窄屏 390×844 均完整走通 `#letter-nvl` 零报错；`starter` 全绿） |
| `pnpm e2e tests/e2e/game-ui.spec.ts --project=chromium --workers=2`                                                                                            | 通过（12/12）                                                                                      |
| `pnpm build:demo && pnpm editor:build`                                                                                                                         | 通过                                                                                               |
| `cd demo/starter && adv theme screenshot --out <tmp>`                                                                                                          | 通过（双视口 18/18 张截图含 `nvl` 与 `letter`，`missing: []`、`consoleErrors: []`；未提交截图）    |
| `eslint`（本次全部改动文件）                                                                                                                                   | 通过                                                                                               |
| `pnpm docs:check && pnpm docs:build && git diff --check`                                                                                                       | 通过                                                                                               |

## Codex 代码审查（`gpt-6.3-astra` · `xhigh` · 2 轮）

- **第 1 轮（24 项：5 P1 / 18 P2 / 1 P3）**：全部修复。重点包括：`apps/studio/src/components/AdvPreviewPanel.vue` 类型与预览修复、`packages/parser/src/inline.ts` 行 ID + cue 无限递归防护、`AdvGame.vue` overlay 选项 `z-10` 高于 NVL `z-4`、`AdvNvlBox.vue` 人工回看暂停 Auto / 发生次序重置 / 挂载与缩放重定位 / 主题 token 继承 / 淡入淡出过渡 / 语音合成、`nvl-scroll.ts` 布局坐标系、`PrintWords.vue` 滞后高亮不取消等待、`AdvBlack.vue` `@glossary` 激活、`rich-text.ts` 消除大数组展开栈溢出、`presentation.ts` 锚点缓存 `readingUncertain`、`createAdvMarkdownRuntime` / `advScript.syntax` 透传、Flow `stage` 允许 `reading`、默认章节 `page-break` 模板、异常 YAML frontmatter 诊断、CRLF 独立 `---` 识别、`cli-output.schema.json` 补齐 `nvl` / `letter` 枚举及 `screenshot.ts` 可执行浏览器解析与竞态防护。
- **第 2 轮（15 项：2 P1 / 12 P2 / 1 P3）**：修复了全部 2 项 P1 及 10 项局部 P2 / 1 项 P3：
  - `Serialize.ts` 将括号富文本旁白转换严格限制在 `syntax: 2`，保留 `syntax: 1` 括号术语段落兼容与哈希稳定性。
  - `packages/client/runtime/program.ts` 与 `setup/context.ts` 透传 `advScript.syntax` 到浏览器端编译。
  - `editor/core/app/utils/project-flow.ts` 向 `parseAst` 传入项目 `advScript.syntax` 并纳入源码缓存键。
  - `presentation.ts` 在目标节点为选项时保留前置历史，并在 `end` / 断开节点后停止累积。
  - `line-id.ts` 处理相邻 `**`/`__` 与 `*`/`_` 避免 `****` 粘连；`inline.ts` 对 `{#line_...}{wait:...}` 抛 `ADV_RUNTIME_INVALID_LINE_ID`。
  - `nvl-scroll.ts` 与 `AdvNvlBox.vue` 将 `.adv-nvl-scroll` 设为 `position: relative`、标题移入滚动区、避免停在底部留白内、Skip 启用时立即完成打印并取消等待、以及取消过期的淡入 rAF / 定时器。
  - `apps/studio/src/components/GamePlayer.vue` 将 `ADV_RUNTIME_PREVIEW_READING_INCOMPLETE` 注册到 `previewDiagnosticCodes`。
- **第 2 轮延后为后续改进（2 项非阻塞 remark 管道深改）**：
  - `prepareGlossary` 对引用块内共享术语引用的解析（影响 `> hello[^abc]` 改写回读）。
  - remark GFM 自动链接生成无源码位置文本节点时保留原始转义溯源。

## 未测范围

- 未在实体手机／iPad 真机或 Safari WebKit 下手工验证 `AdvNvlBox` 的 5 种表面预设与折叠屏排版。
- 未在仓库范围外运行全仓未改动文件的 `pnpm lint`。
- 上述 2 项第 2 轮 Codex 延后的 remark 深层改写边界未在本轮扩大范围改动。
