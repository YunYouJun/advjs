# 场景演出、立绘、CG 与音频

ADV.JS 把可恢复的舞台状态和只播放一次的演出 Effect 分开保存。背景、当前 BGM、当前 CG、立绘表情与位置会进入存档；转场、入退场动作和交叉淡化不会在读档时重播。

`back()`、`forward()` 和 `restore()` 会取消正在播放的一次性演出，直接同步舞台最终状态。背景、CG 和立绘使用 cut，BGM 使用固定短淡化避免爆音；spritesheet 从头播放，但 P0 不保存逐帧动画相位。

## 场景转场

背景指令默认使用 `crossfade`，也可以写预置名称或完整参数：

```yaml
type: background
name: summer-room
transition:
  name: dissolve
  duration: 900
  easing: cubic-bezier(.2,.8,.2,1)
```

内置预置为 `cut`、`crossfade`、`fade`、`dissolve`、`wipe-left`、`wipe-right`、`rise` 和 `flash-white`。不切换背景、只需要全舞台效果时使用独立指令：

```yaml
type: transition
name: flash-white
duration: 420
```

客户端使用双背景层，先预载新图再切换。加载失败会保留旧背景并报告诊断，不会先清空舞台。设置中的“减少动态效果”会把位移动画降级为短淡入；“关闭”会直接显示最终状态，同时仍遵循系统的 `prefers-reduced-motion`。

## 舞台后处理滤镜与镜头演出

面向 AI 创作与无头 CFR 导出，可以通过声明式 `yaml` 代码块或 JSON Flow 的 `type: "stage"` 节点控制全舞台滤镜与 2D 镜头演出。效果仅作用于 `.adv-stage-viewport`（背景、CG、立绘等视觉舞台层），且 `.adv-game` 建立独立层叠上下文，不会模糊、缩放或遮挡对话框、选项按钮与工具栏。

JSON Flow 示例：

```json
{
  "id": "dramatic-hit",
  "type": "stage",
  "operations": [
    { "type": "fx", "preset": "noir", "intensity": 0.85 },
    { "type": "camera", "action": "set", "zoom": 1.2, "duration": 600 },
    { "type": "camera", "action": "shake", "intensity": "medium", "duration": 380 }
  ]
}
```

### 滤镜预设（`type: fx`）

```yaml
type: fx
preset: sepia
intensity: 0.8
vignette: 0.35
duration: 600
```

清除当前滤镜：

```yaml
type: fx
action: clear
```

- 内置 `preset`：`none`、`grayscale`、`sepia`、`noir`、`sunset`、`night`、`dreamy`、`cold`、`warm`、`retro`、`blur`。
- 参数范围：`intensity` 为 `0`–`1`（默认 `1`），`vignette` 为 `0`–`1`（可选，覆盖预设默认暗角），`duration` 为 `0`–`60000` ms。
- 持久化行为：`fx` 写入 `stage.fx` 并随存档/回退即时恢复；`action: clear` 或 `preset: none` 会移除 `stage.fx`。
- 编译期校验：未知预设返回 `ADV_RUNTIME_UNKNOWN_STAGE_FX`，非法动作或越界参数返回 `ADV_RUNTIME_INVALID_STAGE_FX`。

### 镜头演出（`type: camera`）

保留现有 3D 镜头字段（`target`、`alpha`、`beta`、`radius`）的向后兼容性，同时新增 2D 声明式镜头字段：

```yaml
type: camera
action: set
zoom: 1.25
panX: -10
panY: 5
duration: 800
easing: cubic-bezier(0.22, 1, 0.36, 1)
```

重置镜头：

```yaml
type: camera
action: reset
duration: 500
```

一次性震屏与闪光（不写入存档，回退/读档时不重播）：

```yaml
type: camera
action: shake
intensity: medium
duration: 380
```

```yaml
type: camera
action: flash
color: white
duration: 360
```

- 支持的 `action`：`set`（默认）、`reset`、`clear`、`shake`、`flash`。
- 参数范围：`zoom` 为 `0.5`–`3`、`panX`/`panY` 为 `-50`–`50`（百分比）、`duration` 为 `0`–`60000` ms。
- `shake` 强度：`soft`、`medium`（默认）、`hard`；`flash` 颜色：`white`（默认）、`black`、`red`。
- 编译期校验：非法动作、参数越界、非法强度/颜色返回 `ADV_RUNTIME_INVALID_CAMERA`。
- 动态效果偏好：系统或设置设为“关闭”（`motion: 'none'`）时直接应用最终状态并跳过震屏/闪光；设为“减少动态效果”（`motion: 'reduced'`）时过渡时长上限为 `140` ms。

