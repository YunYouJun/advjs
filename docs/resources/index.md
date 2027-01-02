---
description: ADV.JS AI 时代 AVG 创作资源导航，涵盖剧本 Agent、立绘与背景、配音 TTS、音乐音效、VRM 3D、Web 动效及素材合规管理。
---

<script setup>
import AiResourcePipeline from '../.vitepress/theme/components/AiResourcePipeline.vue'
</script>

# 相关资源

本页按 AVG 制作管线整理 ADV.JS 官方接入入口与精选外部工具，覆盖剧本创作、立绘与背景、配音 TTS、音乐音效、VRM 3D、Web 动效和素材合规管理。想了解完整工作流与成品效果，可以先浏览 [AI 创作总览](/ai/)和[案例展示](/resources/showcases)。

<AiResourcePipeline />

## 剧本创作与 Agent 协作 {#script-and-agents}

ADV.JS 以可审阅的 `.adv.md` 剧本和 Markdown 角色卡为事实源。AI 负责辅助起草、扩写、润色与检查，编译为 `RuntimeProgram` 后播放器运行不强制依赖模型。

### ADV.JS 官方接入

- [AI 创作总览](/ai/)：了解 Agent 辅助创作、工具校验与运行时对话的边界。
- [MCP Server](/ai/mcp)：让 Claude Code、Codex、Cursor 等客户端直接读取世界观、角色卡、章节与主题契约，并调用校验工具。
- [Agent Skills](/ai/skills/)：按剧本、主题、调试与审查等任务复用官方工作流。
- [AI 项目格式与创作文件](/ai/formats)：参考 `world.md`、`*.character.md` 与 `.adv.md` 约定，配合 `adv check --json` 自动检查语法和分支。

### 对话模型与编程 Agent

