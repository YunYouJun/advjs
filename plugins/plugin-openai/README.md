# @advjs/plugin-openai

ADV.JS 的可选 OpenAI 集成。作者 TTS 使用独立 Node 入口 `@advjs/plugin-openai/voice`，实现内置 `AdvVoiceSynthesisProvider`，可与 Qwen 或第三方 Provider 一起注册。当前仓库实现不代表 npm 发布已完成。

## 源码接入

使用同一源码版本的共享包、CLI、Editor 与适配器，把下列路径替换为实际目录：

```bash
cd /absolute/path/to/advjs
pnpm install
pnpm build:advjs
pnpm editor:build
pnpm --filter @advjs/plugin-openai build

cd /absolute/path/to/game
pnpm add -D "link:/absolute/path/to/advjs/plugins/plugin-openai"
```

将下方配置合入项目 `adv.config.ts`，准备 JSON 预设后，通过同一源码启动本地 Editor：

```bash
node /absolute/path/to/advjs/packages/advjs/bin/adv.mjs editor /absolute/path/to/game
```

Editor「插件 → 官方插件目录」显示能力和要求，并在点击「检查状态」时复用只读 `doctor`。诊断只确认宿主凭证配置，未验证远端服务、账号权限或额度，因此不显示为合成已就绪；不会为检查调用收费合成 API。

```ts
import { createOpenAiTtsProvider } from '@advjs/plugin-openai/voice'
import { defineAdvConfig } from 'advjs'

export default defineAdvConfig({
  authoring: {
    voice: {
      providers: [createOpenAiTtsProvider()],
      defaultProvider: 'openai-tts',
      presets: { openai: 'authoring/voices/openai.json' },
      defaultPreset: 'openai',
    },
  },
})
```

预设是 `schemaVersion: 1` 的 JSON，包含受支持的 `model` 和 `characters`。人物字段为 `id`、`text`、内置 `voice`，以及可选 `name`、项目内 `card`、`instructions`、`speed`。完整预设、多个 Provider 路由和短句审核见[作者语音指南](../../docs/guide/authoring-voice.md)。

> [!IMPORTANT]
> OpenAI 将于 **2027-01-06** 停用传统 Speech API 模型（`gpt-4o-mini-tts`、`gpt-4o-mini-tts-2025-12-15`、`tts-1`、`tts-1-hd`）。`openai-tts` 已新增 Node 端 **Realtime API**（推荐 `gpt-realtime-2.1-mini`）链路；在完成授权的真实语音验收前，暂保留旧模型并维持现有默认配置，不静默替换音色或参数。

```bash
pnpm --filter @advjs/plugin-openai build
adv voice providers --json
adv voice doctor --provider openai-tts --json
adv voice preview --provider openai-tts --preset openai --list --json
```

导入 `./voice`、诊断和列举都不联网，也不要求密钥。实际合成从进程环境读取 `OPENAI_API_KEY`，或使用可信服务端注入的 `client` / `realtime` 传输。不要把密钥写入预设或玩家配置。

### 遗留导出与脚本盘点

| 入口                                                                                     | 状态         | 说明                                                                                            |
| ---------------------------------------------------------------------------------------- | ------------ | ----------------------------------------------------------------------------------------------- |
| `src/voice.ts`（`@advjs/plugin-openai/voice`）                                           | **规范入口** | 实现 `AdvVoiceSynthesisProvider`（`openai-tts`），同时支持 Realtime API 与过渡期 Speech API     |
| `src/tts.ts`（`createSpeechFromText()`）                                                 | **已标弃用** | 根入口保留的旧版 Speech API 示例函数；2027-01-06 前待完成真机语音验收后随旧链路一并退役         |
| `src/global.ts`（`openai` 单例）                                                         | **遗留保留** | 根入口共享 SDK 单例，供既有直接调用方兼容过渡                                                   |
| `scripts/index.ts`、`scripts/batch.ts`、`scripts/realtime-audio.ts`、`scripts/config.ts` | **开发脚本** | 仅用于仓库本地实验（仍基于 Speech API）；不进入构建产物，将在完成 Realtime 实测切换时迁移或清理 |

## 合成契约

- Provider ID：`openai-tts`。
  - **Realtime API 模型**（推荐迁移目标）：`gpt-realtime-2.1-mini`、`gpt-realtime-2.1`、`gpt-realtime-mini`、`gpt-realtime`、`gpt-realtime-1.5`。
  - **传统 Speech API 模型**（将于 2027-01-06 停用）：`gpt-4o-mini-tts`、`gpt-4o-mini-tts-2025-12-15`、`tts-1`、`tts-1-hd`。
- 只支持内置音色，不开放自定义声音创建／克隆：
  - **Realtime 支持音色**（10 种）：`alloy`、`ash`、`ballad`、`coral`、`echo`、`sage`、`shimmer`、`verse`、`marin`、`cedar`。
  - **仅限传统 Speech API 音色**（3 种）：`fable`、`onyx`、`nova`；在 Realtime 模型下显式报错并提示迁移，不静默替换。
- 文本上限 4096 字；语速范围：**Realtime 为 `0.25–1.5`**（超过 1.5 时显式提示调整语速或改用 `instructions`），传统 Speech API 为 `0.25–4`。`tts-1` 和 `tts-1-hd` 拒绝 `instructions`；Realtime 支持 `instructions`。不支持 seed、reference mode、离线合成。
- Realtime 经 Node WebSocket（`wss://api.openai.com/v1/realtime?model=...`）发送 `session.update` 与 `response.create`，收集 `response.output_audio.delta` 中的 24 kHz、单声道、16 位 PCM，仅在 `response.done`（`status: "completed"`）后封装为 WAV；每份候选不超过 20 MiB。候选携带人物、实际文本、模型、供应商音色、时长、采样率、大小和 SHA-256。
- 独立任务写入 `.advjs/voice/previews/openai/<uuid>/`，不覆盖历史文件；失败、取消、超时、断连或预设变化清理本次部分文件。
- 网络请求传递 `AbortSignal` 并禁用自动重试。未知请求结果可能已计费，取消或文件清理不能撤回云端账单；不提供批量任务恢复或幂等保证。
- 不自动登记资产、选用、绑定台词、转码或上传。构建和播放器不发起合成。

参数来源：[OpenAI Speech API](https://developers.openai.com/api/reference/resources/audio/subresources/speech/methods/create)、[Realtime API](https://developers.openai.com/api/docs/guides/realtime-conversations#working-with-audio-output-from-a-websocket)、[输出格式](https://developers.openai.com/api/docs/guides/text-to-speech#supported-output-formats)。发布包含此合成语音的游戏时，按 [OpenAI 官方指南](https://developers.openai.com/api/docs/guides/text-to-speech)向玩家说明声音由 AI 生成。

## 验证

```bash
pnpm vitest run plugins/plugin-openai/tests/voice.test.ts tests/unit/voice/voice-registry.test.ts
pnpm --filter @advjs/plugin-openai build
```

契约测试注入模拟客户端，不读取真实密钥或调用收费 API。真实账户权限、听感和网络链路需要在作者项目中另行验证。
