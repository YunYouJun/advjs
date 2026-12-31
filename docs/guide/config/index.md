# 基础配置

::: tip
文档正在编写中……

您可以先参考 [advjs/packages/types/src/config.ts](https://github.com/YunYouJun/advjs/blob/main/packages/types/src/config.ts)。
:::

在项目目录下创建 `adv.config.ts`。

```ts
import { defineAdvConfig } from 'advjs'

export default defineAdvConfig({
  // DOM 叙事游戏推荐：窄屏时让场景与 UI 重排，而不是缩小整张 16:9 画布。
  viewportFit: 'responsive',
  gameConfig: {
    title: 'Your Game',
    characters: [
      {
        name: '小云',
        actor: '小云',
        avatar: 'https://fastly.jsdelivr.net/gh/YunYouJun/yun/images/meme/yun-good-alpha-compressed.png',
        tachies: {
          default: {
            src: 'https://fastly.jsdelivr.net/gh/YunYouJun/yun/images/yun-alpha-compressed.webp',
            style: {
              transform: 'scale(1) translateY(5%)'
            }
          }
        }
      }
    ]
  }
})
```

## 声明游戏设置

在 `adv.config.ts` 顶层添加 `settings`。玩家可以在 Web 设置的「游戏」页签或 iOS 原生表单中修改同一组偏好。没有声明时，游戏保留原有布局。

```ts
import { defineAdvConfig } from 'advjs'

export default defineAdvConfig({
  id: 'harbor',
  format: 'adv-md',
  root: 'adv',
  settings: {
    renderer: 'auto',
    sections: [{
      id: 'story',
      title: { zh: '剧情', en: 'Story', ja: 'ストーリー' },
      items: [
        {
          key: 'hints',
          icon: 'hint',
          type: 'toggle',
          label: { zh: '显示提示', en: 'Show hints', ja: 'ヒントを表示' },
          default: true,
        },
        {
          key: 'difficulty',
          icon: 'difficulty',
          type: 'select',
          label: { zh: '难度', en: 'Difficulty', ja: '難易度' },
          default: 'normal',
          options: [
            { value: 'normal', label: { zh: '普通', en: 'Normal', ja: '普通' } },
            { value: 'hard', label: { zh: '困难', en: 'Hard', ja: '難しい' } },
          ],
        },
        {
          key: 'shake',
          icon: 'shake',
          type: 'slider',
          label: { zh: '镜头震动', en: 'Camera shake', ja: '画面の揺れ' },
          min: 0,
          max: 10,
          step: 1,
          default: 5,
        },
      ],
    }],
  },
})
```

在游戏内的 Vue 组件中读取响应式偏好。保留返回的对象，避免解构后失去响应性。

```vue
<script setup lang="ts">
import { useGameSettings } from '@advjs/client'

const settings = useGameSettings()
</script>

<template>
  <slot v-if="settings.hints" name="hint" />
</template>
```

声明负责展示和保存偏好。提示、难度、震动等具体效果由作品逻辑消费。选项的 `value` 在所有语言下保持相同，译文只用于显示。

- `icon` 可选，支持 `hint`（提示）、`difficulty`（难度）、`shake`（震动）、`controller`（手柄）、`music`（音乐）、`audio`（音量）、`text`（文字）和 `motion`（动效）。省略时按开关、单选、滑杆显示不同图标。iOS 使用彩色 SF Symbols，Web 内置控件使用主题颜色，自定义组件可读取 `field.icon`。图标不随语言切换而改变。
- 分组可省略 `id`，此时按位置生成。每个 `key` 在整部游戏中唯一，以英文字母开头，后续可用字母、数字、下划线和连字符。更新游戏时保留键名即可延续偏好。
- `toggle` 默认值为布尔值。`select` 的值为唯一的非空字符串，默认值必须在选项内。`slider` 使用有限数字，要求正步长，最大值和默认值均从最小值起按步长对齐。
- 标题和标签支持普通字符串或译文对象。按当前游戏语言匹配，中文优先 `zh-CN`，也接受 `zh`。缺少当前语言时依次尝试 `en`、`zh-CN`、`zh`、`ja`。语言切换不会重置偏好。
- `auto` 优先使用宿主原生界面。`web` 强制显示游戏主题面板。Web 以稳定的项目 `id` 区分偏好，未填写时使用部署路径和标题。iOS 按项目保存。两个平台分别存储，不跨设备同步。

### 条件显示和全局偏好

大部分自定义只需编辑配置。下面的两个字段放在同一份 `items` 中。关闭自动提示后，玩家可以选择难度。

```ts
const items = [
  {
    key: 'hints',
    type: 'toggle',
    label: { zh: '自动提示', en: 'Auto hints', ja: '自動ヒント' },
    default: true,
    global: true,
  },
  {
    key: 'difficulty',
    type: 'select',
    label: { zh: '难度', en: 'Difficulty', ja: '難易度' },
    default: 'normal',
    visibleWhen: { key: 'hints', equals: false },
    component: 'DifficultyPicker',
    options: [
      { value: 'normal', label: { zh: '普通', en: 'Normal', ja: '普通' } },
      { value: 'hard', label: { zh: '困难', en: 'Hard', ja: '難しい' } },
    ],
  },
] satisfies import('@advjs/types').GameSettingDeclaration[]
```

- `visibleWhen` 只能引用前面声明的字段，按类型和值严格比较。上游隐藏时下游也隐藏，已选值保留。游戏逻辑可以通过 `useGameSettings()` 读取这两个值。
- 玩家平时修改的设置只对当前游戏生效。选择「设为全局偏好」后，其他游戏下次启动会继承阅读设置、已调节的音频通道和标记了 `global: true` 的字段。只有语义一致的字段才应共用同一个键，如 `hints`。其他自定义字段默认仅在本作保存。
- 当前游戏的修改优先于全局偏好。改回继承值即移除该项覆盖。「恢复全局偏好」清除本作覆盖，私有字段回到作品默认值。Web 的全局范围为同一浏览器同源站点，iOS 为当前 App。两端各自保存在本机。

### 可选的 Web 自定义组件

如果内置控件已经足够，可省略 `component`。需要特殊交互时，在项目 `setups/main.ts` 注册组件。配置里只填写注册名。

```ts
import { defineAppSetup, gameSettingComponents } from '@advjs/client'
import DifficultyPicker from './DifficultyPicker.vue'

export default defineAppSetup(({ app }) => {
  app.provide(gameSettingComponents, { DifficultyPicker })
})
```

`setups/DifficultyPicker.vue` 接收已翻译的 `field`，通过 `v-model` 更新值。引擎仍会检查选项和取值范围。

```vue
<script setup lang="ts">
defineProps<{ field: { label: string, options: { value: string, label: string }[] } }>()
const value = defineModel<string>({ required: true })
</script>

<template>
  <label>
    {{ field.label }}
    <select v-model="value">
      <option v-for="option in field.options" :key="option.value" :value="option.value">
        {{ option.label }}
      </option>
    </select>
  </label>
</template>
```

Web 找不到注册名时使用原有控件。iOS 离线包只携带声明，原生表单按 `type` 生成系统控件，示例中的难度会显示为原生选择器。两端使用相同的选项、显示条件和偏好键。

### 切换原生设置语言

iOS 播放器启动时跟随 App 的语言。游戏内打开齿轮，选择「更多游戏设置」，点击语言按钮可在英文、简体中文和日文间切换。关闭完整面板，再次打开齿轮，原生设置会使用当前游戏界面语言。切换只影响本次播放的界面，剧情原文和系统的 App 语言保持不变。

### 在 iOS Studio 打开

使用标准 `adv/` 内容目录的项目，在项目根目录执行：

```bash
pnpm exec adv config --studio ../harbor-ios
```

将生成的新文件夹传到 iPhone 或 iPad，在 Studio 中打开该文件夹。构建端把声明写入 `adv.config.json`，设备无需运行 TypeScript。导出目录必须尚不存在。此流程沿用 Studio 项目包的内容范围，自定义 Vue 组件和任意 Node 插件不会被打包到 iOS。

## 长篇游戏的媒体预算与回退深度 {#chapter-media}

默认 Vue 客户端可以按场景需要加载媒体。CLI 默认使用章节模式，独立嵌入时可以在配置中显式指定。以下 `adv.config.ts` 示例保留最近 32 步供玩家回退。

```ts
import { defineAdvConfig } from 'advjs'

export default defineAdvConfig({
  features: { babylon: false, pixi: false },
  preload: { type: 'chapter', budgetBytes: 64 * 1024 * 1024 },
  maxCheckpoints: 32,
})
```

- 《仓鼠》使用 DOM 舞台，设置 `features.pixi: false` 可以跳过 Pixi 画布、渲染器和 WebGL 初始化。已有项目省略该开关时保持原行为。需要 Pixi 纹理的项目请保留画布。
- `budgetBytes` 以字节计，章节模式默认 64 MiB。背景、CG、立绘、Pixi 纹理和预取的语音共享预算。先加载当前画面，尺寸已知且有余量时才预测下一条明确的语音。过渡期间保留正在显示的资源。画面本身超过预算时仍优先显示，预算不会限制浏览器进程或显卡的全部内存。
- `maxCheckpoints` 可设为非负整数。省略时保留完整历史，设为 0 则关闭回退。这个限制不会清除已访问节点或已经做出的选择。自动存档会记录选择前后、等待与完成活动、跨章和结局等恢复点。
- `preload: false` 关闭章节缓存，沿用原来的资源加载方式。章节模式管理媒体，一个 RuntimeProgram 的脚本仍整体加载。大型项目可以参考[多份剧本的编排与加载](../runtime/embedding#多份剧本的编排与加载)，让相互独立的故事按需导入。
- 使用 `setupAdvContext()` 的组件会在作用域结束时取消请求和释放资源。组件外创建的宿主在退出时调用 `context.dispose()`。

可用 `pnpm bench:story --browser` 比较不同检查点数量的存读档代价。选择预算时，请结合[本地基准与限制](/reports/2026-12-31-engine-production)并在目标设备实测。

## 视口适配

`viewportFit` 决定运行时舞台如何使用浏览器空间：

- `contain`（默认）保持 `canvasWidth` 与 `aspectRatio` 定义的固定坐标系；画面完整显示，比例不一致时留黑边。适合依赖固定坐标的 Canvas、2D/3D 场景。
- `responsive` 让 DOM 舞台使用可用视口尺寸。背景仍以 `cover` 填充，立绘、HUD、对话框和互动组件可通过媒体查询重排；这是文字冒险和视觉小说的推荐配置。

采用 `responsive` 时，不要把 UI 位置写死为 1920×1080 像素坐标。优先使用 `clamp()`、百分比、视口单位和 `max-width`，并至少验收桌面横屏与手机竖屏。系统的减少动态效果偏好仍独立生效。

```adv
@小云
你好呀！
```

## Vue DevTools

`devtools.vue` 控制开发预览中的 Vue DevTools 浮动入口，默认关闭。设为 `true` 开启，设为 `false` 或省略则关闭；修改后重启开发服务器。桌面编辑器可通过「游戏」工具栏直接控制实时预览，无需修改此配置。生产构建不注入该入口，托管玩家预览默认关闭，详见 [调试工具接入](../runtime/devtools#开发环境接入)。

```ts
export default defineAdvConfig({
  devtools: {
    vue: false,
  },
})
```
