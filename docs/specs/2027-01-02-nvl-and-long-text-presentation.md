# NVL 模式与长文本阅读表现层技术规格

2027-01-02 · 已实现（本地验证，待真机与截图复核） · 适用于 `@advjs/parser`、`@advjs/runtime`、`@advjs/core`、`@advjs/types`、`@advjs/client`、默认主题、Editor、Studio、iOS Studio 离线播放器及 `adv` CLI。

本文为 ADV.JS 长文本阅读表现层的权威技术契约，覆盖 NVL 多段累积阅读、清屏与分隔、文内选项、行内富文本与注音（Ruby）、节奏演出原语、阅读表面预设及跨宿主边界。验证记录见[验收报告](/reports/2027-01-02-nvl-and-long-text-presentation)；既有玩家界面基线见[游戏 UI 设计规范](/about/design/game-ui)。

## 1. 范围、非目标与兼容性矩阵

### 非目标

- 不支持自定义 HTML 注入或任意内联 CSS。
- 不改动单 `RuntimeProgram` 整包脚本加载边界；分卷加载沿用[轻量运行时与 Web 游戏嵌入](/guide/runtime/embedding)。
- 不修改 Editor 的 AGUI 视觉体系；所有新增游戏样式限定在 `[data-adv-ui="game"]` 作用域内。
- 不新增独立 JSON Flow 节点类型；JSON Flow 通过既有 `stage` 节点的 `operations` 复用 `type: reading` 校验。

### 语法开关与程序版本门禁

| 维度        | 取值                    | 行为与兼容边界                                                                                                                                                                                                                                                                       |
| ----------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 语法版本    | `syntax: 1`（默认）     | 保持现有 `readInline()` 压平行为，不产出 `marks`／`cues`，忽略正文水平线 `---`；现有 `.adv.md` 语料（含 `demo/starter` 行内代码与 `examples/ai-contest/` 正文 `---`）的 `program`、`hash`、`snapshot` 与 `readLog` 逐字节不变。显式 YAML `type: reading` 块在 `syntax: 1` 下仍合法。 |
| 语法版本    | `syntax: 2`（显式启用） | 通过章节 Frontmatter `syntax: 2` 或项目配置 `advScript.syntax: 2` 启用（Frontmatter 优先）；开放行内格式、注音、语义语气、节奏指令及顶层独立 `---` 分页。                                                                                                                            |
| 程序 Schema | `schemaVersion: 2`      | 不含任何 `type: reading` 操作且不含章节 `reading` 元数据的程序维持 `v2`。仅启用 `syntax: 2` 行内 `marks`／`cues` 时仍输出 `v2`，旧宿主回退渲染规范纯文本 `node.data.text`。                                                                                                          |
| 程序 Schema | `schemaVersion: 3`      | 含任意 `type: reading` 操作或章节 `reading` 元数据时输出 `v3`。新版 Runtime 接受 `v2 \| v3` 与既有 `v2/v3/v4` 快照；旧版 `v2` Runtime 加载 `v3` 程序时抛出 `ADV_RUNTIME_UNSUPPORTED_PROGRAM`，禁止静默丢失 NVL 状态。                                                                |

### 核心不变量

1. **规范纯文本不变量**：`RuntimeNode.data.text` 始终为不含语法标记的纯文本。`marks`、`cues`、`glossary` 与 `voiceHighlight` 统一使用 `node.data.text` 的 UTF-16 code unit 偏移坐标系。
2. **地址引用式页状态**：`stage.reading.entries` 仅保存 `chapterId#nodeId` 引用、选项回显引用与分隔符，不复制正文字符串；`migrateStoryText` 修订文案后，页面渲染读取目标节点的最新文本。

## 2. Runtime 阅读状态、章节元数据与持久化契约

### 数据类型

以下类型定义于 `packages/runtime/src/types/stage-types.ts`、`state.ts`、`program.ts`，并同步重导出至 `packages/types/src/runtime/index.ts`；`CodeOperation` 同步更新 `packages/types/src/ast/index.ts`。长度与上限均按 UTF-16 code unit 计量：

