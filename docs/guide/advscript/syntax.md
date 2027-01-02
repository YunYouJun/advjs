# 语法

参考 Fountain 的语法扩展，针对中文与文字冒险游戏进行更多语法定义。

::: tip

剧本文件基于 Markdown 编写，因此可使用 `adv.md` 作为后缀。

Front Matter 用于配置剧本文件内容。

用户可以在 `adv.config.ts` 中配置游戏。

- 每个游戏剧本应当有且仅有一个主入口文件，可在入口文件中配置其由哪些子剧本组成。

:::

`@advjs/parser` 将根据对应语法解析为语法树中的节点，完整类型定义见 `packages/types/src/ast/index.ts`。

## 段落 Paragraph

```adv
嘿嘿嘿

哈哈哈
```

普通段落会保留所有行内文本。加粗、斜体、链接和图片分别提供正文、链接文字或图片说明。带词条引用的段落使用 `paragraph` 保存引用及其位置。

```ts
export interface Paragraph extends Node {
  type: 'paragraph'
  children: (PhrasingContent | Dialog)[]
}
```

## 文本 Text

普通文本

```ts
export interface Text {
  type: 'text'
  value: string
}
```

## 对话 Dialog

对话可解析为人物和相应的对话。

```ts
export interface Dialog extends Node {
  type: 'dialog'
  character: Character
  lineId?: string
  children: PhrasingContent[]
}
```

角色名和台词之间要在源码中换行。普通换行、行尾两个空格或反斜杠加换行都可以。连续多行台词仍是一次发言，使用同一个配音 ID。要开始下一次发言，请先空一行。

`parseAst()` 返回 `adv-root`。其中的 `dialog` 节点带有源码位置 `position`。子节点包括正文 `text`、换行 `break` 和词条引用 `glossaryReference`。按顺序拼接每个子节点的 `value` 就是显示文本，换行节点的值为 `\n`。

`&#10;` 表示文本中的换行字符。把 `@小云&#10;你好` 写在同一行只会得到普通文本。