## 长文本阅读（NVL）与表面预设

除了底部对话框（`adv`）与全屏黑底旁白外，ADV.JS 支持通过声明式 `reading` 指令或章节 Frontmatter 开启多段累积阅读模式（`nvl`）。

在章节 Frontmatter 中启用：

```adv
---
title: 窗边的来信
syntax: 2
reading:
  mode: nvl
  surface: letter
  title: 窗边的来信
  choiceStyle: inline
  echoChoice: true
---
```

也可在正文中通过 `yaml` 代码块显式切换、清屏、插入分隔线或退出：

```yaml
type: reading
action: enter # enter | clear | page-break | divider | exit
surface: letter # overlay | paper | letter | journal | terminal
title: 窗边的来信
align: left # left | center
choiceStyle: inline # inline | overlay
echoChoice: true
keep: false
transition: fade # cut | fade
```

- **版本门禁**：含 `reading` 操作或章节 `reading` 元数据的程序输出 `schemaVersion: 3`，旧版 `v2` Runtime 会拒绝加载，避免静默丢失阅读状态。
- **跨章规则**：进入另一章时默认自动清屏（清空 `entries` 与 `title`）并继承当前阅读模式与表面预设；目标章声明 `reading` 时以目标章配置为准。
- **分页与上限**：`syntax: 2` 下独占一行、前后空行分隔的顶层 `---` 编译为 `page-break`。单页最多保留 `64` 条地址引用（超出按先进先出淘汰并清理页首孤立分隔线）。
- **表面预设**：`overlay`、`paper`、`letter` 为主预设（`paper` 与 `letter` 响应局部明暗模式）；`journal` 与 `terminal` 提供纯 CSS 档案／终端样式。公共 token 见[游戏 UI 设计规范](/about/design/game-ui)。

## 立绘调度与逐帧动画

### 跟随对白切换角色

给角色配置 `tachies.default.src`，在对白中用角色 ID、姓名或别名发言，播放器就会让当前角色居中。`@小云（开心）` 优先使用 `tachies.开心`，差分缺失时回到默认立绘。旁白、无图角色和选项不会沿用上一个人的自动立绘。自动立绘只影响当前画面，回退和读档时根据对白重新计算。

需要多人同场时用 `tachie.enter` 指定站位。播放器只高亮当前发言者，保留手动设置的表情、镜像、位置和缩放。没有指定表情的在场角色可以跟随当前对白临时切换表情。当前章节走过手动调度指令后，显式退场会保持空台。进入下一章时，仍在场的角色继续保留。

### 手动调度

旧的字符串写法保持可用。对象写法可以指定表情、绝对槽位、缩放、镜像和一次性动作：

```yaml
type: tachie
enter:
  - name: 观测者
    status: curious
    position: right
    scale: 0.96
    mirror: false
    motion: slide-right
exit:
  - name: 读书人
    motion: fade
```

`position` 可为 `left`、`center`、`right`，也可写 `0`—`100` 的舞台百分比；常用 `motion` 为 `fade`、`slide-left`、`slide-right`、`emphasis`、`shake`、`hop`。移动端会收紧槽位宽度，但不改变存档中的逻辑位置。

角色差分可声明水平 spritesheet：

```ts
const character = {
  tachies: {
    running: {
      src: '/hamster-running.webp',
      sprite: {
        frameWidth: 512,
        frameHeight: 512,
        frames: 6,
        fps: 10,
        loop: true,
      },
    },
  },
}
```

帧画布必须相同，角色底部中心锚点、体积和阴影应保持稳定。恢复存档只恢复 `running` 状态，不重播入场动作。

### 说话时切换嘴型

在上例的 `sprite` 中加入 `playOn: 'speaking'`，并保留 `loop: true`。横向排列至少两帧完整立绘，第一帧闭嘴，后续帧只改变嘴型。省略 `playOn` 或设为 `'always'` 时，立绘沿用原有的播放方式。

只有当前发言角色播放嘴型动画。有配音时跟随语音播放状态，无配音时跟随逐字显示，提前显示全文也会结束无配音动画。暂停、快进或减少动态效果时显示闭嘴帧。嘴型按 `fps` 切换，不分析音量或音素。

