# CLI

`advjs` 提供了 `adv` 命令行工具，用于开发、构建、导出和互动播放 ADV.JS 项目。

## 安装

```bash
# 全局安装
pnpm add -g advjs

# 或在项目中使用
pnpm add advjs
```

## 命令总览

```bash
adv [command] [options]
```

| 命令              | 说明                                                           |
| ----------------- | -------------------------------------------------------------- |
| `adv` / `adv dev` | 启动本地开发服务器（默认命令）                                 |
| `adv init`        | 从模板初始化新项目                                             |
| `adv build`       | 构建可托管的 SPA                                               |
| `adv export`      | 导出为视频                                                     |
| `adv review`      | 关键帧视觉自审                                                 |
| `adv assets`      | 资源拉取校验与 AI 图片候选审阅（[资源目录](./assets/catalog)） |
| `adv config`      | 合并配置到单个 JSON 文件                                       |
| `adv play`        | 互动叙事播放（含存档 / 回退）                                  |
| `adv check`       | 验证剧本 / 角色 / 场景（可自动修复）                           |
| `adv context`     | 导出项目上下文供 AI 使用                                       |
| `adv debug`       | 分支图 / 覆盖率分析                                            |

其中 `adv play`、`adv check`、`adv context`、`adv debug` 主要面向 AI Agent 协作（[Work with AI](/ai/skills/)），同时也可供人工使用。

全局选项：

| 选项            | 说明                       |
| --------------- | -------------------------- |
| `-t, --theme`   | 覆盖主题                   |
| `--lang`        | 语言（支持 `en`、`zh-CN`） |
| `-v, --version` | 显示版本号                 |
| `-h, --help`    | 显示帮助信息               |

## `adv init`

从内置模板初始化一个新的 ADV.JS 项目。

```bash
adv init [dir] [options]
```

### 选项

| 选项         | 默认值    | 说明                                                                                        |
| ------------ | --------- | ------------------------------------------------------------------------------------------- |
| `--name`     | -         | 项目名称（替换模板中的 `{{projectName}}` 占位符）                                           |
| `--force`    | `false`   | 覆盖已存在的文件                                                                            |
| `--template` | `default` | 模板类型：`default`（校园恋爱）/ `galgame`（含好感度路线的恋爱游戏）/ `mystery`（悬疑推理） |

### 模板

| 模板      | 内容                                                                                                                                  |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `default` | 校园恋爱骨架：单女主 + 「星之记忆」设定                                                                                               |
| `galgame` | 美少女恋爱游戏：多女主 + 好感度系统 + 路线分歧，角色卡使用 `attributes.template: galgame`（生日/血型/好感度等）                       |
| `mystery` | 悬疑推理模板：三幕结构（序幕 / 取证 / 指认）+ `attributes.template: mystery` 嫌疑人档案（秘密/动机/不在场证明/线索/干扰项）与线索闭环 |

当项目使用 `attributes.template: mystery` 或声明了 `clue_*` / `clues` 变量时，`adv check` 会自动执行线索闭环静态分析：校验推理条件引用的线索是否可获取、声明的线索是否实际发放、已发放线索是否参与推理或标为 `redHerrings`，以及秘密字段是否误设 `ai.visibility: public`。

### 示例

```bash
# 在当前目录初始化（默认模板）
adv init

# 初始化到指定目录并命名
adv init my-game --name "我的游戏"

# 使用 galgame 模板
adv init my-galgame --template galgame --name "樱丘之恋"

# 使用 mystery 悬疑推理模板
adv init my-mystery --template mystery --name "雨夜钟楼"
```

## `adv dev`

启动本地开发服务器，支持热重载。这是默认命令，直接运行 `adv` 即可。

```bash
adv [entry] [options]
adv dev [entry] [options]
```

### 选项

| 选项          | 默认值  | 说明                                             |
| ------------- | ------- | ------------------------------------------------ |
| `-p, --port`  | `3333`  | 服务器端口（自动查找可用端口）                   |
| `-o, --open`  | `false` | 自动在浏览器中打开                               |
| `--remote`    | `true`  | 监听公共主机并启用远程控制                       |
| `--log`       | `warn`  | 日志级别（`error` / `warn` / `info` / `silent`） |
| `-t, --theme` | -       | 覆盖主题                                         |