在 [在线 Parser](https://parser.advjs.org/#/) 中，默认选择 **ADV AST**，展示上述 ADV 节点。**Markdown AST** 展示转换之前的 Markdown 语法树，`@小云\n你好呀！` 在这一层是段落中的普通 `text`，不会出现 `dialog`。**RuntimeProgram** 则展示编译后的运行时节点，使用 `kind: 'dialog'`。

譬如:

```adv
@小云
你好呀！
```

将被解析为：

```json
{
  "type": "dialog",
  "character": {
    "type": "character",
    "name": "小云",
    "status": ""
  },
  "children": [
    {
      "type": "text",
      "value": "你好呀！"
    }
  ]
}
```

::: tip 为什么使用 `@` 而非 `角色：台词` 的形式？

`@` 语法继承自 Fountain 输入简便，
早期，ADV.JS 使用 `@` 与 `角色：台词` 兼容的方案。

但是随着语法的扩展，我们可能会有对人物进行扩展的需求，如果与对话挤在同一行将很容易引起困扰。

此外 `@` 语法避免了`:`全半角的兼容问题，并适合后续我们制作语法提示。
当用户输入 `@` 后，可以提示用户有哪些人名可选。
:::

## 人物 Character

- `name`: 人物姓名
- `status`: 状态，根据状态调整立绘

```ts
export interface Character extends Node {
  type: 'character'
  id: string
  name?: string
  /**
   * status of character to adjust tachie
   * @default '' as 'default'
   */
  status?: string
}
```

## 旁白 Narration

```adv
> 我是一段可爱的旁白～
```

每个引用块生成一条旁白。旁白的 `children` 按源码换行分组，保留段落之间的空引用行。实体解码出的换行保留在原来的字符串里。

```adv
> A&#10;
> B&amp;C
> 最后
```

这个例子的三行分别是 `"A\n"`、`"B&C"`、`"最后"`。第一行结尾有一个文本换行，再加上源码换行，播放时 A 和 B 之间会空一行。

::: tip 为什么旁白使用 `>` 引用语法？
使用 Markdown 引用语法可避免旁白正文中出现 `:` / `：` 等字符时被误解析为角色对话。
:::

## 注释 Comment

相比 Fountain 使用 `[[]]` 进行注释，AdvScript 支持使用 `<!-- -->` 来对剧本进行注释。

```adv
<!-- 注释内容 -->
```

## 场景 Scene

使用 `【】` 来包括场景，`，`进行分割。

顺序为，`地点`、`时间`、`内外景(可选)`。

如：

```adv
【门口，夜】
```

解析为：

```json
{
  "type": "scene",
  "place": "门口",
  "time": "夜",
  "inOrOut": ""
}
```

## 选项 Choice

```adv
- [ ] 好的！
- [ ] 抱歉……
```

```json
{
  "type": "choice",
  "options": [
    {
      "text": "好的！"
    },
    {
      "text": "抱歉……"
    }
  ]
}
```

想要执行操作？在选项下缩进 `yaml` 声明式代码块（如 `actions` 或 `variables/set`）：

````adv
- [打开信封](#open)

  ```yaml
  id: open-letter
  actions:
    - type: variables/set
      args:
        key: opened
        value: true
  ```

- [暂时收起](#later)

  ```yaml
  id: skip-letter
  ```
````

想要跳转？在场景或标题行尾用 `{#id}` 声明锚点，选项写成指向它的 Markdown 链接：

```adv
【门口，夜】 {#gate}

@小云
要进去看看吗？

- [推门进去](#hall)
- [去下一章](chapter-2#street)

## 大厅 {#hall}
```

链接目标的完整写法参见[运行时导航与存档](/guide/runtime/navigation-and-saves)。

## 代码块 Code

代码块被用于实现扩展逻辑，更多内容请参见[「代码块」](/guide/advscript/code)。

## 行内富文本、注音与节奏指令（`syntax: 2`）

默认语法版本为 `syntax: 1`，保持历史剧本的纯文本压平行为与程序哈希不变。在章节 Frontmatter 中显式声明 `syntax: 2` 后，可在对话、段落与旁白中启用以下行内表达：

- **标准 Markdown 格式**：`**加粗**`、`*斜体*`、`~~删除线~~` 与 `` `行内代码` ``（行内代码内部不解析花括号指令）；
- **注音／旁注**：`{正文|注音}`，渲染为原生 `<ruby>`，正文与注音均不可为空，注音不超过 `64` 个 UTF-16 代码单元，不以 `{#` 开头（避让锚点与配音行 ID）；
- **语义语气区间**：`{accent:...}`、`{muted:...}`、`{whisper:...}`、`{shout:...}` 与 `{danger:...}`，颜色通过公共 `--adv-text-*` token 定制；
- **节奏点位指令**：`{wait:400}`／`{wait:0.4s}`（`50`–`5000` ms，单节点累计上限 `15000` ms）与 `{speed:slow|normal|fast|instant}`（单节点指令上限 `64` 条，不可生成仅含指令而无正文文本的节点）；
- **转义与透传**：`\{` 与 `&#123;` 保留字面花括号；角色头、标题、选项与词条定义中不解析指令；未匹配已知关键字或合法注音的 `{...}` 原样保留为普通文本。
- **顶层分页线与章节阅读预设**：`syntax: 2` 下，独占一行且前后空行分隔的顶层 `---` 编译为 NVL `page-break`（`syntax: 1` 保持忽略，排除 Setext 标题、`***` 与 `___`）；紧跟 `when` 代码块时会报错 `ADV_RUNTIME_AMBIGUOUS_PAGE_BREAK`。章节 Frontmatter 可同时声明 `reading: nvl` 或完整阅读预设对象，详见[场景演出、立绘、CG 与音频](/guide/runtime/presentation#长文本阅读-nvl-与表面预设)。

```adv
---
title: 冬夜来信
syntax: 2
---

@小云
**欢迎回来**，{星海|せいかい}{wait:400}{speed:fast}一直都在等你。
```
