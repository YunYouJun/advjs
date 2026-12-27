# AI 项目格式与创作文件

让 AI 新建故事时，交付一个可以检查、试玩、逐句修改的 `adv-md` 项目。让 AI 修改已有故事时，先读 `adv.config.json` 和相关章节，沿用原项目的格式、内容根目录、角色 ID、章节 ID、锚点和已有 `lineId`。

## 文件分工

以下路径以 `root: "./adv"` 为例。交付时列出相对路径和文件内容，修改已有项目时只交付涉及的差异。

| 要改什么               | 写在哪里                                            | 约定                                                   |
| ---------------------- | --------------------------------------------------- | ------------------------------------------------------ |
| 项目识别               | `adv.config.json`                                   | 声明 `format` 和 `root`                                |
| 标题、入口、变量初值   | `adv/settings/game.json`                            | 纯 JSON，多章建议明确 `entryChapterId`                 |
| 对白、选项、条件、结局 | `adv/chapters/*.adv.md`                             | 用 AdvScript 表达可执行剧情，分支用显式目标            |
| 角色、场景             | `adv/characters/*.character.md`、`adv/scenes/*.md`  | 用 frontmatter 保存稳定 ID 与名称，正文补充设定        |
| 图片和音频             | [资源目录](/guide/assets/catalog) `adv/assets.json` | 用逻辑 ID 关联已有素材，缺少素材时先保留文字描述       |
| 世界观、故事大纲、术语 | `adv/world.md`、`adv/outline.md`、`adv/glossary.md` | 供创作和检查使用，分支仍写入章节                       |
| 界面、主题和插件       | 可信宿主的 `adv.config.ts`、`pages/`、`components/` | 单独开发界面时再改，剧情修改不需要写 Vue 或 TypeScript |

