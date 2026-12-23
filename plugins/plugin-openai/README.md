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

Editor「插件 → 官方插件目录」显示能力和要求，并在点击「检查状态」时复用只读 `doctor`。诊断只检查运行环境，不读取密钥，未验证远端服务、账号权限或额度，因此不显示为合成已就绪；不会为检查调用收费合成 API。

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
> `openai-tts` 现在仅使用 Node Realtime WebSocket。旧 Speech API 的四个模型已从插件移除，详见 [OpenAI 迁移说明](https://developers.openai.com/api/docs/guides/text-to-speech)。请手动把预设模型改为 `gpt-realtime-2.1-mini`，重选不支持的音色并核对语速。旧文件不会自动转换或删除。

```bash
pnpm --filter @advjs/plugin-openai build
adv voice providers --json
adv voice doctor --provider openai-tts --json
adv voice preview --provider openai-tts --preset openai --list --json
```

包根入口与 `./voice` 均导出 `createOpenAiTtsProvider()`。导入、诊断和列举不访问网络或密钥。实际生成使用可信宿主的 `OPENAI_API_KEY`，可通过 `OPENAI_BASE_URL` 指定可信 API 根路径。注入 `realtime` 时，传输自行管理凭证。旧版 `client` 注入、`openai` 单例、`createSpeechFromText()` 及实验脚本已移除。旧调用方请使用上面的 CLI 工作流。

## 合成契约

- Provider ID 保持 `openai-tts`。支持 `gpt-realtime-2.1-mini`、`gpt-realtime-2.1`、`gpt-realtime-mini`、`gpt-realtime`、`gpt-realtime-1.5`。
- 内置音色为 `alloy`、`ash`、`ballad`、`coral`、`echo`、`sage`、`shimmer`、`verse`、`marin`、`cedar`。旧预设中的 `fable`、`onyx`、`nova` 必须手动替换，不支持声音创建与克隆。
- 语速为 `0.25–1.5`，台词和可选风格指令各限 4096 字。不支持 seed、reference mode 或离线合成。
- Realtime 经 Node WebSocket（`wss://api.openai.com/v1/realtime?model=...`）发送 `session.update` 与 `response.create`，收集 `response.output_audio.delta` 中的 24 kHz、单声道、16 位 PCM，仅在 `response.done`（`status: "completed"`）后封装为 WAV；每份候选不超过 20 MiB。候选携带人物、实际文本、模型、供应商音色、时长、采样率、大小和 SHA-256。
- 独立任务写入 `.advjs/voice/previews/openai/<uuid>/`，不覆盖历史文件；失败、取消、超时、断连或预设变化清理本次部分文件。
- 取消时尝试停止正在生成的响应并关闭连接。默认连接和音频等待超时为 60 秒，不自动重试。未知请求结果可能已计费，取消或文件清理不能撤回云端账单；不提供批量任务恢复或幂等保证。
- 不自动登记资产、选用、绑定台词、转码或上传。构建和播放器不发起合成。

参数来源：[Realtime 参数](https://developers.openai.com/api/reference/resources/realtime/client-events)、[Realtime API](https://developers.openai.com/api/docs/guides/realtime-conversations#working-with-audio-output-from-a-websocket)、[输出格式](https://developers.openai.com/api/docs/guides/text-to-speech#supported-output-formats)。发布包含此合成语音的游戏时，按 [OpenAI 官方指南](https://developers.openai.com/api/docs/guides/text-to-speech)向玩家说明声音由 AI 生成。

## 验证

```bash
pnpm vitest run plugins/plugin-openai/tests/voice.test.ts tests/unit/voice/voice-registry.test.ts
pnpm --filter @advjs/plugin-openai build
```

契约测试使用模拟传输与本机 WebSocket 服务，不读取真实密钥或调用收费 API。真实账户权限、听感和网络链路需要在作者项目中另行验证。