### 快捷键

开发服务器运行中可使用以下快捷键：

| 快捷键   | 说明                 |
| -------- | -------------------- |
| `r`      | 重启服务器           |
| `o`      | 在浏览器中打开       |
| `e`      | 编辑 `adv.config.ts` |
| `Ctrl+C` | 退出                 |

### 示例

```bash
# 启动开发服务器
adv

# 指定端口
adv --port 8080

# 自动打开浏览器
adv -o

# 指定日志级别
adv --log info
```

## `adv build`

构建生产环境的 SPA（单页应用）。

```bash
adv build [entry] [options]
```

### 选项

| 选项           | 默认值  | 说明                                     |
| -------------- | ------- | ---------------------------------------- |
| `--outDir`     | `dist`  | 输出目录                                 |
| `--base`       | -       | 输出 base 路径                           |
| `--singlefile` | `false` | 构建为单文件，支持 `index.html` 直接打开 |
| `-t, --theme`  | -       | 覆盖主题                                 |

### 示例

```bash
# 默认构建
adv build

# 指定输出目录
adv build --outDir output

# 构建为单文件
adv build --singlefile

# 指定 base 路径（部署到子目录时）
adv build --base /my-game/
```

## `adv export`

把正在本机运行的游戏录成有声 WebM。命令在独立的 Chromium 标签页中运行玩家界面，使用游戏自带的自动播放，按路线处理分支与活动。实时录制需要等待剧情实际播完，实测证据见[有声视频导出验收](/reports/video-export)。

| 场景                | 关键参数                                 | 说明                                                                                                    |
| ------------------- | ---------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| 实时有声录制        | 默认（`--mode realtime`）                | 在 Chromium 标签页内实时采集 VP9 + Opus，适合快速预览整条路线                                           |
| 离线恒定帧率（CFR） | `--mode frames --fps 30`                 | 通过 CDP 逐帧采样 PNG 并经 FFmpeg 编码为 CFR WebM，减少机器负载波动影响                                 |
| 确定性演出对齐      | `--mode frames --timeline deterministic` | 使用虚拟时钟与 Web Animations 步进，确保短闪光、震屏等演出不掉帧（不可与 `--stems` 或 `--record` 混用） |
| 独立分轨音频        | `--stems <dir>`                          | 同步导出 `music.webm`、`ambience.webm`、`voice.webm`、`sfx.webm`、`ui.webm` 与 `stems.json` 清单        |
| 执行记录与离线后期  | `--record <path>` / `adv export post`    | 保存完整 `trace`、`timeline` 与无选择器 `replayRoute`，可离线生成字幕、章节与剪辑标记                   |
| 批量多路线导出      | `--routes <manifest.json>`               | 按清单依次导出多条分支路线及其同名配套产物（与 `--route` 互斥）                                         |

### 录制《仓鼠》

确保 PATH 中有带 `volumedetect`、`blackframe` 和 `metadata` 的 FFmpeg。独立项目需在项目目录执行 `pnpm add -D @playwright/test`。仓库里的《仓鼠》已声明此开发依赖。完成仓库依赖安装和构建后，在第一个终端启动游戏。

```bash
cd demo/hamster
pnpm exec playwright install chromium
pnpm dev --port 3457
```

在另一个终端从仓库根目录进入同一项目，使用实际启动的端口。

```bash
cd demo/hamster
pnpm exec adv export --url http://localhost:3457/ \
  --start 'role=button[name=/开始观测/]' \
  --route export.json --delay 750 --output dist/videos/hamster.webm
```

只对可信项目使用此命令。自动授权只用于本地 HTTP 地址（localhost、127.0.0.1、[::1]），录制源必须是浏览器标签页。建议从标题页开始，`--start` 指定录制开始后要点击的 Playwright 选择器。也可直接传入带引号的游戏页 URL（如 `'http://localhost:3457/#/game'`），省略 `--start`。直接进入游戏可能漏掉播放器就绪前的片头或无法解锁音频。

### 编写路线

`--route` 接受 JSON 数组。每次出现选项或活动都按顺序消费一步，单选也需要声明。没有分支和活动的线性剧情可省略路线。以下示例录到进入第三章为止，将其保存为 `alternate.json`。