默认按路径发现 `chapters/` 中的 `.adv.md`。例如 `start.adv.md` 的章节 ID 是 `start`。已有项目若在 `game.json` 中列出了非空 `chapters`，新增章节还要登记其 `id` 和 `sources`。详见[章节发现与入口](/guide/project-structure#章节发现与入口)。

已有 `format: "flow"` 项目沿用[原生 Flow 章节](/guide/flow-projects) `.chapter.json`。旧 Pominis 的 `index.adv.json` 仅供[历史适配](/ai/#历史-json-适配格式)参考。新建 Markdown 项目无需生成这两种 JSON 剧本，也不用手写编译产物 `RuntimeProgram`。

## 可试玩示例

在空目录中按标签上的路径保存以下六个文件。故事《末班渡船》只有一个角色和一个场景，无需图片、音频、插件或在线模型。示例没有配置背景图，试玩时会看到黑底文字。

::: code-group

```json [adv.config.json]
{
  "format": "adv-md",
  "root": "./adv"
}
```

```json [adv/settings/game.json]
{
  "title": "末班渡船",
  "entryChapterId": "start"
}
```

```md [adv/characters/cheng.character.md]
---
id: cheng
name: 阿澄
---

阿澄是渡口的售票员。每次劝人登船前，她总会先看一眼对岸。
```

```md [adv/scenes/pier.md]
---
id: pier
name: 渡口
---

木栈桥的尽头挂着一盏风灯。
```

````adv [adv/chapters/start.adv.md]
【渡口，黄昏，外景】

@阿澄
这是今天最后一班船。你的票，还要吗？

- [接过船票](arrival#shore)
- [留在渡口](#stay)

## 留在渡口 {#stay}

> 汽笛远去。阿澄从窗口递出另一杯热茶。

```yaml
type: end
text: 灯下的晚茶
```
````

````adv [adv/chapters/arrival.adv.md]
## 抵达对岸 {#shore}

> 船靠岸时，你才发现票背面画着一张回家的地图。

```yaml
type: end
text: 回家的路
```
````

:::

`#stay` 指向本章标题，`arrival#shore` 指向另一章的标题。修改标题文字时保留花括号中的锚点。每条路线用 `type: end` 明确收尾，避免继续执行后面的内容。更多写法见[稳定节点与精确跳转](/guide/runtime/navigation-and-saves#稳定节点与精确跳转)。

## 验证与修改

按[快速开始](/guide/quick-start)安装 CLI 后，在含 `adv.config.json` 的目录执行以下命令。

```bash
adv check --json
adv editor .
```

1. 检查通过后，从开头试玩，确认第一句是阿澄询问船票。即使 `arrival` 排在 `start` 前面，仍从 `start` 开场。
2. 选择「接过船票」，应跨章读到「回家的地图」。重新开始选择「留在渡口」，应在本章读到「另一杯热茶」。两条路线继续点击都会显示 `- END -`。`end` 节点的 `text` 记录结局名称，[默认结束画面](/about/design/game-ui#自定义结束画面)使用主题文案。
3. 在[故事线](/guide/editor/script#从故事线快速编辑)里找到阿澄的对白，点行末的「更多操作 → 复制 AI 上下文」。把以下请求和上下文交给 AI，审阅文件差异后再试玩两条路线。也可以选「快速编辑」自行改写。

> 只修改 `adv/chapters/start.adv.md` 中阿澄的第一句对白，让她听起来更舍不得旅客离开。保留角色、选项、跳转和结局，给出这一处差异。

遇到未知角色或场景时，先核对名称与卡片。遇到未知目标时，检查章节 ID 和 `{#锚点}` 是否存在。不要通过删除分支来消除错误。

## 创作上下文与内容卡

世界观、大纲、术语表和目录摘要可以按需补充。剧本引用场景或角色时，记得提供对应的内容卡。

| 文件             | 位置              | 用途                               | 必需       |
| ---------------- | ----------------- | ---------------------------------- | ---------- |
| `world.md`       | `adv/world.md`    | 世界观设定（基调、规则、美术风格） | 推荐       |
| `outline.md`     | `adv/outline.md`  | 故事大纲（幕/章/分支结构）         | 推荐       |
| `glossary.md`    | `adv/glossary.md` | 术语表（大型项目保持一致性）       | 可选       |
| `README.md`      | 各子目录          | AI 上下文摘要                      | 推荐       |
| `scenes/*.md`    | `adv/scenes/`     | 场景描述文件                       | 按引用提供 |
| `locations/*.md` | `adv/locations/`  | 地点描述文件                       | 可选       |

---

## `world.md` — 世界观圣经

**位置**：`adv/world.md`

整个游戏的基础设定文档，AI 创作时的首要上下文参考。

### 格式

纯 Markdown，推荐包含以下章节（可按需增减）：

```md
# 世界观

## 基本设定

- **时代**：现代日本，202X 年
- **主要地点**：星见市 —— 一座靠海的中型城市
- **基调**：温暖治愈，略带忧伤

## 核心规则

- 每个角色都有一个「星之记忆」—— 一段被封印的关键记忆
- 只有在特定的场景触发条件下，记忆才会解锁

## 美术风格

- **整体风格**：水彩淡雅风
- **色彩基调**：以蓝色和暖黄色为主
- **角色设计**：写实比例，服装注重季节感

## 叙事原则

- 避免过度戏剧化，注重日常生活中的小感动
- 对话应自然流畅，贴合角色性格
- 分支选择不应有明显的「正确答案」
```

### 设计要点

- **无 frontmatter**：纯散文式 Markdown，降低格式门槛
- **章节灵活**：上述章节为推荐结构，创作者可自由增减
- **AI 用途**：AI 创作任何内容前，应先读取此文件了解世界观基调

---

## `outline.md` — 故事大纲

**位置**：`adv/outline.md`

多幕结构的故事骨架，AI 扩写新章节时的结构参考。

### 格式

```md
# 故事大纲

## 故事概要

一句话描述故事核心。

## 结构

### 第一幕：相遇（春）

- **CH01 — 转学第一天**：凯来到新学校，遇见班长艾莉亚
  - 状态：✅ 完成
  - 关键事件：初次见面、班级介绍
  - 分支点：选择加入文学社 / 天文社

- **CH02 — 屋顶的午后**：与艾莉亚在天台的第一次深入对话
  - 状态：📝 草稿
  - 关键事件：发现秘密笔记本
  - 分支点：追问 / 假装没看见

### 第二幕：羁绊（夏）

- **CH03 — 夏日祭**：全员参加夏日祭典
  - 状态：⏳ 待创作

## 结局分支

- **TRUE END**：所有记忆解锁，真相揭晓
- **NORMAL END**：部分记忆解锁，温馨收尾
- **BAD END**：关键选择失误导致记忆封印
```

### 状态标记约定

| 标记 | 含义   |
| ---- | ------ |
| ✅   | 完成   |
| 📝   | 草稿   |
| ⏳   | 待创作 |
| 🔄   | 修改中 |

---

## `glossary.md` — 术语表

**位置**：`adv/glossary.md`（可选）

大型世界观项目使用，确保 AI 创作时术语一致。

### 格式

```md
# 术语表

> 供 AI 创作时参考，确保世界观一致性。

| 术语     | 定义                         | 备注                             |
| -------- | ---------------------------- | -------------------------------- |
| 星之记忆 | 每个角色被封印的关键记忆     | 不要用「星的记忆」或「星辰记忆」 |
| 星见市   | 故事发生的主要城市           | 虚构城市                         |
| 解锁     | 触发条件使封印记忆显现的过程 | 不是「觉醒」也不是「释放」       |
```

### 设计要点

- **备注列**非常重要：明确告诉 AI「不要使用」的变体写法
- `adv check` 未来可基于此文件检查剧本术语一致性

---

## `README.md` — 目录级上下文摘要

**位置**：`adv/chapters/README.md`、`adv/characters/README.md`、`adv/scenes/README.md`

> 每个子目录都放一个 `README.md`，既是 AI 高效扫描的入口（AI 天然优先读取 README），也在 GitHub 上自动渲染方便人类浏览。

### `chapters/README.md`

```md
# 章节总览

> 本文件供 AI 快速了解各章节状态，引擎不会读取此文件。

## 创作进度

| 章节            | 文件              | 状态    | 字数  | 最后更新   |
| --------------- | ----------------- | ------- | ----- | ---------- |
| CH01 转学第一天 | chapter_01.adv.md | ✅ 完成 | ~2000 | 2025-03-15 |
| CH02 屋顶的午后 | chapter_02.adv.md | 📝 草稿 | ~800  | 2025-03-20 |

## 章节关联

- CH01 → CH02：艾莉亚对凯的初始印象影响 CH02 对话选项

## 创作备注

- CH02 的屋顶对话需要参照 aria.character.md 中的性格描述
```

### `characters/README.md`

```md
# 角色总览

> 本文件供 AI 快速了解角色关系，引擎不会读取此文件。

## 主要角色

| 角色   | 文件              | 身份   | 一句话描述                     |
| ------ | ----------------- | ------ | ------------------------------ |
| 艾莉亚 | aria.character.md | 班长   | 外表开朗实则隐藏秘密的银发少女 |
| 凯     | kai.character.md  | 转学生 | 沉默寡言但观察力敏锐           |

## 关系网络

- 艾莉亚 ↔ 凯：班长与转学生
- （可用 Mermaid 图表示复杂关系）

## 角色设计原则

- 每个角色都有「表面性格」和「深层性格」的反差
```

### `scenes/README.md`

```md
# 场景总览

> 本文件供 AI 快速了解可用场景，引擎不会读取此文件。

## 场景列表

| 场景       | 文件              | 关键氛围   | 出现章节   |
| ---------- | ----------------- | ---------- | ---------- |
| 学校天台   | school-rooftop.md | 温暖、感伤 | CH02, CH08 |
| 夏日祭神社 | shrine.md         | 热闹、神秘 | CH03       |
```

### 设计要点

- `README.md` 是纯人工/AI 维护的元信息，**引擎不读取**
- AI 应在创建/修改内容后同步更新对应的 README
- 使用 Markdown 表格便于快速扫描

---

## `scenes/*.md` — 场景描述文件

**位置**：`adv/scenes/`

每个场景一个文件，使用 YAML frontmatter 定义结构化字段。

### 格式

```md
---
id: school-rooftop
name: 学校天台
imagePrompt: >
  Anime style school rooftop at sunset, warm orange light,
  chain-link fence, distant ocean view, watercolor aesthetic
tags:
  - 学校
  - 户外
---

# 学校天台

## 描述

位于教学楼顶层的开放天台，被铁丝网围栏环绕。
傍晚时分可以看到远处的海面在夕阳下闪烁。

## 氛围

- **白天**：安静、空旷
- **傍晚**：温暖、感伤，夕阳余晖
- **夜晚**：清冷、浪漫

## 出现章节

- CH02（屋顶的午后）—— 主要场景
- CH08（告白）—— 关键场景

## 关联音乐

- 日常：渚 (calm_piano_gentle)
- 情感高潮：小さな手のひら (emotional_warm_touching)
```

### Frontmatter 字段

| 字段          | 类型     | 必需 | 说明                                                 |
| ------------- | -------- | ---- | ---------------------------------------------------- |
| `id`          | string   | ✅   | 唯一标识符，用于引擎和 `adv check` 匹配              |
| `name`        | string   | ✅   | 场景显示名称                                         |
| `imagePrompt` | string   | 推荐 | AI 图片生成提示词（对应 `AdvBaseScene.imagePrompt`） |
| `tags`        | string[] | 可选 | 分类标签                                             |
| `type`        | string   | 可选 | 场景类型（对应 `AdvBaseScene.type`）                 |

### 与 `.adv.md` 的关联

场景通过 `【场景名，时间，内外】` 语法在剧本中引用：

```adv
【学校天台，傍晚，外】

> 夕阳的余晖洒在天台上。

@艾莉亚
你来了。
```

`adv check` 会检查 `【学校天台】` 是否能匹配到 `scenes/` 下某个文件的 `id`、`name` 或文件名。

---

## `locations/*.md` — 地点描述文件

**位置**：`adv/locations/`

每个地点一个文件，使用 YAML frontmatter 定义结构化字段。地点是世界观层面的地理实体，用于组织世界地理结构和追踪角色位置。

::: tip 场景 vs 地点
**场景（Scene）** 是叙事中的"镜头"——包含视觉背景（图片/3D模型）和时间标注，在游戏脚本中通过 `【地点，时间，内/外景】` 语法引用，控制运行时的背景切换。

**地点（Location）** 是世界观中的"地方"——包含地理元数据和关联关系，用于 Studio 中组织世界观和追踪 AI 聊天中的角色位置。

一个地点可以对应多个场景（同一地点的不同时间/氛围），两者互补而非替代。
:::

### 格式

```md
---
id: shibuya-cafe
name: 涩谷咖啡厅
type: indoor
tags:
  - 主线
  - 日常
linkedScenes:
  - cafe-morning
  - cafe-evening
linkedCharacters:
  - jane
  - tom
---

位于涩谷中心的温馨咖啡厅，木质装潢搭配暖色灯光。
是简和汤姆的常去之地，也是故事中多个关键对话的发生场所。
```

### Frontmatter 字段

| 字段               | 类型     | 必需 | 说明                                                 |
| ------------------ | -------- | ---- | ---------------------------------------------------- |
| `id`               | string   | ✅   | 唯一标识符                                           |
| `name`             | string   | ✅   | 地点显示名称                                         |
| `type`             | string   | 可选 | 地点类型：`indoor` / `outdoor` / `virtual` / `other` |
| `tags`             | string[] | 可选 | 分类标签                                             |
| `description`      | string   | 可选 | 地点描述（也可写在正文中）                           |
| `linkedScenes`     | string[] | 可选 | 关联场景 ID 列表                                     |
| `linkedCharacters` | string[] | 可选 | 常出现角色 ID 列表                                   |

### 与角色状态追踪的关系

Studio 的 AI 聊天系统会自动从对话中提取角色的当前位置（`AdvCharacterDynamicState.location`），这是一个自由文本字段。`locations/*.md` 提供了预定义的地点目录，未来可用于将角色位置与地点 ID 进行模糊匹配。

---

## AI 读取策略

AI 在不同工作流中应按需加载文件：

### 快速扫描（了解全局上下文）

```text
1. adv/world.md          → 世界观基调
2. adv/outline.md        → 故事结构
3. adv/chapters/README.md → 章节进度
4. adv/characters/README.md → 角色概览
5. adv/scenes/README.md  → 场景清单
6. adv/locations/        → 地点目录（如有）
```

### 深入创作（写具体章节）

读取当前章节、分支来源和目标，再按需查阅相关角色卡、场景、地点和术语表。目录摘要过期时以实际文件为准。

### 一致性检查

运行 `adv check --json` 检查剧本语法、角色和场景引用以及跳转目标，再按[验证与修改](#验证与修改)逐条试玩。

---

## 参考

- [项目结构](/guide/project-structure) — 完整的目录约定
- [AI 优先战略](/ai/ai-first-strategy) — 整体战略设计
- [角色卡片格式](/guide/editor/character) — `.character.md` 的详细格式说明
- [AdvScript 语法](/guide/advscript/syntax) — `.adv.md` 的语法参考