## BGM 交叉淡化

脚本通过原生 Asset Catalog 中的稳定 ID 选择曲目：

```yaml
type: bgm
action: set
asset: bgm/star-revelation
loop: true
fade:
  in: 1000
  out: 700
```

切换曲目时旧音轨按 `out` 淡出，新音轨同时按 `in` 淡入。目标状态保存为 `stage.audio.bgm`；资源必须声明 `type: audio`、`kind: bgm`。

停止当前曲目时使用 `action: clear`，不能指定 `asset`。

```yaml
type: bgm
action: clear
fade:
  out: 700
```

`action: clear` 淡出当前逻辑主轨。循环音频应统一响度、避免削波，并在导出前检查首尾波形与听感接缝。

统一 AudioEngine 保留退场物理音轨至淡化结束，并用 generation 校验拒绝过期回调。静音作用于混音总线，不重写淡化包络。`back()`、`forward()` 和 `restore()` 恢复 BGM 与四个环境音槽位，取消 Voice 和 SFX，不重播瞬态音频。Mixer、对白绑定及旧项目迁移见[音频创作与 AI 配音](../audio)。

## CG 与跨周目画廊

在 `gameConfig.gallery` 声明稳定 ID 和展示元数据：

```ts
const gameConfig = {
  gallery: {
    id: 'example-game',
    version: 1,
    allowDownload: true,
    items: [{
      id: 'star-in-hand',
      title: '恒星在手',
      src: 'https://assets.example.com/cg/star.0123abcd.webp',
      thumbnail: 'https://assets.example.com/cg/star.thumbnail.4567abcd.webp',
      alt: '角色掌心托起一颗恒星',
      chapterId: 'revelation',
    }],
  },
}
```

剧情中显示、隐藏并解锁：

```yaml
type: cg
action: show
id: star-in-hand
transition: crossfade
unlock: true
```

```yaml
type: cg
action: hide
transition: fade
```

显示 CG 时会覆盖背景与普通立绘；后续背景指令自动结束 CG。浏览器只持久化已解锁 ID，不写入图片二进制。默认画廊提供收集进度、锁定轮廓、缩略图、全屏查看和原图下载；CORS 下载失败时回退为打开原图。

## 自定义设置界面

项目可创建 `components/AdvSettingsPanel.vue` 覆盖默认设置内容，并通过 `useAdvSettingsControls()` 读写字号、速度、动态效果、全屏与横屏状态。音量仍由 `useAudioStore()` 管理。默认主题提供 `--adv-*` CSS tokens；覆盖面板仍需保留键盘焦点、可读标签、窄屏布局和减少动态效果选项。

标题页可用 `useAdvStartActions().startGame({ chapterId, nodeId })` 启动指定章节或节点，例如通关后出现的二周目入口。

## 素材发布与诊断

公共资源的对象键、内容哈希、缓存、CORS 和 manifest 上传顺序见 [COS 素材发布规范](../assets/cos)。

- 背景不得包含需要随剧情调度的前景人物；关键一次性镜头才使用 CG。
- 角色透明图需在棋盘、黑、白、暖色和冷色底上检查边缘与主体孔洞。
- 使用内容哈希文件名与不可变缓存；角色动画、背景、CG、缩略图和 BGM 都记录尺寸或时长、字节数、SHA-256、生成版本、日期与许可。
- 允许公开 `GET`/`HEAD` 并配置适合浏览器的 CORS；Studio 与正式游戏使用同一逻辑 ID。
- Studio 的 Preview 可插入和预览演出指令；Inspector 会显示当前 CG、立绘槽位与按顺序发生的 Effect。未知转场、资源 ID、角色差分和非法时长会定位回脚本行。

## 验证

运行当前演出与 BGM 回归测试：

```bash
pnpm vitest run tests/unit/audio/audio-engine.test.ts tests/unit/audio/client-audio-host.test.ts tests/unit/client/client-runtime-presentation.test.ts
```

手动试玩时至少验证 A→B 交叉淡化、A→B→C 快速切换、A→B→A 且最初 A 的旧回调延迟完成、旧轨尚未淡完时停止当前曲目、交叉淡化中静音再取消静音，以及交叉淡化中执行回退和读档。失败表现包括旧轨提前中断、退场重新计时、重新选中的 A 被旧回调停止、取消静音后只有新轨有声，或读档后的曲目被旧淡化回调停止。
