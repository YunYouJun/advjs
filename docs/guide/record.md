# 录制与导出视频

使用 [`adv export`](/guide/cli#adv-export) <FeatureStatus id="video-export" /> 可按指定路线自动播放游戏，导出带声音的 WebM 视频及配套后期素材。完整参数、示例路线与限制见 [CLI 文档：adv export](/guide/cli#adv-export)，实测证据见[有声视频导出验收](/reports/video-export)。

## 导出模式

| 场景                | 关键参数                                 | 说明                                                                                                    |
| ------------------- | ---------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| 实时有声录制        | 默认（`--mode realtime`）                | 在 Chromium 标签页内实时采集 VP9 + Opus，适合快速预览整条路线                                           |
| 离线恒定帧率（CFR） | `--mode frames --fps 30`                 | 通过 CDP 逐帧采样 PNG 并经 FFmpeg 编码为 CFR WebM，减少机器负载波动影响                                 |
| 确定性演出对齐      | `--mode frames --timeline deterministic` | 使用虚拟时钟与 Web Animations 步进，确保短闪光、震屏等演出不掉帧（不可与 `--stems` 或 `--record` 混用） |
| 独立分轨音频        | `--stems <dir>`                          | 同步导出 `music.webm`、`ambience.webm`、`voice.webm`、`sfx.webm`、`ui.webm` 与 `stems.json` 清单        |
| 执行记录与离线后期  | `--record <path>` / `adv export post`    | 保存完整 `trace`、`timeline` 与无选择器 `replayRoute`，可离线生成字幕、章节与剪辑标记                   |
| 批量多路线导出      | `--routes <manifest.json>`               | 按清单依次导出多条分支路线及其同名配套产物（与 `--route` 互斥）                                         |

## 字幕、章节与剪辑工程标记

`adv export`（实时时间线）与离线的 `adv export post --record <path>` 均支持直接输出后期工具可用的配套文件：

- **字幕**：`--srt`（SubRip）与 `--ass`（带角色样式的 ASS）；
- **章节标记**：`--chapters`（`.txt` 适配 YouTube / Bilibili，`.ffmetadata` / `.ffmeta` 适配 FFmpeg）；
- **剪辑时间线**：`--edl`（CMX 3600，兼容 DaVinci Resolve / Premiere）与 `--fcpxml`（FCPXML 1.10）。

## OBS Studio（可选）

> 计划提供脚本借助 [obs-websocket-js](https://www.npmjs.com/package/obs-websocket-js)，操作 OBS Studio 录制视频。

- 下载 [OBS Studio](https://obsproject.com/)
- 安装 [obs-websocket](https://obsproject.com/forum/resources/obs-websocket-remote-control-obs-studio-from-websockets.466/)