- [Claude / Claude Code](https://claude.ai/)：适合长文本世界观梳理、人物口吻一致性润色，以及在终端中配合 MCP 批量维护章节。
- [ChatGPT / Codex](https://chatgpt.com/)：适合头脑风暴剧情分支、撰写对话草稿，以及通过 Codex CLI 驱动剧本校验和工程改动。
- [Gemini](https://gemini.google.com/)：擅长长上下文设定阅读、多语言本地化审校与图文参考分析。
- [Cursor](https://cursor.com/)：面向代码与剧本同仓协作的编辑器，可直接接入 ADV.JS MCP 和 Skills。
- [DeepSeek](https://chat.deepseek.com/)：在中文对白润色、古风与日常文风调整方面表现稳定，适合快速迭代台词。

## 视觉素材（立绘、背景与 CG） {#visual-assets}

视觉素材既可以由 AI 工作流生成，也可以来自传统开源或商用图库。建议在项目中统一使用逻辑 ID 引用，避免把临时路径写死在剧本里。

### ADV.JS 官方接入

- `@advjs/plugin-runware`：在可信 Node 项目中接入 [Runware](https://runware.ai/docs/en/libraries/javascript) 多模型文生图能力，便于批量生成原型草图与背景候选。
- [资源目录协议](/guide/assets/catalog)：使用 `adv/assets.json` 管理立绘、差分、背景和 CG 的稳定逻辑 ID、哈希与元信息。

### AI 生图与角色一致性工作流

- [ComfyUI](https://www.comfy.org/)：本地可控的节点式工作流，适合固定画风、锁定角色特征并批量制作表情与服装差分。
- [NovelAI](https://novelai.net/image)（收费）：偏向二次元角色立绘与插画创作，适合快速探索人物视觉设定。
- [Scenario](https://www.scenario.com/)：面向游戏开发团队的风格一致资产生成平台，适合维护统一美术风格。
- 原生多模态生图与修图模型：如 ChatGPT、Gemini 图像生成及 FLUX 系列，适合用自然语言迭代构图、调整光影和进行局部表情微调。

### 背景、矢量与经典图库

- [Haikei](https://app.haikei.app/)：在线生成几何、波浪、渐变等 SVG 背景，适合 UI 底图和抽象转场。
- [Free SVG Generator｜fffuel](https://fffuel.co/)：常用 SVG 纹理与装饰生成器合集，含 [bbburst](https://fffuel.co/bbburst/) 等图形效果。
- [Visual Novel Assets｜itch.io](https://itch.io/game-assets/tag-visual-novel)：独立创作者分享的免费与买断制视觉小说立绘、背景及 UI 套件。
- [文字游戏素材｜爱给网](https://www.aigei.com/avg)：中文场景下常用的 AVG 背景、立绘和界面素材站。
- [Galgame 制作常用素材网站汇总（知乎）](https://zhuanlan.zhihu.com/p/394051701)：经典视觉小说素材站整理，适合作为传统图库索引。

## 角色配音与语音 {#voice-and-tts}

在 ADV.JS 中，推荐先为角色建立版本化音色档案，再按稳定台词生成候选并人工试听选用，避免直接将未审核的合成结果带入正式构建。

### ADV.JS 官方接入

- [作者语音模块](/guide/authoring-voice)：内置音色设计、候选试听、逐字时间轴对齐与对白绑定，Editor、Studio 与 CLI 共享同一套协议。
- `@advjs/plugin-qwen-tts`：通过本地 MLX 环境接入 Qwen 语音合成。
- `@advjs/plugin-breeze-tts`：通过本地 Xinference 接入 `Breeze-TTS-2`，支持描述设计与参考音色克隆。
- `@advjs/plugin-openai`（`./voice` 入口）：在可信作者宿主中接入云端 OpenAI TTS。

### 开源本地与云端语音工具

- [Qwen3-TTS](https://github.com/QwenLM/Qwen3-TTS)：开源多语言语音合成与音色设计模型。
- [Breeze-TTS-2](https://huggingface.co/BreezeBlue/Breeze-TTS-2)：偏重中文表现力与情绪控制的开源语音模型。
- [CosyVoice](https://github.com/FunAudioLLM/CosyVoice)：适合中文对话场景的开源语音生成与控制方案。
- [GPT-SoVITS](https://github.com/RVC-Boss/GPT-SoVITS)：社区常用的少样本语音微调与合成工具。
- [Fish Speech / Fish Audio](https://fish.audio/)：提供开源推理与托管服务，支持多语言自然配音。
- [ElevenLabs](https://elevenlabs.io/)：成熟的云端配音平台，适合多语种角色配音与快速原型试听。

::: warning 声音克隆合规提示
使用参考音频进行声音克隆或音色微调前，必须取得配音员或版权方的明确授权，并在项目内留存授权说明与来源记录。
:::

## 音乐与音效 {#music-and-sfx}

背景音乐、主题曲和交互音效都可以在试听确认后绑定到章节或剧情节点。AI 生成音频通常需要检查循环接缝与对白混音比例。

### ADV.JS 官方接入

- [背景音乐与主题曲创作](/guide/authoring-music)：支持创作方案管理、音频导入、试听采用与章节 / Flow 绑定，包含 Suno 创作方案交接回流。
- `@advjs/plugin-google-lyria`：官方 Google Lyria 音乐生成适配器，可在可信 Node 项目中生成待审核 BGM 与主题曲母版。
- [音频指南](/guide/audio)：了解 `bgm`、`sfx`、环境音、静音、暂停恢复与对白 ducking 的运行时规则。

### AI 作曲与音效生成

- [Suno](https://suno.com/)：支持自定义歌词与风格标签生成配乐和主题曲，下载音频后可回流到项目素材库。
- [Google Lyria](https://deepmind.google/models/lyria/)：高质量 AI 音乐生成模型，可通过 `@advjs/plugin-google-lyria` 在本地作者宿主中调用。
- [Udio](https://www.udio.com/)：支持按风格和段落细化编曲，适合制作情绪层次丰富的插曲和片尾曲。
- [ElevenLabs Sound Effects](https://elevenlabs.io/sound-effects)：通过文本描述快速生成环境音、脚步声和界面交互音效。

### 免版税与经典音库

- [WOW Sound](https://wowsound.com/royalty-free-music-for-visual-novel.aspx)：面向视觉小说制作的免版税音乐与音效合集。
- [DOVA-SYNDROME](https://dova-s.jp/)：日系 AVG 与独立游戏常用的免费 BGM 和音效站，使用前请按单曲说明确认署名要求。
- [Freesound](https://freesound.org/)：基于 CC 许可的环境音、拟音与采样库，适合补足场景氛围细节。
- [Kenney Audio](https://kenney.nl/assets/category:Audio)：CC0 开源 UI 点击、提示与常用游戏音效包，可直接用于原型和成品。

## 3D、VRM 与演出动效 {#3d-and-motion}

需要 3D 角色演出或定制交互动效时，可以按需叠加 VRM 模型与前端动画库，无需为普通 2D 作品引入额外运行时体积。

### ADV.JS 官方接入

- [VRM 模型编辑器](/guide/editor/vrm)：预览与调整 3D 角色的表情、动作和视角。
- `@advjs/plugin-three` 与 `@advjs/plugin-babylon`：按需为项目接入 Three.js 或 Babylon.js 3D 场景能力。

### VRM 角色与动作数据

- [VRoid Studio](https://vroid.com/studio)：免费桌面建模工具，适合零基础定制二次元 VRM 角色。
- [VRoid Hub](https://hub.vroid.com/)：查找可测试或按许可使用的社区 VRM 角色模型。
- [Alicia VRM](https://3d.nicovideo.jp/alicia/)：经典的免费测试用 VRM 角色模型。
- [Mixamo](https://www.mixamo.com/)：Adobe 出品，提供免费的 3D 角色自动绑定与动作数据下载。

### Web 动效与前端组件

- [Vue Bits](https://vue-bits.dev/)：Vue 动效与交互组件参考，适合自定义界面和特殊演出段落。
- [GSAP](https://gsap.com/)：成熟的 Web 动画库，适合编排复杂转场、镜头推进与时间轴演出。
- [Iconify](https://iconify.design/)：统一索引的开源图标集，可与 UnoCSS 图标预设配合用于界面按钮和状态标识。

## 素材管理与合规建议 {#assets-and-licensing}

把不同工具产出的文件纳入同一套管理规范，可以减少协作断链和发布遗漏：

- 用 [资源目录协议](/guide/assets/catalog)（`adv/assets.json`）登记逻辑 ID、SHA-256、字节数与生成版本，保持剧本与实际文件解耦。
- 在项目根目录维护 `ASSETS.md`，记录人类可读的素材来源、作者署名、AI 生成工具与使用许可。
- 大体积 PSD、工程文件或无损音频母版，可按[用 YunBox 管理源素材](/guide/assets/yunbox)托管到自己的对象存储。
- 对外部署静态资源与版本化清单时，遵循 [COS 素材发布规范](/guide/assets/cos)。

::: tip 授权检查与资源投稿
公开发布或商业发行前，请核对所用 AI 平台和素材库的最新商用、再分发与署名条款。如果你有长期好用的视觉小说工具或素材站，欢迎到 [ADV.JS GitHub 仓库](https://github.com/YunYouJun/advjs)提交 Issue 或 PR 补充。
:::
