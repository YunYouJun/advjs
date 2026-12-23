# AI

ADV.JS 的 AI 接入包括 Agent 辅助创作、工具校验，以及由宿主实现的运行时 NPC 对话。固定剧本以可审阅的 `.adv.md` 为事实源，编译成统一 `RuntimeProgram` 后运行；AI 创作不要求玩家运行时连接模型。

- 已有 Web 游戏的轻量对白接入与实时模型活动：[Web 游戏 AI 接入](./web-game-integration)。
- 世界观、角色卡、场景与章节文件：[创作格式](./formats)。
- Agent 使用 CLI / MCP：[Skills](./skills/)与 [MCP](./mcp)。
- Editor 叙事地图与 AI 协作边界：[AI-First Editor 与叙事地图架构规格](/specs/2026-12-23-ai-first-editor-and-story-map)。

> 📖 **推荐阅读**：[AI 优先战略](/ai/ai-first-strategy) — ADV.JS 从「编辑器优先」转向「AI 优先」的战略文档，包含 Markdown 世界观体系、AI 创作工作流、工具规划和路线图。

更多的推进正在 [Pominis](https://www.pominis.com/) 中进行。

## 历史 JSON 适配格式

以下内容保留旧 JSON / Pominis 适配约定。新项目遵循[项目结构](/guide/project-structure)与当前 Markdown 编译协议，不把旧 `index.adv.json` 格式作为轻量 Runtime 的输入，也不将生成 JSON 视为绕过编译验证的途径。

::: details 展开旧 JSON / Pominis 适配约定（已弃用）

> 一个 Demo 示例：<https://editor.advjs.org/play?gameId=the-lord-of-the-rings&adapter=pominis>

若打包为文件夹，文件夹名默认为`游戏 ID`。

### `adv.config.json`

> 游戏配置文件

当前 `adv.config.json` 声明内容根与项目格式，不等同于可执行的 `adv.config.ts`。可移植游戏设置位于 `adv/settings/game.json`；旧适配数据应先迁移到当前项目结构。

可参见 [AdvConfig](/api/@advjs/types/interfaces/AdvConfig)。

### `index.adv.json`

> 由 AI 生成的主要剧本文件。

游戏入口文件，定义了游戏的起始节点。

可在 Flow 编辑器格式与 AI 剧本格式中互相转换。
为了节约 token，AI 剧本格式是 Flow 编辑器格式的特殊简化版。

类型参见 [VSNode | Pominis](/api/plugins/plugin-pominis/src/interfaces/VSNode)。

其中主要包括：基础的节点 ID、场景描述、会话内容等。

### 资源目录结构

为了便于映射 CDN 资源，我们约定游戏中图片、音频等资源默认的目录结构。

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

除了游戏专属的背景音乐外，我们还也计划支持公共背景音乐列表。

不同游戏可以使用公共版权的背景音乐作为曲库，包含音乐类型及其对应音乐名称/简介。

公共背景音乐列表可以 CDN 链接/JSON 形式配置在 `adv.config.json` 中，它的路径不依赖于游戏路径，可在多个游戏中复用曲库。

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