```ts
export type ReadingMode = 'adv' | 'nvl'
export type ReadingSurfacePreset = 'overlay' | 'paper' | 'letter' | 'journal' | 'terminal'
export type ReadingAlign = 'left' | 'center'
export type ReadingChoiceStyle = 'inline' | 'overlay'
export type ReadingTransition = 'cut' | 'fade'

export const MAX_READING_ENTRIES = 64
export const MAX_READING_TITLE_LENGTH = 200

export type RuntimeChapterReadingConfig
  = | { mode: 'adv' }
    | {
      mode: 'nvl'
      surface?: ReadingSurfacePreset
      title?: string
      align?: ReadingAlign
      choiceStyle?: ReadingChoiceStyle
      echoChoice?: boolean
    }

export type RuntimeReadingEntry
  = | { kind: 'node', address: string }
    | { kind: 'choice', address: string, choiceId: string }
    | { kind: 'divider' }

export interface RuntimeReadingState {
  mode: 'nvl'
  surface?: ReadingSurfacePreset
  title?: string
  align?: ReadingAlign
  choiceStyle?: ReadingChoiceStyle
  echoChoice?: boolean
  entries: RuntimeReadingEntry[]
}
```

- `RuntimeStageState.reading` 为可选字段；仅 NVL 激活时存在，退出至 `adv` 时删除该字段。
- `RuntimeChapter.reading` 为可选编译期元数据，避免章首注入 `effects` 被章内锚点跳转（如 `go('letter#window')`）绕过。
- `overlay`、`paper`、`letter` 为首轮完整交互验收主预设；`journal`、`terminal` 保持纯 CSS 预设，不引入额外持久化字段。

### 声明式操作 `type: reading`

仅允许出现在独立 YAML 代码块或 Flow `stage.operations`；**禁止出现在选项附属代码块内**，且禁止同时传入冲突的 `mode` 与 `action`，违者报 `ADV_RUNTIME_INVALID_READING`。

| `action`     | 参数与简写                                                                                                 | 状态变更                                                                                                           |
| ------------ | ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `enter`      | 可选 `surface`、`title`、`align`、`choiceStyle`、`echoChoice`、`keep`、`transition`；允许 `mode: nvl` 简写 | 从 `adv` 进入时初始化 `entries: []`；已在 `nvl` 时默认清空并应用新参数，`keep: true` 保留当前 `entries` 仅更新参数 |
| `clear`      | 可选 `title`、`transition`                                                                                 | 清空 `entries`，保留 `surface`／`align`／`choiceStyle`／`echoChoice`；传 `title: ''` 清除标题。`adv` 下为空操作    |
| `page-break` | 可选 `transition`（由 `syntax: 2` 顶层 `---` 编译产生）                                                    | 在 `nvl` 下等价于 `clear`；在 `adv` 下为空操作                                                                     |
| `divider`    | 无额外必需参数                                                                                             | 追加 `{ kind: 'divider' }`；折叠连续 `divider`，空页顶部不插入孤立分隔线。`adv` 下为空操作                         |
| `exit`       | 可选 `transition`；允许 `mode: adv` 简写                                                                   | 删除 `stage.reading`，返回 `adv` 模式                                                                              |

一次性动效字段 `transition` 不写入 `stage.reading`，而是以 `RuntimeEffect`（`{ type: 'stage.reading', payload: { action, transition } }`）下发。客户端 `packages/client/runtime/effects.ts` 新增 `readingCueRef` 消费该 Effect；遇到 `runtime.back`、`runtime.forward` 或 `runtime.restore` 时取消过渡并切为 `cut`。

### 条目累积、淘汰与跨章规则

- `node`、`choice`、`divider` 所有追加路径共用同一个归一化函数计数；第 64 条正常写入，第 65 条触发 FIFO 淘汰最早一条，淘汰后移除页首孤立 `divider`。重复访问同一地址允许各自追加一条。
- `narration` 在 `nvl` 下纳入 `entries` 流式渲染，不弹出 `AdvBlack`；`adv` 下保持现有 `AdvBlack`。
- `choose(choiceId)` 在 `nvl` 且 `echoChoice: true` 时先追加 `{ kind: 'choice', address, choiceId }`，再推进目标节点。

