# AI

ADV.JS 的 AI 接入包括 Agent 辅助创作、工具校验，以及由宿主实现的运行时 NPC 对话。固定剧本以可审阅的 `.adv.md` 为事实源，编译成统一 `RuntimeProgram` 后运行；AI 创作不要求玩家运行时连接模型。

- 已有 Web 游戏的轻量对白接入与实时模型活动：[Web 游戏 AI 接入](./web-game-integration)。
- 新建或修改故事请从 [AI 项目格式与创作文件](./formats) 开始。可以直接复制[双结局示例](./formats#可试玩示例)，用 `adv check --json` 检查，再用 `adv editor .` 试玩。
- Agent 使用 CLI / MCP：[Skills](./skills/)与 [MCP](./mcp)。
- Editor 叙事地图与 AI 协作边界：[AI-First Editor 与叙事地图架构规格](/specs/2026-12-23-ai-first-editor-and-story-map)。

> 📖 **推荐阅读**：[AI 优先战略](/ai/ai-first-strategy) — ADV.JS 从「编辑器优先」转向「AI 优先」的战略文档，包含 Markdown 世界观体系、AI 创作工作流、工具规划和路线图。

更多的推进正在 [Pominis](https://www.pominis.com/) 中进行。

## 试玩实时生成的选项

在[首页试玩区](/#script)选择「末班电车」。普通模式可以直接玩预写的故事。想让下一站随你的选择变化，可以按下面的步骤试一次。

1. 点「AI 模式」，在「无尽列车」里选择服务商和模型。自定义服务需要支持浏览器访问和流式响应。确认服务地址后再填写密钥，使用自己的服务时可能产生费用。
2. 点「测试并发车」。到达第一个选择点后，选「坐到下一站看看」。左侧剧本会逐步显示下一站的内容，编译通过后才能在舞台上继续选。
3. 选择新生成的第二项，下一轮会带上这次行动。点「下车」查看经过的站点和沿途记忆。想自己输入行动，可以切换到「人生模拟器」。

连接中断时可重试。生成的剧本无法编译时，系统会请求一次修正，仍不通过则使用备用段落。切换故事会取消尚未完成的请求。

开发时可用本地模拟服务复验，无需模型密钥。先运行 `pnpm docs:build`，再运行 `pnpm exec playwright test --config tests/fixtures/home-ai/playwright.config.ts --workers=1`。测试在本机回放分段响应，覆盖中英文选项、分支记忆、自由输入与中断恢复。

## 历史 JSON 适配格式

以下内容只用于识别旧 JSON / Pominis 数据。迁移时把剧情写入 [Markdown 章节](./formats)，将可移植设置移到 `adv/settings/game.json`，按[资源目录](/guide/assets/catalog)登记素材。原生 [Flow 文件项目](/guide/flow-projects)有独立的 `.chapter.json` 协议。

::: details 展开旧 JSON / Pominis 适配约定（已弃用）

> 一个 Demo 示例：<https://editor.advjs.org/play?gameId=the-lord-of-the-rings&adapter=pominis>

若打包为文件夹，文件夹名默认为`游戏 ID`。

### `adv.config.json`

> 游戏配置文件

当前 `adv.config.json` 声明内容根与项目格式，不等同于可执行的 `adv.config.ts`。可移植游戏设置位于 `adv/settings/game.json`；旧适配数据应先迁移到当前项目结构。

可参见 [AdvConfig](/api/@advjs/types/interfaces/AdvConfig)。

### 旧版 `index.adv.json`

旧 Pominis 适配器用这个文件指定起始节点，并保存节点 ID、场景描述和会话内容。当时的 AI 剧本格式是旧编辑器节点数据的简化形式。识别历史数据时可参考 [VSNode | Pominis](/api/plugins/plugin-pominis/src/interfaces/VSNode)。

### 资源目录结构

以下目录用于识别旧 CDN 路径。迁移时请将素材登记到当前项目的资源目录中。

- `nodes/`: 节点文件夹
  - `<节点 ID>/`: 节点 ID 文件夹
    - `default.png`: 默认的节点背景图
- `characters/`: 角色文件夹
  - `<角色 ID>/`: 角色 ID 文件夹
    - `avatar.png`: 角色头像
    - `tachie.png`: 角色全身立绘
- `audios/`: 音频文件夹
  - `bgms/`: 背景音乐文件夹
    - `<音乐名称>.mp3`: 背景音乐音频文件
  - `voices/`: 角色语音文件夹
    - `<角色 ID>/`: 角色 ID 文件夹
      - `<音频名称>.mp3`: 角色语音音频文件
  - `sfx/`: 音效文件夹
    - `<音效名称>.mp3`: 音效音频文件

例如：

小云的 ID 为 `XiaoYun`，此时头像 CDN 链接为 `CDN 前缀` + `游戏 ID` + `/characters/XiaoYun/avatar.png`

### 公共背景音乐列表

早期 Pominis 方案允许多个游戏共用一份曲库，在旧配置中指定 CDN 链接或 JSON。下面保留曲库元数据的例子。当前项目播放和停止 BGM 的写法见[音频指南](/guide/audio)。

```ts
export interface PominisBgmLibrary {
  [key: string]: AdvMusic | AdvMusic[]
}
```

文件夹结构如下：

- `bgms/`: 背景音乐文件夹
  - `bgm-library.json`: 曲库列表 JSON 文件
  - `library/`: 曲库文件夹
    - `<音乐名称>.mp3`: 音乐文件

---

- 此时曲库 CDN 链接为：`CDN 前缀` + `bgms` + `/bgm-library.json`。
  - `https://cos.advjs.yunle.fun/bgms/bgm-library.json`
- 音乐 CDN 链接为：`CDN 前缀` + `bgms` + `/library/` + `<音乐名称>.mp3`。
  - `https://cos.advjs.yunle.fun/bgms/library/渚～坂の下の別れ.mp3`

如：

```json
{
  "daily_calm_piano_gentle": {
    "name": "渚",
    "description": "A very classic daily life theme. Slow, gentle piano melody with warmth and a subtle touch of melancholy. Perfect for peaceful school scenes, casual chats, quiet afternoons, or introducing the character Nagisa. Creates a comforting, serene atmosphere."
  },
  "daily_upbeat_piano_cheerful": {
    "name": "日々の遑",
    "description": "A more cheerful and upbeat daily life theme than 'Nagisa'. Faster tempo, lively piano melody with light percussion. Suitable for energetic mornings, school breaks, lighthearted club activities. Conveys sunshine and carefree feelings."
  },
  "calm_piano_pure_gentle": {
    "name": "約束",
    "description": "A gentle, pure piano piece with a sense of wintery clarity. Simple, touching melody suitable for quiet, warm moments between two people, a character's inner peace, or as a prelude to slightly melancholic memories. Creates a pure, tranquil atmosphere."
  },
  "emotional_warm_touching_piano_strings": {
    "name": "小さな手のひら",
    "description": "An extremely touching and warm melody, usually featuring piano and strings. Expresses deep familial love, romance, or friendship, filled with healing and redemption. Use for highly emotional heartwarming moments, relationship breakthroughs, successful confessions, or reunions."
  }
}
```

:::

## `@advjs/ai`

`@advjs/ai` 是一个 NPM 包。

其中包含 AI 相关的内容。

- `examples`: AI 相关的生成示例。
- `prompts`: 生成剧本、图片等所需提示词。
- `scripts`: 用于生成 AI 相关内容的脚本。
- `src/types`
  - `types`: 期望 AI 生成配置的类型定义。
  - `workflow`: 工作流脚本
