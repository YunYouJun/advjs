# 语法

参考 Fountain 的语法扩展，针对中文与文字冒险游戏进行更多语法定义。

::: tip

剧本文件基于 Markdown 编写，因此可使用 `adv.md` 作为后缀。

Front Matter 用户配置剧本文件内容。

用户可以在 `adv.config.ts` 中配置游戏。

- 每个游戏剧本应当有且仅有一个主入口文件，可在入口文件中配置其由那些子剧本组成。

:::

`@advjs/parser` 将根据对应语法解析为语法树中的节点。

```ts
export type Child = Unknown | Paragraph | Narration | Character | Words | Text | SceneInfo | Dialog | Choice | Code
```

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

想要执行操作？

````adv
- [ ] 好的！

  ```ts
  $adv.$nav.next()
  ```

- [ ] 抱歉……

  ```ts
  // ...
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