| 触发场景                                              | `stage.reading` 处理                                                                    |
| ----------------------------------------------------- | --------------------------------------------------------------------------------------- |
| 首次启动（含直跳章内锚点、首节点被 `when` 跳过）      | 若目标章声明 `chapter.reading`，按其初始化                                              |
| 跨章（`go`、`choose`、隐式 `next`、活动完成），无声明 | 清空 `entries` 与 `title`，继承 `mode`／`surface`／`align`／`choiceStyle`／`echoChoice` |
| 跨章，目标章声明 `reading: nvl`                       | 按目标章配置初始化（空 `entries` 与新 `title`）                                         |
| 跨章，目标章声明 `reading: adv`                       | 删除 `stage.reading`                                                                    |
| 同章锚点跳转或循环                                    | 保留当前页（除非遇到显式清屏）                                                          |
| `back`、`forward`、`rewind`、`restore`                | 直接恢复检查点快照状态，不重跑章节初始化                                                |

多源文件章节仅接受首文件的 `reading`／`syntax` Frontmatter，后续文件出现冲突声明时报带源路径与行号的编译错误；编译缓存命中路径（`packages/core/src/compiler/markdown.ts`）必须保留 `chapter.reading`。

### 快照校验、时间线与性能边界

- `assertStage(stage, program, path)`（`packages/runtime/src/snapshot.ts`）校验字段白名单、枚举、`title.length <= 200`、`entries.length <= 64`，覆盖当前 `state` 与全部检查点（含 `v4` 省略 `stage` 后继承前一帧的检查点）。
- 字符串地址须先解析为 `{ chapterId, nodeId }`，在 `program.chapters` 与 `chapter.nodes` 两层均通过 `Object.hasOwn` 校验存在性（禁止原型链属性如 `constructor`），不直接将字符串传给 `getRuntimeNode(program, address)`。
- `kind: 'node'` 必须指向 `dialog | text | narration` 且 `typeof data.text === 'string'`；`kind: 'choice'` 必须指向 `choices` 节点，且原始 `data.options` 存在对应 `choiceId`（不得以动作执行后的可见选项反查）。
- 历史回退仅作用于时间线中仍保留且 `canRewind === true` 的检查点，NVL 条目地址不是检查点 ID；存在未来历史时，`next()` 沿用现有优先前进语义。
- **性能风险与门禁**：每次推进改写 `stage.reading.entries` 会使 `checkpoints.ts` 的 `stage` 引用去重失效（只读模拟 1,000 检查点未压缩 JSON 约增至 18.1 倍）。阶段 2 必须实测压缩后体积、序列化与恢复耗时，再决定是否对 `stage.reading` 引入增量编码；无实测数据前不重写 Snapshot Schema。

### 静态预览与精确预览

- `derivePresentationState()`（`packages/runtime/src/presentation.ts`）属于静态定位预览，不执行 `actions`、`choices` 或插件节点。沿 `chapter.order` 顺序推导至目标节点时，若中途经过分支、选择、循环或无法静态判定的 `when`，清空 `stage.reading.entries` 并返回 `ADV_RUNTIME_PREVIEW_READING_INCOMPLETE`，仅保证目标正文出现一次且不混入互斥路线。
- 需要精确还原分支累积页时，宿主必须提供真实执行快照或路径历史。

## 3. AdvScript 语法、可逆 AST 与迁移契约

### 模式与分页写法

````adv
---
title: 冬夜来信
syntax: 2
reading:
  mode: nvl
  surface: letter
  title: 冬夜来信
  choiceStyle: inline
  echoChoice: true
---

> 窗外的雾还没有散。

---

> 第二页从这里开始。

```yaml
type: reading
action: divider
```

> 分隔线后的内容。
````

- 顶层 `---` 仅在 `syntax: 2`、独占一行且前后空行分隔时编译为 `{ type: 'reading', action: 'page-break' }`（排除 Frontmatter、Setext 标题、`***`／`___`）；清屏本身不额外产生玩家等待。
- `---` 紧跟 `type: when` 造成条件归属歧义时，直接报 `ADV_RUNTIME_AMBIGUOUS_PAGE_BREAK`。

### 行内富文本、注音与演出指令（`syntax: 2`）

适用于 `dialog`、`text`、`narration`：

