# AdvScript

基于剧本的可读性 Adv 脚本语言

> 参考 Markdown 与 [Fountain](https://fountain.advjs.org/) 设计

::: tip

- [剧本标记语言 Fountain 中文手册](https://fountain.advjs.org/)：[Fountain](https://fountain.advjs.org) - 好莱坞事实剧本格式之一
- [@advjs/parser](https://github.com/YunYouJun/advjs/tree/main/packages/parser): AdvScript 核心解析器
  - 你可以在 [Playground | ADV.JS Parser](https://parser.advjs.org/) 中实时预览 AdvScript/Markdown 被解析的语法树形态

:::

AdvScript 的语法基于 Markdown，它会被解析器预解析为语法树。

## 约定

- 新文件使用无 BOM 的 `UTF-8` 编码和 `LF` 换行。
- 文件后缀名为 `.adv.md`，例如：`start.adv.md`，`.adv` 使其可被识别为本引擎脚本，`.md` 使其可被普通的 Markdown 编辑器解析并预览。

### 推荐

- 建议使用 [VS Code](https://code.visualstudio.com/) 编辑器

## 换行与源码定位

解析器按物理文件跳过开头的 BOM，把 CRLF 和单独的 CR 转成 LF，再拼接同一章的多个文件。词条文件也遵循这一规则。空格、缩进、行尾的 Markdown 硬换行和正文中的 `U+FEFF` 保持原样。编译不回写源文件。

`@advjs/parser` 的 `mdParseSync`、`mdParse` 和 `parseAst` 返回的节点位置可直接用于原文。行、列从 1 开始，首列跳过 BOM。`offset` 是原始 JavaScript 字符串中从 0 开始的 UTF-16 偏移量，结束位置不包含在范围内。

```ts
import { createMarkdownOffsetMapper, parseAst } from '@advjs/parser'

const source = '\uFEFF@向导\r\n你好🌙\r\n'
const { children } = await parseAst(source)
const { start, end } = children[0].position!
const block = source.slice(start.offset, end.offset) // '@向导\r\n你好🌙'
const offsetAt = createMarkdownOffsetMapper(source)
const firstCharacter = offsetAt(1, 1) // 1
```

对白中的 `break.position` 指向实际换行区间。硬换行还包括行尾空格或反斜杠。实体 `&#10;` 保留在 `text.value` 中，不占用源码行。详见[对白和旁白语法](./syntax#对话-dialog)。

编辑单行或添加配音标记时，按原始区间局部替换，可以保留其他行的 Markdown 格式、BOM 和混合换行。用 `stringifyDialogue(node)` 重新生成整段时，源码统一使用 LF，文本内的换行写为 `&#10;`。此方法保留对白内容、词条标签和配音 ID，原来的加粗标记、实体拼法和硬换行写法可能改变。

浏览器 `textarea` 会把换行折叠成 LF。给它设置选区时，用 `createMarkdownOffsetMapper(textarea.value)` 换算行列。写回磁盘时使用对应版本的原文。编译多章节时，参见[章节缓存和解析器选择](../runtime/embedding#markdown-compiler)与[旧存档换行迁移](../runtime/navigation-and-saves#markdown-save-migration)。