```json
[
  { "chapter": "hamster-cage", "choice": "record-reaction" },
  { "choice": "continue-to-world-destruction" },
  { "choice": "reveal-gently" },
  { "choice": "ask-for-proof" }
]
```

```bash
pnpm exec adv export --url http://localhost:3457/ \
  --start 'role=button[name=/开始观测/]' --route alternate.json \
  --until starry-fantasy --width 1280 --height 720 --output dist/videos/alternate.webm
```

- `choice` 填当前可选项的 ID。可选的 `chapter` 用于校验此步的章节 ID。
- `activity` 填插件活动类型，支持两种互斥写法：
  - `actions`：按顺序操作界面，每项包含 `selector`，有 `fill` 时填入字符串，否则点击，最后一步应使游戏离开当前活动（参见 [《仓鼠》完整路线](https://github.com/YunYouJun/advjs/blob/main/demo/hamster/export.json)，更换语言或界面后应检查选择器）；
  - `result`：直接传入确定性 JSON 活动结果，经由 `runtime.completeActivity` 完成活动，不依赖界面选择器（不可与 `actions` 同时填写）。
- 路线缺步、多步、章节不符、选项不可用或活动不匹配会报错。导出不会猜测答案或跳过活动。

### 录制参数与限制

| 参数                  | 默认值                  | 行为                                                                                                                                                                                                                   |
| --------------------- | ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--output`            | `dist/videos/game.webm` | 新建文件，拒绝覆盖                                                                                                                                                                                                     |
| `--mode`              | `realtime`              | `realtime`（标签页实时采集 VP9+Opus）或 `frames`（通过 CDP `Page.captureScreenshot` 采样 PNG 并编码恒定帧率）                                                                                                          |
| `--timeline`          | `realtime`              | `realtime`（`frames` 模式下写入 `frames.ffconcat` 按真实时间戳对齐，避免高负载压缩时长）或 `deterministic`（虚拟时钟 + Web Animations 步进，零掉帧且必捕获短闪光/震屏；不支持与 `--stems` 实时音频或 `--record` 混用） |
| `--fps`               | 30                      | `--mode frames` 的目标恒定帧率（整数 1 至 60）                                                                                                                                                                         |
| `--stems`             | 不输出                  | 输出独立分轨音频目录（`music.webm`、`ambience.webm`、`voice.webm`、`sfx.webm`、`ui.webm` 与 `stems.json`）                                                                                                             |
| `--keep-frames`       | 关闭                    | 与 `--mode frames` 配合保留 PNG 序列目录（`<output>.frames/`）                                                                                                                                                         |
| `--record`            | 不输出                  | 导出成功后新建 `.json` 文件，保存完整 `trace`、`timeline` 与无选择器 `replayRoute`（不支持 `--timeline deterministic`）                                                                                                |
| `--srt`               | 不输出                  | 输出 SubRip（`.srt`）字幕文件（不支持 `--timeline deterministic`）                                                                                                                                                     |
| `--ass`               | 不输出                  | 输出带角色样式的 ASS（`.ass`）字幕文件（不支持 `--timeline deterministic`）                                                                                                                                            |
| `--chapters`          | 不输出                  | 输出章节标记（`.txt` 适配 YouTube/Bilibili，`.ffmetadata`/`.ffmeta` 适配 FFmpeg）                                                                                                                                      |
| `--edl`               | 不输出                  | 输出 CMX 3600 EDL 标记文件（`.edl`，兼容 DaVinci Resolve / Premiere）                                                                                                                                                  |
| `--fcpxml`            | 不输出                  | 输出 FCPXML 1.10 工程标记文件（`.fcpxml`）                                                                                                                                                                             |
| `--routes`            | 不输出                  | 批量路线清单 JSON（数组项含 `name`、`route?`、`start?`、`until?`），按路线依次输出 `<name>.webm` 及同名配套文件（与 `--route` 互斥）                                                                                   |
| `--width`、`--height` | 1920、1080              | 每边取 2 至 4096 的偶数，受当前 Chromium 支持能力限制                                                                                                                                                                  |
| `--delay`             | 2000                    | 文本和语音完成后的自动翻页等待毫秒数，可设 0 至 60000                                                                                                                                                                  |
| `--until`             | 播到结局                | 进入指定章节后停下，保留约 1.2 秒尾帧                                                                                                                                                                                  |
| `--timeout`           | 3600                    | 录制和封装超时秒数，上限 86400                                                                                                                                                                                         |
| `--audio-offset`      | 0                       | 音频时间戳偏移毫秒数，范围 ±2000。若校准测得声音晚 95 毫秒，传 `--audio-offset=-95`                                                                                                                                    |
| `--json`              | 关闭                    | 返回路径、尺寸、音频峰值（dBFS）、经过的章节、已执行步骤数和终点                                                                                                                                                       |

### 离线生成后期素材（`adv export post`）

如果已经通过 `--record` 导出了执行记录，无需重新启动浏览器或 FFmpeg，可以直接离线生成字幕、章节与剪辑工程标记：

```bash
adv export post --record dist/videos/game.record.json \
  --srt dist/videos/game.srt \
  --ass dist/videos/game.ass \
  --chapters dist/videos/chapters.txt \
  --edl dist/videos/markers.edl \
  --fcpxml dist/videos/markers.fcpxml \
  --fps 30 --width 1920 --height 1080
```

自动播放保留分页和语音等待逻辑。页面操作等待上限为 20 秒，剧情节点连续 120 秒无进展会报错。不支持当前标签页采集、音频引擎报错、全黑、没有音轨或整段近乎静音时，命令失败并清理临时文件。请检查音乐和语音资源、浏览器版本与音量。命令不会调用配音服务。

画面默认以 VP9 可变帧率编码（`--mode realtime`），目标 30 fps，音频为标签页混合的 Opus。传入 `--mode frames --fps 30` 时改用 CDP 逐帧采样 PNG 并经 FFmpeg 编码为恒定帧率（CFR）VP9 WebM；传入 `--stems <dir>` 时同步采集五条独立音频总线并写出含 `sha256`、`bytes`、`peakDb` 与 `silent` 的 `stems.json` 清单（安静总线会生成对齐的静音 Opus 轨道并标注 `silent: true`，不中断导出）。机器负载、静止画面、远程资源与浏览器调度仍可能影响实时采样间隔。FFmpeg 重新封装以便拖动定位。需要 MP4 时可执行以下转换。

```bash
ffmpeg -i dist/videos/hamster.webm -c:v libx264 -pix_fmt yuv420p -c:a aac -movflags +faststart dist/videos/hamster.mp4
```

## `adv review frames`

沿可玩路线（支持 `--route` 与 `--target`）在多视口下截取舞台关键帧，默认保留完整动态效果（`--motion full`）以便观察 `fx` 滤镜、镜头推拉、震屏与闪光，并输出几何诊断 JSON（立绘重叠率、裁切率、对白遮挡、舞台遮罩阻挡 UI、断图、空背景与控制台报错）及对应源码位置。

```bash
# 使用项目预览服务器自动走查桌面与移动端
adv review frames --viewport desktop,mobile --json

# 针对正在运行的游戏预览与指定分支路线采样
adv review frames --url http://127.0.0.1:3333 --route export.json --target ch1#node-3 --motion full --sample-delay 300
```

| 参数             | 默认值              | 说明                                                                |
| ---------------- | ------------------- | ------------------------------------------------------------------- |
| `--url`          | 启动本地预览服务器  | 审查正在运行的游戏预览地址                                          |
| `--start`        | 默认菜单按钮        | 进入游戏前点击自定义开始页按钮的 Playwright 选择器                  |
| `--until`        | 走查至结束或帧上限  | 进入指定章节 ID 后停止采样                                          |
| `--route`        | 默认选第一个选项    | JSON 路线文件，按顺序消费分支选项或活动                             |
| `--out`          | `.adv/stage-review` | 截图 PNG 与 `report.json` 输出目录                                  |
| `--viewport`     | `desktop,mobile`    | 视口列表，支持 `desktop`、`mobile`、`narrow` 或 `name=WIDTHxHEIGHT` |
| `--target`       | 自动选取关键帧      | 指定要截取的 `nodeId` 或 `chapterId#nodeId`                         |
| `--max-frames`   | `12`                | 每个视口最多截取帧数（1–40）                                        |
| `--motion`       | `full`              | 动态效果偏好：`full`、`reduced` 或 `none`                           |
| `--sample-delay` | `250`               | 每帧采样前等待毫秒数（0–5000）                                      |
| `--color-scheme` | 浏览器默认          | 模拟 `light` 或 `dark` 配色偏好                                     |
| `--locale`       | `zh-CN`             | 浏览器语言                                                          |
| `--timeout`      | `90`                | 总采样超时秒数                                                      |

## `adv config`

将游戏配置合并为单个 `.adv.json` 文件，便于分发或 CDN 部署。

```bash
adv config [options]
```

### 选项

| 选项             | 默认值   | 说明                                                                           |
| ---------------- | -------- | ------------------------------------------------------------------------------ |
| `-m, --merge`    | `true`   | 合并配置到单个文件                                                             |
| `-t, --target`   | `public` | 目标目录                                                                       |
| `-b, --base64`   | `false`  | 将图片转换为 base64 内联                                                       |
| `--studio <dir>` | —        | 将标准 `adv/` 项目和[游戏设置](./config/#声明游戏设置)导出到新的 Studio 文件夹 |

### 示例

```bash
# 合并配置到 public 目录
adv config

# 合并并将图片转为 base64
adv config --base64

# 指定输出目录
adv config --target dist
```

## `adv play`

互动叙事播放器。支持两种模式：

- **交互模式** — 在终端中直接操作
- **Agent 模式** — 通过 `--session-id` 和 `--json` 供 AI Agent 调用

```bash
adv play <script.adv.md> [options]
```

### 选项

| 选项           | 说明                                    |
| -------------- | --------------------------------------- |
| `--session-id` | 用于持久化的会话 ID                     |
| `--json`       | 以 JSON 格式输出（默认 `false`）        |
| `--trace`      | 向 stderr 输出 Runtime JSON Lines trace |

### 交互模式

直接运行即可进入交互式 REPL：

```bash
adv play story.adv.md
```

交互模式中的指令：

| 指令                  | 说明                      |
| --------------------- | ------------------------- |
| `Enter` / `next`      | 推进故事                  |
| `choose <n>` / `<n>`  | 选择选项（编号从 1 开始） |
| `activity <json>`     | 完成当前待处理活动        |
| `status`              | 查看会话状态              |
| `reset`               | 重置会话                  |
| `quit` / `q` / `exit` | 退出                      |

### 子命令

```bash
# 推进到下一个节点
adv play next --session-id <id> [--json]

# 做出选择（编号从 1 开始）
adv play choose <number> --session-id <id> [--json]

# 用 JSON 结果完成待处理活动
adv play activity '<json>' --session-id <id> [--json]

# 回退到之前访问过的节点（撤销最近的推进）
adv play back --session-id <id> [--steps N] [--json]

# 查看会话状态
adv play status --session-id <id> [--json]

# 列出所有活跃会话
adv play list [--json]

# 重置（删除）会话
adv play reset --session-id <id>
```

### 存档与读档

支持两种方式：

**单文件快照**（便于分享 / 备份）：

```bash
# 导出快照到 JSON 文件（省略 --output 时打印到 stdout）
adv play save --session-id <id> --output save-01.json

# 从 JSON 快照恢复，可指定新的 session-id
adv play load save-01.json --session-id <id> [--json]
```

**命名存档槽位**（v0.3，适合「重要选择前留底」）：

```bash
# 保存到命名槽位（带备注）
adv play save --session-id <id> --slot before-fork --note "进入抉择前"

# 列出该会话的所有槽位（含元数据）
adv play saves --session-id <id> [--json]

# 从命名槽位恢复
adv play load --session-id <id> --slot before-fork [--json]

# 删除槽位
adv play delete-save --session-id <id> --slot before-fork
```

槽位名规则：字母、数字、`-`、`_`，最长 40 字符。每个槽位附带元数据（`chapterTitle`、规范 `address`、`visitedCount`、`previewText`、`note` 和更新时间）。剧情执行状态完整保存在 `RuntimeSnapshot` 中。

### 回退 vs 存档

| 方式                        | 适用场景                          |
| --------------------------- | --------------------------------- |
| `adv play back`             | 栈式 undo，按时间线性回退最近几步 |
| `adv play save/load --slot` | 命名快照，可在任意书签点之间跳转  |

### 示例

```bash
# 交互模式
adv play my-story.adv.md

# Agent 模式 - 启动故事
adv play my-story.adv.md --session-id story-1 --json

# Agent 模式 - 推进
adv play next --session-id story-1 --json

# Agent 模式 - 选择
adv play choose 1 --session-id story-1 --json

# 保存/读档
adv play save --session-id story-1 --output save-01.json
adv play load save-01.json --session-id story-1-restored --json

# 列出会话
adv play list --json

# 清理会话
adv play reset --session-id story-1
```

### JSON 输出

Agent 模式下返回结构化 JSON，详见 [Skills - JSON 输出类型](/ai/skills/adv-story#json-输出类型)。

## `adv check`

试玩前检查剧情与资源：精确跳转、不可达章节、变量引用、流程死路、本地资源、插件能力、剧本语法和角色/场景引用。

```bash
adv check [options]
```

### 选项

| 选项     | 默认值  | 说明                                                    |
| -------- | ------- | ------------------------------------------------------- |
| `--root` | -       | 游戏内容根目录（默认从 `adv.config.*` 或 `./adv` 读取） |
| `--fix`  | `false` | 为未解析的 `@角色` / `【场景】` 引用自动生成桩文件      |

`--fix` 只创建新文件、**永不覆盖**已有文件；语法错误等需要人工修复。

Runtime 检查会把所有章节一起编译和链接，报告重复稳定 ID、无效跳转、非法条件/action/activity、未知插件能力和缺失插件。诊断使用稳定错误码，并在可用时输出源码文件、行和列。

诊断同时包含原因、修复建议和确定性。动态目标、插件控制的流程等标为 `uncertain`，不会据此报确定的不可达或死路。存在 error 时退出 1；只有 warning 时退出 0。详细规则、资源路径、JSON 字段与最小样例见[剧情与资源静态诊断](/guide/runtime/static-diagnostics)。

默认执行时还会读取 `gameConfig.chapters`，检查其中声明在 `public/` 或其他项目路径下的 fountain 源；配置文件缺失会报告 `ADV_RUNTIME_CHAPTER_NOT_FOUND`。只有未提供章节配置时，才退回扫描内容根目录。

### 示例

```bash
# 检查项目
adv check

# 指定内容根目录
adv check --root ./game/adv

# 自动补齐缺失的角色 / 场景桩
adv check --fix
```

## `adv context`

导出项目上下文（世界观、角色、大纲、场景）供 AI 使用。

```bash
adv context [options]
```

### 选项

| 选项        | 说明                                   |
| ----------- | -------------------------------------- |
| `--root`    | 游戏内容根目录                         |
| `--full`    | 包含所有文件完整内容（角色/章节/场景） |
| `--chapter` | 仅输出指定章节编号的上下文             |

### 示例

```bash
# 输出项目概览
adv context

# 输出完整内容
adv context --full

# 仅输出第 2 章上下文
adv context --chapter 2
```

## `adv debug`

用 `branches` 和 `coverage` 静态分析剧本。用 `routes` 在无界面 Runtime 中执行路线，核对选项、结局和读档后的下一步。

### `adv debug branches`

生成剧本的分支图（选项 / `go` 跳转）。

```bash
adv debug branches <script.adv.md> [options]
```

| 选项           | 默认值    | 说明                                  |
| -------------- | --------- | ------------------------------------- |
| `--format`     | `mermaid` | 输出格式：`mermaid` / `json` / `text` |
| `-o, --output` | -         | 写入文件（省略时输出到 stdout）       |

```bash
# 默认输出 Mermaid 流程图
adv debug branches adv/chapters/01.adv.md

# 结构化 JSON（便于驱动遍历）
adv debug branches adv/chapters/01.adv.md --format=json

# 写入文件
adv debug branches adv/chapters/01.adv.md -o branches.mmd
```

`json` / `text` 形态会标注 `kind: "dead"` 的死路径（选择后无任何后续节点）。

### `adv debug coverage`

在分支图基础上做静态可达性分析，给出汇总覆盖率指标。**省略剧本路径时聚合整个项目的所有章节**。

```bash
adv debug coverage [script.adv.md] [options]
```

| 选项           | 默认值 | 说明                                                         |
| -------------- | ------ | ------------------------------------------------------------ |
| `--root`       | -      | 游戏内容根目录（项目模式；默认 `adv.config.json` / `./adv`） |
| `--format`     | `text` | 输出格式：`text` / `json`                                    |
| `-o, --output` | -      | 写入文件                                                     |

```bash
# 单章节
adv debug coverage adv/chapters/01.adv.md

# 整个项目（扫描 chapters/ 下所有 .adv.md，输出汇总表）
adv debug coverage

# 指定内容根目录
adv debug coverage --root ./game/adv --format=json
```

单章节文本输出示例：

```text
# Branch Coverage

Scenes reachable : 3/3 (100%)
Choice points    : 2
Options          : 4
Endings reachable: 2
Distinct paths   : 4
Dead options     : 0

✓ No orphan scenes or dead paths detected.
```

项目模式（无剧本参数）输出汇总表：

```text
# Project Branch Coverage

| Chapter                    | Scenes | Choices | Options | Paths | Dead | Orphan |
| -------------------------- | ------ | ------- | ------- | ----- | ---- | ------ |
| chapters/chapter_01.adv.md | 2/2    | 2       | 4       | 4     | 0    | 0      |
| chapters/chapter_02.adv.md | 1/1    | 1       | 2       | 2     | 0    | 0      |
| **Total**                  | 3/3    | 3       | 6       | 6     | 0    | 0      |

✓ 2 chapter(s) clean — no orphan scenes or dead paths.
```

指标含义：

- `distinctPaths` —— 从 START 到终点的无环路径数（环会被剪枝；超大分支超过 5000 上限时 `pathsTruncated: true`）
- `orphanScenes` —— 被卡在 `choices` 节点之后、无任何选项指向的孤立场景
- `deadOptions` —— 选择后无后续节点的死选项

### `adv debug routes` {#debug-routes}

在仓库根目录用《末班电车》试跑三条路线。已安装 CLI 时可用 `adv` 代替下面的 `node packages/advjs/bin/adv.mjs`。

```bash
project=demo/shared-stories/stories/last-tram
node packages/advjs/bin/adv.mjs debug routes "$project" \
  --cases demo/shared-stories/routes/last-tram.json \
  --strict-coverage --format json > tram-report.json
node packages/advjs/bin/adv.mjs debug routes "$project" \
  --baseline tram-report.json --strict-coverage
```

`--cases` 接受 JSON 路线数组，也可以直接重放上一次生成的 JSON 报告。每个用例有唯一的 `name`。下面的用例验证选择钟楼后前往天文台的结局。地址或断言不匹配时，命令会失败并报告用例和剧情位置。

```json
[
  {
    "name": "天文台",
    "verifySaves": true,
    "steps": [{ "choiceId": "choice-2" }, { "choiceId": "choice-2" }],
    "expect": { "end": "clock#node-10" }
  }
]
```

- 每步用 `choiceId` 或唯一的可见 `label` 指定选项。活动使用 `{ "activity": "observatory/calibrate", "result": 7 }` 这样的结果样本。`verifySaves` 会在停顿点读回快照，比较恢复后执行下一步的结果。可用 `expect.variables` 核对关键变量。
- 省略 `--cases` 时自动探索。默认最多 32 条路线，每条 512 步，同一地址每条路线最多访问 4 次。`--max-routes` 和 `--max-steps` 可调整前两项。遇到没有样本的活动或到达上限时，检查 `interrupted` 和 `omitted`。
- `--format json` 记录实际到达的节点、选项和显式结局。合成的兜底结局单列在 `syntheticEnds`。未命中项区分尚未测试、已观察到锁定、静态不可达和无法判断。有限次探索不能证明所有分支都可达。
- `--baseline` 对同一作品比较覆盖变化。曾命中且仍存在的地址本次没有命中时返回非零退出码，新增命中和已删除地址分别报告。`--strict-coverage` 还会因遗漏选项、显式结局或探索未完成而失败。

## 国际化

CLI 支持中英文双语，通过以下方式设置语言：

1. `--lang` 参数：`adv --lang zh-CN`
2. `LANG` 环境变量
3. 默认为英文