```ts
export type RuntimeInlineMark
  = | { type: 'strong' | 'em' | 'del' | 'code', start: number, end: number }
    | { type: 'ruby', start: number, end: number, annotation: string }
    | { type: 'tone', role: 'accent' | 'muted' | 'whisper' | 'shout' | 'danger', start: number, end: number }

export type RuntimeInlineCue
  = | { type: 'wait', at: number, durationMs: number }
    | { type: 'speed', at: number, rate: 'slow' | 'normal' | 'fast' | 'instant' }
```

| 语法                                             | 约束与消歧规则                                                                                               |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------ |
| `**加粗**`、`*斜体*`、`~~删除线~~`、`` `等宽` `` | 编译为对应 `marks` 区间，保留 `node.data.text` 纯文本                                                        |
| `{正文\|注音}`                                   | 正文与注音均非空，注音 `<= 64` UTF-16 code unit；禁止嵌套，不以 `{#` 开头（避让锚点与 `lineId`）             |
| `{accent:...}` 等 5 种语气                       | 关键字前缀（`accent:`、`muted:`、`whisper:`、`shout:`、`danger:`）优先匹配；区间内 `\|` 视为字面字符而非注音 |
| `{wait:400}`／`{wait:0.4s}`                      | 归一化为整数 `50`–`5000` ms；单节点 `cues` 上限 `64` 条，累计 `wait` 上限 `15000` ms                         |
| `{speed:slow\|normal\|fast\|instant}`            | 作用于当前节点后续字符，直至下一条 `speed` 指令或节点结束                                                    |
| 其他 `{...}`                                     | 按白名单原则原样保留为普通文本                                                                               |

- 禁止生成仅含 `cues` 而规范纯文本为空的节点（报 `ADV_RUNTIME_INVALID_INLINE_DIRECTIVE`）。
- 已知指令参数非法、空注音、注音超长、单节点 `cues > 64` 或累计 `wait > 15000` ms 均报 `ADV_RUNTIME_INVALID_INLINE_DIRECTIVE`。

### 源码边界、可逆 AST、增量解析与迁移

- 在保留原始源码偏移的解析阶段识别指令与 `\{` 转义，避免压平后混淆 `\{wait:400}`、`&#123;wait:400}` 与行内代码中的 `` `{wait:400}` ``。
- 禁止在行内代码、角色头 `@角色(状态)`、标题锚点、选项目标与词条定义正文中解析花括号指令。
- 保留 `Narration.children: string[]` 兼容（保护 `ChapterReader.vue` 与 `apps/studio-ios/engine/src/operations.ts`），行内结构以附加可选元数据保存；统一对白、括号旁白、引用旁白与普通段落的规范纯文本生成，保证 `glossary`／`marks`／`cues` 偏移一致。
- 同步升级 `packages/parser/src/line-id.ts` 的 `stringifyDialogue()`，保证含格式、注音、指令、词条与行 ID 的剧本回写再编译后程序等价（须持续通过 `packages/core/test/runtime/markdown-inline.test.ts`）。
- `reparseDialogue()`（`packages/core/src/compiler/markdown-edit.ts`）：仅当单段重解析能完整重定位嵌套子节点源码范围且与全量解析等价时生效，否则回退整章解析。
- `migrateStoryText()`（`packages/core/src/compiler/markdown-snapshot.ts`）：显式离线迁移接口；源与目标节点均不含 `glossary` 时，允许随 `text` 一并新增、替换或删除 `marks`／`cues`（CRLF 规范化时同步重算偏移）。`lineId`、说话人、`actions`、条件、选项目标与节点结构仍禁止迁移，保留备份与双程序哈希复验。

### 诊断码表

| 诊断码                                   | 级别      | 触发条件                                                                      |
| ---------------------------------------- | --------- | ----------------------------------------------------------------------------- |
| `ADV_RUNTIME_INVALID_READING`            | `error`   | 非法 `action`、未知字段、冲突 `mode`/`action`、非法枚举、超长标题、选项内使用 |
| `ADV_RUNTIME_AMBIGUOUS_PAGE_BREAK`       | `error`   | `syntax: 2` 下正文 `---` 紧跟 `type: when` 造成条件归属歧义                   |
| `ADV_RUNTIME_INVALID_INLINE_DIRECTIVE`   | `error`   | 已知行内指令参数非法、空注音／超长、空文本仅含 cue、超 `64` 条或超 `15000` ms |
| `ADV_RUNTIME_READING_PAGE_OVERFLOW`      | `warning` | 仅 `staticAnalysis: true` 且静态单页连续节点 `> 32`（分支／循环保守分析）     |
| `ADV_RUNTIME_PREVIEW_READING_INCOMPLETE` | `warning` | `derivePresentationState()` 遇到分支、循环或不可静态判定条件而清空累积页      |

