# 有声视频导出验收

2026-12-24 在 macOS 上验证 [#8](https://github.com/YunYouJun/advjs/issues/8)。使用 Node 26.13.1、pnpm 12.12.1、Playwright 1.64.0 的完整 Chromium 和 FFmpeg 9.0.2。录屏、抽帧和校准产物保存在本地，未纳入 Git。

## 播放与采集边界

- `useAdvAuto` 已能等待打印、分页和语音结束，在分支、活动及结束处停止。命令只在播放态重新启用自动模式。跳过模式会停止语音，录制不使用它。
- 旧命令访问固定线上演示，循环截图，无法验证剧情结束和音轨。新命令把路线驱动、标签页采集与媒体封装分开，按项目解析可选的 Playwright。Core 和普通玩家不增加依赖。
- 浏览器音频后端将音乐、环境、配音、音效和 UI 经总线混到主输出。录制最终标签页声音。初次试录虽有 Opus 轨，峰值却为 −91 dBFS，移除 Playwright 默认的 Chromium 静音参数后恢复。运行时音频错误和整段近乎静音均会使导出失败。
- OBS 插件会创建并切换场景，按时长录制，正常停止后还在 finally 中再次调用 StopRecord。未连接 OBS 或改变用户场景。此次也未调用收费配音服务。
- 架构评审后采纳了分层、章节校验、限时、分片积压上限、重新封装和实测同步。当前 Chromium 可直接采集本标签页，因此没有引入持久化浏览器扩展、虚拟声卡或本地上传服务器。每半秒通过 Playwright 传输一个编码分片，积压超过八片即中止。浏览器版本和负载仍会影响录制。
- [#23](https://github.com/YunYouJun/advjs/issues/23) 可复用路线驱动和采集得到的 MediaStream。本轮没有实现精灵编辑、离线逐帧渲染、后处理、独立音轨或 WebRTC 传输。

## 《仓鼠》实录

按 [CLI 指南](../guide/cli.md#adv-export) 启动开发服务器，读取实际远程美术和 BGM。另试 `pnpm -C demo/hamster build` 时项目编译报告 `ADV_RUNTIME_NO_CHAPTERS`，此次没有使用该生产构建，也没有修改项目编译器。

| 本地证据                           | 参数与结果                                                                                                                                                              |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `hamster.webm`                     | 1920×1080，延迟 750 ms，音频偏移 −95 ms。512.598 s，15368 帧，29.98 fps，最大帧间隔 133 ms，48 kHz 立体声，平均 −13.1、峰值 −1.9 dBFS。轨道结束相差 76 ms，音频较早结束 |
| `hamster-test.webm`                | 1280×720，延迟 250 ms，399.068 s，11963 帧，29.98 fps，峰值 −1.9 dBFS。早期对照录制保留了开发工具按钮，未加时间偏移                                                     |
| `alternative.webm`                 | 1280×720，延迟 250 ms，42.856 s，1250 帧，峰值 −1.9 dBFS，按指定路线停在第三章                                                                                          |
| `star-map.mp4`、`civilization.mp4` | 从 1080p 版第 88 秒和第 262 秒各截取 16 秒，方便查看活动操作                                                                                                            |

两次完整主线均按 `demo/hamster/export.json` 执行 19 步，经过 16 章。星图通过界面填写旋转 0、缩放 1 后确认。文明初始化填写“仓人文明档案”，选择记忆和等级 2，执行初始化。检查终点为 `dim-stars/end`、状态 `ended`。独立浏览器回归还断言了 `starMatched`、`civilizationLevel`、结局 `starlight-echo`、8 张 CG 和回声演算入口。回归用例加速推进剧情，与实时录制分开。

另一条路线选择 `record-reaction` 和 `reveal-gently`。重复运行检查第三章的好奇、共情和控制分别为 1、1、0。另用直接进入 `#/game` 的方式验证音频解锁和第三章停止。原作两组选项会回到共同剧情，变量差异不会保证后续画面不同。

使用 ffprobe 读取每个包的 PTS 和轨道时长，用 FFmpeg 完整解码，检查持续黑场、静止、静音和峰值。720p 音视频轨结束相差 16 ms。静止检测在约 176 s 和 387 s 报告了 4.2 s 和 3.8 s 的低变化区间，抽帧对应医院旁白和星空 CG。VFR 下静态帧保持不等于丢失音频。轨道长度接近也不能证明同步。

```bash
ffprobe -v error -show_streams -show_format -of json hamster.webm
ffprobe -v error -select_streams v -show_entries packet=pts_time -of csv=p=0 hamster.webm
ffmpeg -xerror -nostats -i hamster.webm \
  -vf 'scale=160:-2,blackdetect=d=1,freezedetect=n=-55dB:d=3' \
  -af 'silencedetect=n=-60dB:d=2,volumedetect' -f null -
```

## 同步校准

在独立的《仓鼠》分支复测中，每 5 秒在同一个动画帧内显示白块并播放 11 kHz 提示音，持续 240 ms。裁取左上 64×64 像素检测闪光，用 80 Hz 带宽的带通滤波器隔离提示音。按本机校准值将音频提前 95 ms 后，8 个标记的声音比画面早 16.3 至 35.0 ms。标记是测试注入信号，交付视频没有叠加。原作实录使用 BGM，未验证真人对白口型或真实 OpenAI 配音。

可在仓库根目录运行 `python3 -m http.server 3459 --bind 127.0.0.1 --directory tests/fixtures/video-export`，用另一个终端执行下列命令。校准页模拟运行时状态，画面、声音、编码和封装走真实浏览器链路。

```bash
pnpm exec adv export --url 'http://127.0.0.1:3459/?long' --start button \
  --width 1280 --height 720 --output evidence/sync.webm
ffmpeg -nostats -i evidence/sync.webm -vf 'scale=16:16,blackdetect=d=0.1' \
  -af 'silencedetect=n=-40dB:d=0.1' -f null -
```

将每个闪光的 `black_end` 与对应的 `silence_end` 配对，排除文件结束事件。十分钟测试每分钟打板一次，共 11 次。未经校正的声音落后 93.6 至 114.7 ms，首尾差 21.1 ms。默认偏移为 0，其他机器需重新测量。短版三次打板在 1080p、−95 ms 下测得 −8.8、−4.4、−3.1 ms。

## 失败路径与回归

- 把查询改为 `?silent` 或 `?black`，正常采集到轨道但没有有效内容，均返回 1。总超时设为 1 秒、提供未消费路线、向录制进程发送 SIGINT 均非零退出，未留下对应成片和临时目录。
- 本地运行 CLI 契约、JSON 输出、视频路线、自动播放、旁白、打印与音频单元测试，共 63 个文件 617 项通过。Chromium 运行 `hamster.spec.ts` 和 `audio-runtime.spec.ts` 共 12 项通过，包含实际混音、压低音乐与环境声、语音自然结束和恢复音量。音频用例使用测试素材。

## 2026-12-25 离线逐帧 CFR 与独立分轨音频导出（#163）

围绕 [#23](https://github.com/YunYouJun/advjs/issues/23) 拆出的子任务 [#163](https://github.com/YunYouJun/advjs/issues/163) 已在 `adv export` 落地以下可选能力（保持默认 `--mode realtime` 完全兼容，不向 `@advjs/core` 引入 DOM 依赖）：

- **浏览器总线独立分流**：`packages/client/audio/browser.ts` 的 `createBrowserAudioBackend()` 新增 `createBusCapture(bus)`，将指定音频总线（`music`、`ambience`、`voice`、`sfx`、`ui`）的 `GainNode` 接到独立的 `MediaStreamDestination` 并在 `dispose()` 时断开，不改变主输出路由；`useAdvAudio` 透出同名可选方法。
- **独立分轨导出（`--stems <dir>`）**：`startStemCapture` 同步录制五条总线的 Opus WebM 分轨；`finalizeStems` 重封装有效轨道并为静音或空总线生成对齐的静音 Opus 轨道，计算 `peakDb`、`silent`、`bytes`、`sha256` 后写出 `stems.json` 清单。
- **离线逐帧恒定帧率导出（`--mode frames --fps <1-60>`，可选 `--keep-frames`）**：`startFrameCapture` 通过 CDP `Page.captureScreenshot`（`fromSurface: true`）按目标帧率采样 PNG 序列；`finalizeFrameVideo` 由 FFmpeg `-fps_mode cfr` 编码 VP9 WebM，若同时指定 `--stems` 则以 `amix=normalize=0` 混入活跃分轨作为主音轨。
- **原子发布与回滚**：`publishExportArtifacts` 将视频、`record.json`、分轨目录及可选 PNG 序列统一纳入独占创建与 inode 校验回滚。

### 验证结果

- `pnpm --filter advjs build`、`pnpm typecheck` 与定向 `pnpm eslint` 全部通过（`0` 错误）。
- `tests/unit/audio/browser-stem-capture.test.ts`：`1/1` 通过。
- `tests/unit/cli/video-export.test.ts`：`7/7` 通过；`tests/unit/cli/cli-contracts.test.ts`：`7/7` 通过。
- `tests/unit/cli/video-export-cfr-stems.test.ts`：`5/5` 通过（含真实 FFmpeg 分轨重封装与静音填充、CFR VP9 + Opus 混流 `ffprobe` 校验、原子发布冲突回滚，以及真实 Chromium `adv export --mode frames --fps 5 --stems` 端到端隔离验证：`vp9` `5/1` CFR + `opus` 音轨，`music` 与 `voice` 为 `silent: false`，`ambience` / `sfx` / `ui` 为 `silent: true`）。

### 边界说明

- 本轮端到端 Chromium 实测使用本地合成 Web Audio 正弦波与测试页面，未涉及真实《仓鼠》长时长逐帧压测或真人对白口型核对。精灵立绘编辑、图像后处理与 WebRTC 传输继续留在 [#23](https://github.com/YunYouJun/advjs/issues/23) 跟踪。

## 2026-12-25 确定性演出时间轴与 CFR 帧时序对齐（#168）

针对 `#163` 遗留的高负载下实时采样压缩时长与短闪光遗漏风险，新增 `packages/advjs/node/cli/video/timeline.ts` 与 `--timeline <realtime|deterministic>` 选项：

- **时间戳 CFR 对齐（`--mode frames --timeline realtime`，默认）**：`startFrameCapture` 记录每帧单调 `elapsedMs` 并写出 `frames.ffconcat` 与 `timeline.json`，FFmpeg 使用 `-f concat -safe 0 -i frames.ffconcat -vf fps=<fps> -fps_mode cfr -frames:v <emittedSlots>` 按真实时长保持帧间隔，高负载下保持前一帧而不压缩总时长，确保与 `--stems` 严格对齐。
- **确定性虚拟时钟（`--mode frames --timeline deterministic`）**：在页面加载前注入 `DETERMINISTIC_CLOCK_INIT_SCRIPT`（接管 `Date.now`、`performance.now`、`setTimeout`/`setInterval`、`requestAnimationFrame`，提供 `onFreeze` 切换钩子，并通过 `document.getAnimations()` 暂停/精确寻址 CSS 动画），严格按 `1000 / fps` 步进并逐帧截取 PNG，确保短促演出（如 100 ms 闪光）在任意机器负载下都不会丢失。`createBrowserAudioBackend` 同步将语音播放的 `currentTime` 与 `ended` 绑定到 `__advDeterministicClock`，且导出器等待 `status === 'loading'` 的语音轨就绪后再推进，保证带配音路线在不同采集速度下保持一致帧数。明确拒绝 `--timeline deterministic --stems` 与 `--record` 组合以免产生失步音频或缺失录制记录。
