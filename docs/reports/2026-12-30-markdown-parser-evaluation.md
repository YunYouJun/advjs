# AdvScript 的 Markdown 解析器选型验证

2026-12-30 · [ADV.JS #173](https://github.com/YunYouJun/advjs/issues/173) · [P0 已合并](https://github.com/YunYouJun/advjs/pull/175)，P1 已本地验证。

**保留 Remark + unified。** 在已启用章节缓存的 P0 上继续优化，实测《仓鼠》每次改一句对白的预览编译中位数从 2.942 ms 降到 1.018 ms。512 句单章的同类编辑从 9.680 ms 降到 1.553 ms。更换默认解析器仍需大项目、移动端和插件验证。

## P1 行内转换与增量编辑 {#p1}

### 换行和写回

- [作者给出的例子](https://github.com/YunYouJun/advjs/issues/173#issuecomment-8216054980)中，第一行的 `&#10;` 属于文本，紧随其后的 CRLF 才是源码行边界。写回再编译后，三行旁白仍然只播放一次，保留文本中的两个连续换行和原程序哈希。
- 剧本在 Remark 读取源码换行时就生成带位置的 `break` 节点，避免 GFM 自动链接拆分文本时丢失换行信息。普通 Markdown 预览沿用标准软换行。对白和普通段落保留完整的行内文字。词条偏移按显示文本的 UTF-16 长度计算，写回保留词条名中的转义和实体。参见[脚本语法](../guide/advscript/syntax#对话-dialog)和[源码位置](../guide/advscript/#换行与源码定位)。
- 111 份剧本按 LF、CRLF、混合换行和 BOM + LF 验证。P1 的 698 段对白、291 段旁白逐段写回并重新解析，角色、状态、正文、分行、词条标签、词条 ID 和配音 ID 均一致。独立片段的源码位置和词条定义上下文不参与比较。加上三章模板，240 份本版本测试存档跨换行直接恢复。
- 给每份剧本加上 BOM 并循环使用 LF、CR 和 CRLF。在内存中新增 988 个配音 ID，保留已有的 1 个。去掉新增标记后与输入逐字一致，重复执行没有产生新的修改。
- 单独对照 P0 时，7 份剧本的 AdvAST 有变化，主要来自多行对白显式保留换行节点。110 份剧本的编译结果一致。[《雷雨》第 173 行](https://github.com/YunYouJun/advjs/blob/450d8168037ee867cd217e9a1ce05aaaf2e0c130/examples/adv-format/%E9%9B%B7%E9%9B%A8.adv.md#L173)有嵌套括号，P1 正确识别角色「周朴园」，将括号内文字完整保留为状态。角色标识及程序哈希随之变化。修复丢失的文本也可能改变哈希，本次没有增加迁移或放宽恢复校验。

### 预览编译耗时

基线为 [P0 主分支构建](https://github.com/YunYouJun/advjs/tree/450d8168037ee867cd217e9a1ce05aaaf2e0c130)。两份构建各自加载对应的解析器和编译器。在 Apple M5 Pro、macOS 26.6.2、Node.js 26.13.1 上分别运行 5 个独立进程，进程内轮换四组的执行顺序。每轮 3 次连续编辑，预热 5 轮，计时 13 轮。先取各轮平均单次耗时的中位数，再取五个进程的中位数。

| 场景            | 编译方式     |        P0 |        P1 |  耗时减少 |
| --------------- | ------------ | --------: | --------: | --------: |
| 《仓鼠》16 章   | 每次完整编译 | 11.878 ms | 11.119 ms |      6.4% |
| 《仓鼠》16 章   | 复用会话     |  2.942 ms |  1.018 ms | **65.4%** |
| 合成单章 512 句 | 每次完整编译 | 10.007 ms |  8.892 ms |     11.1% |
| 合成单章 512 句 | 复用会话     |  9.680 ms |  1.553 ms | **84.0%** |

《仓鼠》轮换编辑 16 章的第一句对白，合成样本连续编辑第 257 句。两组都带星图和文明插件。每个进程的 54 次编辑逐次核对完整运行程序、哈希、结构行和诊断，四组结果一致。两组分别有 396 和 513 行结构数据。计时范围为 `compileAuthoringProgram`，包含插件校验，不包含磁盘读取、结果对照和 UI 渲染。

单句提速来自用 Remark 单独重解析可隔离的对白段落、复用未变化章节的链接输入、减少位置复制和 JSON 转换。每轮仍重新链接，只有链接后整章 JSON 一致时才复用规范化编码，最终仍对完整程序计算 SHA-256。跨段变更、引用语法和自定义解析器会走整章解析，不能套用上面的单句加速比。详见[编译会话](../guide/runtime/embedding#markdown-compiler)。

### P1 的 SatoriGear 对照 {#p1-adapters}

在 SatoriGear 0.3.0 的六项扩展上增加 `breaks: true`，对照 P1 的默认 Remark。111 份剧本 × 4 种源码格式，共 444 组 AdvAST（含源码位置）和编译结果全部一致，三章模板也通过。用 SatoriGear 重新解析 Remark 写回的 989 段对白和旁白，内容和分组一致。P0 开启 `breaks` 后出现的 38 份编译差异，在这批样本中已消失。两种解析器在其他语法上的差异仍需分别验证。

下表来自独立的一轮五组对照，采用相同设备、样本和预热方法。每个场景 5 个进程，每个进程轮换五组，每组 54 次编辑。逐次核对程序、哈希、结构行和诊断。每次完整编译前在计时区间外清空会话，进程和解析器已预热。改动章对照用相同的适配器接口，让两种解析器都重新解析一整章。最后一行保留生产默认的局部优化。

| P1 配置                  | 《仓鼠》16 章 | 合成单章 512 句 |
| ------------------------ | ------------: | --------------: |
| Remark，清空会话         |     12.373 ms |        9.768 ms |
| SatoriGear，清空会话     |      2.479 ms |        1.517 ms |
| Remark，重解析改动章     |      1.650 ms |        9.979 ms |
| SatoriGear，重解析改动章 |      0.910 ms |        1.575 ms |
| Remark，默认局部重解析   |      0.891 ms |        1.395 ms |

**SatoriGear 在完整编译上值得继续评估。** 清空会话后，两组耗时分别减少 80.0% 和 84.5%。《仓鼠》常见的单句编辑中，SatoriGear 整章重解析与默认 Remark 局部重解析的中位数只差 0.019 ms，五个进程的耗时范围重叠。暂时保留默认解析器。下一步优先在移动端和大型项目上测量打开项目到首次可交互预览的耗时、峰值内存和插件行为，确认完整编译的收益能否改善实际体验。

### 复测

先在两个目录分别构建 P0 与本版本。将 `P0_ROOT` 指向 P0 检出目录，在当前目录执行下列命令。`--diff` 单独列出两版在 AdvAST 和编译结果上有差异的剧本文件。省略参数时，检查本版本的源码写回、编译和读档。

```bash
pnpm build:advjs
pnpm --filter @advjs/benchmarks check:markdown
pnpm --filter @advjs/benchmarks check:markdown "$P0_ROOT" --diff
for i in 1 2 3 4 5
do
  node benchmarks/src/markdown-authoring.mts "$P0_ROOT"
  node benchmarks/src/markdown-authoring.mts "$P0_ROOT" --long
done
```

复测 P1 的解析器对照时，将 `SG` 指向单独安装的 `satorigear@0.3.0` 的 `dist/index.mjs` 绝对路径。此选项只在基准进程中加载该模块，不改变项目依赖。

```bash
pnpm --filter @advjs/benchmarks check:markdown --satorigear "$SG"
for i in 1 2 3 4 5
do
  node benchmarks/src/markdown-authoring.mts --satorigear "$SG"
  node benchmarks/src/markdown-authoring.mts --satorigear "$SG" --long
done
```

## P0 实现与验证 {#p0}

### 语法、位置和缓存

- 各物理文件在拼接前单独去掉开头的 BOM，把 CRLF 和 CR 转为 LF，原文件保持不变。Git 检查的 111 份剧本和 3 份词表原本均为 LF。通过 [源码位置规则](../guide/advscript/#换行与源码定位) 区分原文、编辑框与缓存副本各自的 UTF-16 偏移量。
- [编译会话](../guide/runtime/embedding#markdown-compiler) 只保留上一轮成功解析的章节。换项目、换词表或换语法配置会重新解析。每次重新做跨章链接、资源校验、插件检查和程序哈希计算。Web Studio 的编辑预览和播放器各自复用本次编译的树，浏览器 Editor 工作区和原生 Studio 引擎也持有各自的会话。
- 适配器提供带位置的 mdast。通过 `createMarkdownCompiler({ parser })` 创建独立会话，`createProjectGameConfig` 的第三个参数可传 `compiler.parser`。实测自定义词条定义语法时，导出能保留已引用的共享词条，去掉未引用的作者笔记。默认构建没有新增 SatoriGear 依赖。

### 连续编辑基准

基线为拆分出 `@advjs/runtime` 的 [`74598ff8`](https://github.com/YunYouJun/advjs/tree/74598ff8a352b1f3b1e290ebfede6791fb701e26)，对照组和 P0 分别构建。在 Apple M5 Pro、macOS 26.6.2、Node.js 26.13.1 上预读 `demo/hamster`，加载星图和文明两个活动插件。每轮修改 3 章，每次用 `override` 修改下一章第一句对白并保留此前修改，轮换四组执行顺序。每个进程预热 5 轮、计时 13 轮。分别取每轮单次平均耗时的中位数，再汇总 5 个独立进程。

| 编译方式                         | 热缓存下单次章节解析数 | 5 次中位数 | 各进程中位数范围 |
| -------------------------------- | ---------------------: | ---------: | ---------------: |
| 原版 Remark                      |                     32 |   28.58 ms |   26.89–31.98 ms |
| P0 Remark，逐次编译              |                     16 |   15.29 ms |   14.60–16.66 ms |
| P0 Remark，复用 AdvAST           |                      1 |    3.65 ms |     3.30–3.86 ms |
| P0 SatoriGear 0.3.0，复用 AdvAST |                      1 |    2.93 ms |     2.68–3.04 ms |

每个进程共 54 次编辑，使用会话的两组首次解析 16 章，以后每次解析 1 章、复用 15 章。逐次深比较完整程序、哈希、396 行结构数据和诊断，四种方式一致，诊断均为空。按中位数计算，默认会话耗时下降 87.2%，各进程配对降幅为 87.2%–87.9%。此前基于 [`23187ecc`](https://github.com/YunYouJun/advjs/tree/23187ecc10032e68567dec001911c413f0ce216a) 的五进程对照依次为 34.06、18.17、4.09 和 3.41 ms。两批均只计 `compileAuthoringProgram`，不计文件读取、编辑防抖、UI 渲染或原生桥接。

默认命令只对比当前构建的两种 Remark 调用方式。传入已构建的基线检出目录会增加原版对照。再传入单独解包的 `satorigear@0.3.0` 的 ESM 入口文件，即可复跑表中的四组实验。两个参数均使用绝对路径，无需修改项目依赖。每次运行报告一个进程的中位数。

```sh
pnpm build:advjs
pnpm -C benchmarks start:markdown

# 先在另一个检出目录构建 74598ff8，再执行下面的五进程对照
for run in 1 2 3 4 5
do
  pnpm -C benchmarks start:markdown /path/to/previous-advjs /path/to/satorigear/dist/index.mjs
done
```

### 程序、位置与旧存档

1. 111 份原始 LF 文件的 AdvAST 和编译结果与原版逐项相同。分别生成 LF、CRLF、交替 CRLF/LF、BOM + LF 四种输入。444 次编译中，当前逐次编译和缓存编译均与原版 LF 结果相同，包含源码映射和无效剧本的诊断。换用下文六项扩展的 SatoriGear 适配器后，444 份 AdvAST 和编译结果也一致。这些样本未覆盖所有 Markdown 语法。
2. 另给每份源码加 BOM，分别使用 LF、CRLF、CR 和三种换行混排。逐字符生成原文对照表，核对 mdast 和 AdvAST 中 46,904 个起止偏移量，全部一致。还验证了多文件拼接、词条导出、语音 ID 和音频指令回写。
3. 原版每组有 59 份可单独启动的剧本。再加上含共享词表的三章项目模板，每组启动并生成 60 份旧版快照。这批数据来自测试运行，未使用玩家存档。

| 原版源码     | 直接恢复 | 显式迁移后恢复 | 失败 |
| ------------ | -------: | -------------: | ---: |
| LF           |       60 |              0 |    0 |
| CRLF         |       53 |              7 |    0 |
| 交替 CRLF/LF |       55 |              5 |    0 |
| BOM + LF     |       60 |              0 |    0 |
| 合计         |      228 |             12 |    0 |

12 份旧程序在多行显示文字中保留了 CRLF，直接读档按预期被拒绝。用 [显式迁移函数](../guide/runtime/navigation-and-saves#markdown-save-migration) 核对旧版和新版程序后，240 份恢复状态均与旧快照一致。缺少旧版程序时无法安全判断差异。单测另覆盖 v2、v3、v4 检查点、前进与回退、选项、待处理活动和拒绝非换行变更。

运行 `pnpm -C benchmarks check:markdown`，会从 Git 跟踪的剧本和项目模板生成样本，以当前构建验证不同换行下的编译结果和读档。当前构建生成的 240 份快照全部可以直接在 LF 程序中恢复。要复测上表，在独立的旧版检出目录中先构建旧版解析器和核心包，再将该目录的绝对路径传给 `pnpm -C benchmarks check:markdown /path/to/previous-advjs`。`74598ff8` 和 `23187ecc` 的独立构建均得到表中的结果。

### 软换行和引文

复测了[作者建议的 `breaks: true`](https://github.com/YunYouJun/advjs/issues/173#issuecomment-8216054980)。在 `> A&#10;\r\n> B&amp;C\n> 最后` 中，实体产生的换行仍在文本里，两个源码换行则有独立的 `break` 节点，原文区间分别为 `[8, 10)` 和 `[19, 20)`。这有助于按源码行对旁白分组。P0 负责文件规范化与位置映射，尚未调整旁白分组规则。

在六项扩展上全局开启 `breaks`，沿用当前 `Serialize` 转换器，111 份 LF 剧本中有 67 份 AdvAST、38 份编译结果与基线不同。最小例子 `@guide\n欢迎` 会变成只含 `@guide` 的普通文本。后续可先让对白和旁白转换器识别显式换行，分别验证实体、软换行和已有硬换行的语义，再考虑启用该选项。

### 宿主回归

- 主仓 `advjs` 单测 2,987 条通过，macOS 跳过两条 Linux 专用的 MCP 文件描述符测试。Web Studio 单测 811 条通过。主仓构建、Web Studio 生产构建、iOS 离线播放器构建、主仓和 Editor 类型检查通过。
- Chromium 播放及运行时调试 6 条、Chromium 与 WebKit 文本编辑 16 条通过。回归覆盖首行 BOM、换行混排、诊断跳转、工具栏插入、无效分支修复、预览与刷新恢复。原版也能复现播放器初始化时提前访问空配置，已改为从当前游戏数据计算配置。Playwright 附件 `runtime-diagnostic.png` 和 `runtime-trace.png` 分别记录断链位置和修复后的播放轨迹。
- 原生 Studio 引擎最小化后为 735.6 KiB，预算为 768 KiB。引擎单测 35 条、Swift 单测 80 条通过，396 个对照样例在 Node 沙箱和本机 JavaScriptCore 上通过。没有进行 iPhone 或 iPad 真机延迟测试。
- 初次接入 `74598ff8` 时，Vite 的类型声明间接引用了编辑器 AST 和解析器。拆开编译输入和会话的声明后，Vite 入口的外部类型依赖只有 `vite` 和 `@advjs/runtime`。五项独立入口测试通过，Core 的 12 个 JavaScript 产物与基准测试构建逐字节相同。
- WebKit 曾在连续插入时把第二次选择重置到上一次光标位置。将光标恢复从下一帧提前到 Vue 更新文本后，Chromium 和 WebKit 各连续五次验证了文本、焦点和选区。此前在 `23187ecc` 上并行构建时，Studio 音频审核和一条 Swift 异步测试各出现一次超时或时序失败，分开运行后均通过。

## 调研基线与替换范围

以下各节记录 P0 实施前的选型实验，包含发布到议题的临时原型数据。原始换行、旧存档和重复解析的现状以[本次实现验证](#p0)为准。

[当前解析入口](https://github.com/YunYouJun/advjs/blob/23187ecc/packages/parser/src/markdown/index.ts#L21-L60)用 unified 组合 `remark-parse`、[YAML frontmatter](https://github.com/remarkjs/remark-frontmatter) 和 [GFM](https://github.com/remarkjs/remark-gfm)，没有自定义 micromark 插件。对白、场景、选项和脚本块由 [`Serialize`](https://github.com/YunYouJun/advjs/blob/23187ecc/packages/parser/src/Serialize.ts) 从 Markdown 语法树（mdast）提取。

只改 `mdParseSync` 仍会留下两条依赖路径。HTML 预览 `mdRender` 单独创建解析器，[富文本词条导出](https://github.com/YunYouJun/advjs/blob/23187ecc/packages/parser/src/glossary.ts#L340-L354)用 [`remark` 预设](https://github.com/remarkjs/remark/blob/15.0.1/packages/remark/index.js)写回 Markdown，预设同时加载解析器和序列化器。评估依赖变化时需区分 npm 下载量、浏览器产物和各端实际加载的代码。

从零设计时，建议用 TypeScript 接口 `parseMarkdown(source: string): Root` 隔离解析器，保留以下分工。

- 使用 Remark 和 micromark 生成带位置的 mdast，优先复用现有扩展。由 AdvScript 转换器解释角色、锚点、对白 ID、脚注和选项，使用现有的 [js-yaml](https://github.com/nodeca/js-yaml) 和 [Zod](https://zod.dev/) 处理结构化数据。编译器输出 [RuntimeProgram](https://github.com/YunYouJun/advjs/blob/23187ecc/packages/core/src/compiler/markdown.ts)，[播放器](https://github.com/YunYouJun/advjs/blob/23187ecc/packages/core/src/runtime/headless.ts)直接消费 JSON。
- 对允许导出的词条节点调用 [`mdast-util-to-markdown`](https://github.com/syntax-tree/mdast-util-to-markdown)。仅在 HTML 预览入口使用 [`mdast-util-to-hast`](https://github.com/syntax-tree/mdast-util-to-hast) 和 [`hast-util-to-html`](https://github.com/syntax-tree/hast-util-to-html)。编辑器按原文范围做局部修改，避免重新打印整个剧本。
- 测试保留 [`mdast-util-from-markdown`](https://github.com/syntax-tree/mdast-util-from-markdown) 加 micromark 和 mdast 的 GFM、frontmatter 扩展作为对照。生产环境只打包一个解析器。相比 [Sätteri 的 Rust 绑定](https://github.com/bruits/satteri#readme)，纯 JavaScript 更方便让 Node.js、浏览器和原生 Studio 的 JavaScriptCore 使用同一实现。

## 候选版本与语法开关

核对了 2026-12-14 发布的 [`satorigear@0.3.0`](https://registry.npmjs.org/satorigear/0.3.0)。该版本以 ESM 分发，声明的生产依赖只有 `@types/mdast`，无原生扩展。[源码](https://github.com/yggdrasilp/satorigear/blob/v0.3.0/packages/satorigear/src/block/scratch.ts)在没有 Node.js `Buffer` 时使用类型化数组。上游 [README](https://github.com/yggdrasilp/satorigear/tree/v0.3.0) 标注仍在开发，插件 API 尚未公开。

按[上游功能定义](https://github.com/yggdrasilp/satorigear/blob/v0.3.0/packages/satorigear/src/profile/index.ts)对齐现有语法。扩展默认关闭，基准使用单次解析 API，复用同一解析器实例。

```ts
import { createParser } from 'satorigear'

const parser = createParser({
  features: {
    autolinkLiteral: true,
    footnote: true,
    frontmatter: true,
    strikethrough: true,
    table: true,
    taskList: true,
  },
})
```

在 Node.js 26.13.1 中以 UTF-8 读取 [Starter 的 `hello.adv.md`](https://github.com/YunYouJun/advjs/blob/23187ecc/demo/starter/public/md/chapters/hello.adv.md#L5-L32)，把 `parser.parse(source)` 传给 `convertMdToAdv`，逐项开启额外扩展。

| 设置              | 第 5、14–15、32 行的结果                                                                 |
| ----------------- | ---------------------------------------------------------------------------------------- |
| 仅上述六项        | 与现有解析器一致，保留场景 ID `start`、对白 `lineId` 和标题 ID `syntax`                  |
| 另开 `attributes` | 三个标记都被移入 Markdown 节点的 `attributes.id`，现有转换器从文本取值，三个 ID 全部丢失 |
| 另开 `breaks`     | 角色名和台词之间的软换行变成 `break` 节点，原对白变成只含 `@guide` 的 `text`             |
| 另开 `component`  | 这三处与基线一致。尚不能据此判断所有组件语法都与剧本兼容                                 |

在全部 111 份剧本上，仅额外开启 `attributes` 就有 80 份 AdvAST 发生变化。[50 章合成项目](https://github.com/YunYouJun/advjs/blob/23187ecc/benchmarks/src/parser-compile-bench.ts)因此出现 100 条未知跳转目标错误。是否引入 MDC 应由 AdvScript 的语法需求和兼容性决定。这里没有测量模型生成剧本的正确率。

## 本地验证

本地基线为拆分出 `@advjs/runtime` 的 [`74598ff8`](https://github.com/YunYouJun/advjs/tree/74598ff8a352b1f3b1e290ebfede6791fb701e26)，对照组和 P0 分别构建。另在临时目录检出当日 GitHub 主分支 [`487a6393`](https://github.com/YunYouJun/advjs/tree/487a6393d7dd191fafe4f296381606f26465a952) 复验。两次提交的 `packages/parser/src`、111 份剧本和解析器依赖版本相同。下文未单列版本的数据取自本地基线。

环境为 Apple M5 Pro、macOS 26.6.2、Node.js 26.13.1、pnpm 12.12.1。用临时构建插件替换解析和序列化入口，复用同一份项目源码。基线使用仓库安装的 `remark-parse@11.0.0`、`remark-gfm@4.0.1`、`remark-frontmatter@5.0.0`。SatoriGear 方案和直接调用 `mdast-util-from-markdown@2.0.3` 的对照方案均使用上面的独立词条序列化和 HTML 预览实现。以下性能与体积数据均未加入兼容补丁。

### 正确性与存档

- `git ls-files -z '*.adv.md'` 共 111 个文件，136,575 字节，原始换行均为 LF。逐文件深比较 `parseAst`（含位置）、`compileMarkdownProgram`（含诊断）和 `projectGlossarySource`（固定富文本词条），两种候选都与基线一致。部分文件本来就含无效引用，诊断一致不代表全部剧本可独立运行。
- SatoriGear 的原始 mdast 和 HTML 在 110 份文件中与基线一致。唯一差异在 [Starter 的脚注列表](https://github.com/YunYouJun/advjs/blob/23187ecc/demo/starter/public/md/chapters/hello.adv.md#L93-L101)，首项结束位置和后一项的 `spread` 不同，预览列表少一层 `<p>`。直接调用 `fromMarkdown` 的对照组在这 111 份上均与基线的 mdast 和 HTML 一致。
- 两个版本的三个方案均通过 28 个文件中的 234 项 Vitest 测试，覆盖解析、编译、词条、对白 ID、语音、音频编辑和编辑器缓存。用 [Studio 引擎用例](https://github.com/YunYouJun/advjs/blob/23187ecc/apps/studio-ios/engine/golden/cases.ts)生成输入，本地 393 项、主分支 396 项。候选构建在 Node 沙箱与 macOS JavaScriptCore 的响应均与各自版本的基线逐字节相同。未做 iPhone 真机测量。

**CRLF 会影响旧存档。** 把同一批 111 个文件的 LF 全部转成 CRLF 后，SatoriGear 与基线有 6 份 AdvAST 和编译结果不同。最小复现用一段两行旁白。

```ts
const content = '> 第一行\r\n> 第二行'
```

[现有旁白转换器](https://github.com/YunYouJun/advjs/blob/23187ecc/packages/parser/src/Serialize.ts#L100-L115)按 `\n` 切分。Remark 产生的首行保留 `\r`，SatoriGear 会把换行统一成 LF。文本变化影响 `program.hash`，[恢复逻辑](https://github.com/YunYouJun/advjs/blob/23187ecc/packages/core/src/runtime/snapshot.ts#L200-L215)据此判断存档与程序是否匹配。

复验时对相同 CRLF 源文分别编译，用基线程序调用 `start()`、`snapshot()`，再在候选程序调用 `restore(snapshot)`。6 份差异样本以及 [三章项目模板](https://github.com/YunYouJun/advjs/tree/23187ecc/packages/advjs/template)均报 `ADV_RUNTIME_SNAPSHOT_MISMATCH`。模板用两个解析器编译时都没有诊断。直接调用 `fromMarkdown` 的对照组可以恢复这些存档。

**文件头 BOM 也需要显式处理。** 给剧本加上 UTF-8 BOM 后，SatoriGear 可能把首行的 `@向导` 当普通文本，把 YAML 头当标题。基线的 [micromark 会跳过 BOM](https://github.com/micromark/micromark/blob/4.0.2/packages/micromark/dev/lib/preprocess.js)，直接用其偏移量切原文也可能少取最后一个字符。这会影响[音频修改](https://github.com/YunYouJun/advjs/blob/23187ecc/packages/core/src/project/audio-operations.ts#L30-L46)等依赖源码范围的操作。

在临时原型中，解析前剥离 BOM，随后把 UTF-16 偏移量映回原文。对跨行文本节点，仅当原文范围中的换行数与节点值匹配时才按原顺序还原换行。此时 CRLF 和 BOM 两组各 111 份的编译结果均与基线一致，6 份样本及三章模板的旧存档都能恢复。仍有部分 YAML 和代码块的原始节点值不同，BOM 文件的原文偏移量也有意不同。正式切换前还要覆盖混合换行、实体转义和原文回写，保留存档校验。

### 耗时

Node.js 热态测试使用 esbuild 0.28.2 打包同一份源码，预读输入，轮换三种实现的执行顺序。预热 4 轮，记录 13 轮，每轮取 3 次运行的平均值，表中为各轮中位数。完整编译先比较整个返回对象，包括源码映射和诊断。

| 操作                                                                                                                  | 当前 Remark | SatoriGear | 直接调用 `fromMarkdown` |
| --------------------------------------------------------------------------------------------------------------------- | ----------: | ---------: | ----------------------: |
| 111 份 `mdParseSync` 合计                                                                                             |    31.83 ms |    0.43 ms |                30.88 ms |
| 111 份 `parseAst` 合计                                                                                                |    33.37 ms |    2.13 ms |                34.80 ms |
| [《仓鼠》16 章](https://github.com/YunYouJun/advjs/blob/23187ecc/apps/studio-ios/engine/golden/cases.ts#L208)完整编译 |    15.03 ms |    5.79 ms |                14.31 ms |
| 仓库合成基准 50 章完整编译                                                                                            |    81.33 ms |    5.86 ms |                78.05 ms |

Node.js 24.22.0 复测《仓鼠》依次为 15.03、5.81、15.24 ms。GitHub 主分支在 Node.js 26.13.1 上的对应结果为 20.10、7.66、19.88 ms，在 24.22.0 上为 17.02、6.43、17.46 ms。机器负载会影响绝对值，四次对照中 SatoriGear 编译《仓鼠》的速度均为基线的约 2.6 倍。合成基准有大量重复结构与共享脚注，收益不能直接外推到全部项目。

每种方案另起 13 个 Node.js 进程，测量导入解析包并首次调用 `parseAst` 处理 Starter 的 `hello.adv.md` 的耗时。按当前入口构建 ESM，第三方依赖保持外部导入，排除 Node 启动和读取剧本的时间。中位数依次为 66.24、42.09、59.79 ms。未清空操作系统文件缓存。

### 安装与分发体积

| 范围                                                                                                           | 当前 Remark | 仅替换 `mdParseSync` | SatoriGear 完整替换 | 直接调用 `fromMarkdown` |
| -------------------------------------------------------------------------------------------------------------- | ----------: | -------------------: | ------------------: | ----------------------: |
| `@advjs/parser` 递归生产依赖数                                                                                 |         238 |                  239 |                 189 |                     226 |
| [原生 Studio 引擎](https://github.com/YunYouJun/advjs/blob/23187ecc/apps/studio-ios/engine/build.ts)（本地）   |   732.6 KiB |        **788.9 KiB** |           721.7 KiB |               714.6 KiB |
| 原生 Studio 引擎（主分支）                                                                                     |   733.6 KiB |        **790.0 KiB** |           722.8 KiB |               715.6 KiB |
| [Web Studio](https://github.com/YunYouJun/advjs/blob/23187ecc/apps/studio/vite.config.ts) JS gzip 合计（本地） | 5,269.1 KiB |          5,303.6 KiB |         5,276.8 KiB |             5,263.2 KiB |
| Web Studio JS gzip 合计（主分支）                                                                              | 5,290.9 KiB |          5,325.4 KiB |         5,298.5 KiB |             5,285.0 KiB |

- 按当前安装版本递归读取 `dependencies`，按包名和版本去重，排除 peer、optional、dev 依赖。完整替换移除 50 个包、新增 1 个。比较 [npm registry](https://registry.npmjs.org/satorigear/0.3.0) 中差异包的压缩归档，净少 360,876 字节（352.4 KiB），解压后的文件内容净少 1,602,047 字节（1.53 MiB）。共享缓存和其他工作区包会改变实际下载量。
- 原生引擎用仓库的 esbuild 配置，统计启用 `minify` 的 UTF-8 文件字节数。只改解析入口会超过 [768 KiB 限制](https://github.com/YunYouJun/advjs/blob/23187ecc/apps/studio-ios/engine/workspace.ts#L71-L75)，原因是导出词条仍通过 `remark` 引入旧解析器。
- Web Studio 使用 Vite 8.3.4 生产构建，关闭 legacy，统计 `assets/*.js` 的 gzip 级别 9 总和。完整替换后原始 JS 减少 9,458 字节，gzip 合计增加 7,874 字节。该统计包含异步分块，不代表首屏流量。单看 `markdown-parser` 分块会漏掉移入其他分块的代码。

### 播放器可以单独减小依赖

[词条组件](https://github.com/YunYouJun/advjs/blob/487a6393/packages/client/components/ui/AdvGlossaryContent.ts#L1-L5)只需要读取已编译的词条 JSON，当前却从解析器包的主入口导入 `readGlossaryContent`。建议为[这个函数](https://github.com/YunYouJun/advjs/blob/487a6393/packages/parser/src/glossary-content.ts)提供独立导出路径。该调整可以独立于 Markdown 解析器迁移进行。

在主分支做最小浏览器打包实验，入口只导出 `@advjs/core/runtime` 的 `createAdvRuntime` 和词条组件。esbuild 目标为 ES2022，启用 `minify`，Vue 外置。通过已构建的解析器主入口导入时，gzip 为 125,850 字节，包含 micromark 和 Zod。直接指向 `glossary-content.ts` 时为 12,022 字节，两者都未进入产物。这是最小入口的对比，完整游戏还可能通过其他模块加载这些依赖。

## 改一句台词需要解析几章

[创作预览](https://github.com/YunYouJun/advjs/blob/23187ecc/packages/core/src/project/authoring.ts#L127-L167)先解析各章，建立运行时节点到源码位置的映射。[Markdown 编译器](https://github.com/YunYouJun/advjs/blob/23187ecc/packages/core/src/compiler/markdown.ts#L479-L503)再解析各章，生成程序。如果一部作品有 16 章，一次预览就执行 32 次章节解析。

用[《仓鼠》配置](https://github.com/YunYouJun/advjs/blob/23187ecc/demo/hamster/adv/settings/game.json)的章节 ID 作为文件名，载入各章原文及两个官方活动插件。轮流在每章的首句角色对白末尾加上本次修订编号，保留此前修订，通过 `override` 将改动传给 `compileAuthoringProgram`。比较整个返回值，包括程序与哈希、396 行结构视图数据、源码位置和诊断。此入口和前文的完整项目编译执行的工作不同。

| 创作预览实验                  | 每次实际解析章节的次数 |   Remark | SatoriGear |
| ----------------------------- | ---------------------: | -------: | ---------: |
| 当前两处各解析一次            |                     32 | 27.51 ms |    5.20 ms |
| 同一轮共用各章 AdvAST         |                     16 | 15.21 ms |       未测 |
| 再复用前一轮未变章节的 AdvAST |                      1 |  4.49 ms |    3.04 ms |

这是[发给提议者的数据](https://github.com/YunYouJun/advjs/issues/173#issuecomment-8214307217)。使用上述本地版本与 Node.js 26.13.1，预读文件，轮换方案顺序，预热 5 轮，记录 13 轮，每轮 3 次，取各轮平均耗时的中位数。每组共 54 次编辑，返回值与同一次编辑的基线逐项相等。只反复修改篇幅较长的第一章时，复用后的中位数分别为 5.96 和 3.32 ms。数据不含输入法、文件读取、界面更新或原生桥接。

临时原型仅用于串行编辑、无外部词表的样本，按内容复用本轮和前一轮的解析结果。后续的 [P0 实现](#p0) 增加了项目隔离、共享词表失效、语法配置隔离和并发请求保护。若进一步切换到增量解析，仍需处理词条转换对原树的修改。

## 其他解析器的适用范围

第二轮在同一进程中加入更多候选，轮换测试顺序。下表只在该轮内横向比较，各方案均启用 GFM 和 frontmatter，关闭额外的指令和 MDX 语法。每个方案均在相同的 54 次编辑后得到相同结果。原生引擎列为另一次独立构建，候选使用独立的词条写出和 HTML 预览实现。未做原生构建的两项仅在 Node.js 上比较。

| 实现                                                                                             | 未复用的预览编译 | 复用后的预览编译 | 与基线相同的单文件编译结果 |  原生引擎 |
| ------------------------------------------------------------------------------------------------ | ---------------: | ---------------: | -------------------------: | --------: |
| 现有 Remark                                                                                      |         29.78 ms |          4.41 ms |                       基线 | 732.6 KiB |
| 直接调用 `fromMarkdown`，复用配置                                                                |         29.33 ms |          4.52 ms |                  444 / 444 | 714.5 KiB |
| SatoriGear 0.3.0                                                                                 |          4.67 ms |          3.17 ms |                  346 / 444 | 721.7 KiB |
| [talata 0.5.1](https://github.com/lxsmnsyc/talata/tree/main/packages/talata)                     |          5.32 ms |          3.17 ms |                  444 / 444 | 728.2 KiB |
| [mdastic 0.6.0](https://github.com/remorses/mdastic)                                             |          5.45 ms |          3.40 ms |                  444 / 444 | 743.2 KiB |
| [@picomark/node 0.5.1](https://github.com/filipsobol/picomark/blob/main/docs/getting-started.md) |          5.42 ms |          3.23 ms |                  434 / 444 |      未测 |
| [Sätteri 0.12.0](https://github.com/bruits/satteri)                                              |          5.32 ms |          3.17 ms |                  444 / 444 |      未测 |

444 个输入来自同一批 111 个文件的四种形式，即原始 LF、全部 CRLF、LF 加文件头 BOM，以及从 CRLF 开始交替使用 CRLF 和 LF。单文件编译比较包含诊断，异常输入也按相同规则比较。SatoriGear 每组分别有 111、105、23、107 份编译结果一致，未加入兼容补丁。**与基线一致不保证源码偏移正确**，尤其是基线本就有 BOM 边界问题。

- `fromMarkdown`、talata 和 mdastic 的 444 份原始 mdast 和 AdvAST 也全部与基线一致。Sätteri 有 4 份原始 mdast 不同，编译结果相同。对每组能单独生成程序的 59 份剧本，用基线启动并存档，再在候选上恢复。为一份依赖外部好感度的章节设置初始变量 `affection = 0`。talata、mdastic、Sätteri 和直接调用 `fromMarkdown` 均恢复了 236 / 236 份存档。
- 现有 Remark、直接调用 `fromMarkdown`、SatoriGear、talata 和 mdastic 的原生引擎构建在 Node 沙箱与 macOS JavaScriptCore 运行本地 393 项用例，响应字符串均与基线完全相同。没有跑 iPhone 真机，也没有对所有新候选重跑完整 Web Studio 构建。
- 若后续确认解析仍是瓶颈，**优先复验 talata**。它在这组样本中保留了换行和位置信息，支持 [unified 适配与内置指令](https://github.com/lxsmnsyc/talata/blob/main/packages/talata/README.md)。需要自行实现 micromark 级语法时，保留现有 Remark 更直接。复用后的候选耗时很接近，无法据此确定不同设备上的速度排名。

## 插件如何扩展剧本

[活动插件](https://github.com/YunYouJun/advjs/blob/23187ecc/plugins/plugin-interactions/src/star-map.ts)通过命名空间和 JSON 参数交互。用 `yaml` 或 `advnode` 块触发星图活动，分别使用 LF 和 CRLF，Remark、SatoriGear 和直接调用 `fromMarkdown` 的程序一致，均能恢复待处理活动并提交结果。如果在活动后增加两行 CRLF 旁白，SatoriGear 在活动输入相同的情况下仍可能因整部作品的哈希变化而拒绝存档。

[unified 的树处理阶段](https://github.com/unifiedjs/unified#processorrunsynctree-file)能对外部 mdast 执行标题变换和 VFile 诊断。[解析期插件](https://github.com/remarkjs/remark-directive/blob/main/lib/index.js)必须在分词时生效。试验中，Remark 的 `containerDirective` 和 SatoriGear 的 `blockComponent` 直接交给现有转换器都会被跳过。把两种节点的名称和参数校验后统一转换为 `advnode`，下例就能生成相同的程序并完成星图活动。该写法尚未在项目中开放。

```markdown
:::starmap{tolerance="0.86"}
:::
```

**先沿用已有代码块，新增语法优先限定为明确的块指令。** 全局启用 `remark-directive@4.0.0` 或 `talata/directive`，两者都会把[档案示例](https://github.com/YunYouJun/advjs/blob/23187ecc/docs/.vitepress/theme/components/showcase/stories/dossier/adv/chapters/archive/01-desk.adv.md#L22)中的 `23:42` 和[推理示例](https://github.com/YunYouJun/advjs/blob/23187ecc/examples/ai-contest/murder-mystery/adv/chapters/03-confrontation.adv.md#L8)中的 `11:30` 的分钟部分识别为行内指令。原始 111 份剧本有两份编译结果改变，两份旧存档无法恢复。临时只保留块规则后，两个实现都能识别星图容器，四组 444 个输入的编译结果和 236 份可用存档恢复均与基线一致。该实验验证了语法边界，未验证扩展规则的长期 API 稳定性。

## 上游基准和兼容性边界

- [上游性能表](https://github.com/yggdrasilp/satorigear/tree/v0.3.0#performance)的内置扩展组仅比较 SatoriGear 与 Sätteri。标为 Remark 的[对照实现](https://github.com/yggdrasilp/satorigear/blob/v0.3.0/test/benchmark/helpers/engines.ts)只参加纯 CommonMark 组，直接调用 [`fromMarkdown`](https://github.com/syntax-tree/mdast-util-from-markdown)。这些数字无法直接说明 ADV.JS 冷启动或编译耗时。
- [上游 CommonMark 对照测试](https://github.com/yggdrasilp/satorigear/blob/v0.3.0/test/mdast-conformance.test.ts)在比较前删除 `position`。[unist](https://github.com/syntax-tree/unist#point) 的行列从 1 开始，偏移量按 UTF-16 码元从 0 开始。ADV.JS [按偏移量截取和遮盖脚注](https://github.com/YunYouJun/advjs/blob/23187ecc/packages/parser/src/glossary.ts#L311-L341)，需单独验证位置和投影后的文本。
- [增量文档](https://github.com/yggdrasilp/satorigear/blob/v0.3.0/packages/satorigear/src/document.ts#L31-L40)会原地更新语法树，要求调用方不修改树。[词条解析](https://github.com/YunYouJun/advjs/blob/23187ecc/packages/parser/src/glossary.ts#L282-L305)会改写段落子节点。接入增量模式前，需让这一步生成独立结果，避免污染下一次编辑。