## 4. 行内富文本渲染与节点级调度契约

### 稳定语义容器与零信任切片

在 `packages/client/utils/rich-text.ts` 实现纯函数切片与校验，拒绝越界、倒置、未知类型、切分 UTF-16 代理对、异常交叉区间、超量 `cues` 与超限累计等待：

- `<ruby>正文<rp>(</rp><rt>注音</rt><rp>)</rp></ruby>` 与词条 `<button>` 作为稳定外层语义容器渲染；不得因 `voiceHighlight` 或样式叠加将单个 `<ruby>` 或词条拆成多个 `<ruby>` 或多个 Tab 停靠点，逐字显隐与高亮作用于容器内字符节点。
- NVL 历史段采用纯静态渲染，不创建播放状态与定时器，不参与 Auto 完成通知。

### 统一节点级调度器

升级 `PrintWords.vue` 为单链 `setTimeout` 调度器，并统一 `AdvBlack.vue` 的多行旁白节奏（移除按前文长度 × `50ms` 的独立句子定时器，防止首行 `{wait:...}` 被后续行抢跑）：

| 事件或操作                         | `end` 触发次数  | 行为                                                            |
| ---------------------------------- | --------------- | --------------------------------------------------------------- |
| 正常完成、点击补全、Skip、关闭动画 | 恰好 1 次       | 取消挂起定时器并一次性显现全文，不触发后续 `wait`               |
| 组件卸载、节点替换、旧轮次失效     | 0 次            | 立即清理定时器，严守 `tests/unit/client/print-words.test.ts`    |
| `voiceHighlight` 进度超前          | 随完成触发 1 次 | 推进可见长度并跳过已经越过的 `wait`                             |
| `motion === 'reduced'` / `'none'`  | 随完成触发 1 次 | `reduced` 压缩 `wait <= 150ms`、淡入 `<= 80ms`；`none` 即时显现 |

## 5. NVL 阅读容器、文内选项与主题 Token

### 模式分派与活跃段判定

- `AdvGame.vue` 在 `stage.reading?.mode === 'nvl'` 时挂载 `AdvNvlBox.vue`，隐藏 `AdvDialogBox.vue` 与 `AdvBlack.vue`；`choiceStyle !== 'overlay'` 时在正文末尾渲染文内选项流并隐藏居中 `AdvChoice.vue`；`app.showUi === false` 同步隐藏 `AdvNvlBox.vue`。
- **活跃段判定**：仅当 `state.status === 'playing'`、当前节点为 `dialog | text | narration` 且页尾条目对应本次出现（以条目下标与轮次键区分重复地址）时，页尾接入打字调度器与继续箭头。`waiting-choice`、`waiting-activity`、`ended` 或页尾为 `divider`／`choice` 回显时，全部条目静态渲染且不注册 `next()` 推进。
- 复用 `useAdvKeys` 推进注册与手柄焦点、`AdvChoice` 原生按钮与已读标记、`useAdvDialogBox` 角色解析与语音合成；文内选项、词条按钮与「回到底部」按钮必须阻止点击冒泡。

### 块级分页与滚动

新建 `packages/client/utils/nvl-scroll.ts`（不复用依赖单一行高网格的 `reading-page.ts`）：

- 按实际段落与元素边界计算翻页位置；追加超长新段时定位至新段顶部。
- 玩家手动上滑回看时暂停 Auto 自动翻页，在右下角显示「回到底部」按钮。
- 字号变更、横竖屏旋转、折叠屏变化与字体加载后重新测量；`motion === 'none'` 或系统 `prefers-reduced-motion` 下禁用平滑滚动。

### 表面预设与公共 Token

| 预设 `surface` | 层级        | 视觉特征                                                                   |
| -------------- | ----------- | -------------------------------------------------------------------------- |
| `overlay`      | 主预设      | 默认预设；半透明深色阅读层覆盖舞台，保留背景共现                           |
| `paper`        | 主预设      | 独立纸张版心，随 `useGameColorMode()` 在亮色暖纸／暗色炭纸间局部切换       |
| `letter`       | 主预设      | 书信版心；支持可选 `title` 信头，优先 `--adv-font-serif`，配柔和边框与留白 |
| `journal`      | 纯 CSS 预设 | 顶部边框装饰与左侧竖线提示，不引入额外持久化元信息字段                     |
| `terminal`     | 纯 CSS 预设 | 等宽字体、高对比暗面与细框线                                               |

- **禁止对历史段使用整体固定透明度**：整段 `opacity` 会把合法灰字压低至 WCAG 2.2 AA 以下，统一改用经过对比度校验的语义前景色 `--adv-nvl-history-color`。
- 新增 13 个公共 token，须同时登记于 `packages/types/src/config/theme.ts`、`packages/types/src/config/theme-contract.ts`（含 `GameUiTokenGroup`、默认值与对比度配对表）及 `packages/advjs/node/game-ui/check.ts`：
  - **NVL 容器（10 个）**：`--adv-nvl-bg`、`--adv-nvl-color`、`--adv-nvl-history-color`、`--adv-nvl-name-color`、`--adv-nvl-border`、`--adv-nvl-max-width`、`--adv-nvl-padding-inline`、`--adv-nvl-line-height`、`--adv-nvl-paragraph-gap`、`--adv-nvl-radius`。
  - **行内语义语气（3 个，默认值随阶段 1 落地）**：`--adv-text-accent-color`、`--adv-text-muted-color`、`--adv-text-danger-color`。
- 默认阅读列宽 `--adv-nvl-max-width: min(100%, 42em)`，默认行高 `--adv-nvl-line-height: 1.8`（兼容 `<ruby>` 高度）；字号、缩放补偿与触控下限（竖屏选项高 `>= 48px`、间距 `8px`；桌面／横屏 `>= 44px`）遵循[游戏 UI 设计规范](/about/design/game-ui)。

## 6. 跨宿主契约

| 宿主                | 要求与验证边界                                                                                                                                                                                  |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Web 客户端 / Editor | 完整支持全部特性；Editor 按第 2 节静态／精确预览契约运行，模板改动同步覆盖注册、插入内容与 `project-flow.ts` AST 节点定位一致性                                                                 |
| Web Studio          | 核验 `apps/studio/src/components/ChapterReader.vue` 对既有 AST 结构的兼容性                                                                                                                     |
| iOS Studio          | 核验 `apps/studio-ios/engine/src/operations.ts`（评估 AST 扩展对 Engine API 版本的影响）与 `NativePlayer.vue` 安全区边距防重复叠加（另留意既有 Inspector `choice.text` vs `choice.label` 差异） |
| CLI（`adv play`）   | `adv-story` 为 Skill，`adv play` 为 CLI 入口；`v2` 剧本 JSON 输出不变，`v3` 剧本允许 `stage.reading` 可选字段；覆盖 `play`／`next`／`choose`／`back`／恢复／trace 测试                          |
| 主题截图            | `packages/advjs/node/game-ui/screenshot.ts` 新增可达的 `nvl` 与 `letter` 场景；验收须断言 `shots` 完整、`missing` 为空、`consoleErrors` 为空，不能仅依赖退出码 0                                |

## 7. 已定案决策记录

| 决策项     | 结论                                                                                                                     |
| ---------- | ------------------------------------------------------------------------------------------------------------------------ |
| 正文 `---` | 仅在 `syntax: 2` 且独占一行、前后空行分隔时映射为 `page-break`；`syntax: 1` 保持忽略。页内细线显式用 `action: divider`。 |
| 上限与预警 | 单页 `MAX_READING_ENTRIES = 64`（第 65 条 FIFO 淘汰并清理页首孤立分隔线）；`staticAnalysis: true` 下超过 `32` 条预警。   |
| 跨章行为   | 跨章默认自动清屏（清 `entries` 与 `title`），继承模式与样式；目标章显式 `chapter.reading` 优先，统一由 Runtime 执行。    |
| 示范载体   | 选择 `demo/starter`，在 `letter.adv.md` 新增独立可达 NVL 路线并保留原 ADV 基线，首轮不改 `demo/star-letter`。            |
