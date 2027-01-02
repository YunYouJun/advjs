# 与 TypeScript 使用

ADV.JS 由 TypeScript 构建，面向配置组装、客户端扩展、运行时插件和 Web 游戏嵌入提供完整类型声明。本页说明 TypeScript 的适用边界、常用类型辅助函数、虚拟模块与 `*.adv.md` 类型推导、推荐 `tsconfig.json` 以及常见报错的排查方式。

## 适用边界

在开始编写类型代码前，先区分**可信宿主代码**与**可移植剧情数据**：

| 层级             | 代表文件或入口                                                                                                                                                             | 是否执行 TypeScript | 说明                                                                                       |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- | ------------------------------------------------------------------------------------------ |
| 可信宿主与构建期 | `adv.config.ts`、`game.config.ts`、`theme.config.ts`、`setups/*.ts`、自定义 Vue 组件与活动渲染器、运行时插件、基于 `@advjs/core/vite` 或 `@advjs/core/compiler` 的嵌入宿主 | 是                  | 运行在 Node 构建期或受信任的浏览器宿主中，可完整使用 TypeScript 类型推导与检查             |
| 可移植内容层     | `.adv.md`、Flow `.chapter.json`、`adv.config.json`、`adv/settings/game.json`、`adv/assets.json`                                                                            | 否                  | 保证浏览器、CLI、Studio、存档和回退语义一致；跨 Studio 与正式游戏共享的数据必须保持纯 JSON |

::: warning 不要在剧本中编写 JS/TS
`.adv.md` 和 Flow 章节中的可执行 JavaScript/TypeScript 代码块不会被执行，`adv check` 会报告 `ADV_RUNTIME_EXECUTABLE_SCRIPT`。动态逻辑请放到运行时插件或宿主活动中，详见[扩展语法](/guide/advscript/code)和[项目结构](/guide/project-structure)。
:::

Studio 也不会执行 `adv.config.ts`。需要在 Studio 和正式游戏之间共享的标题、初始变量、结局定义等数据，应保存在 `adv/settings/game.json` 中，再由 `adv.config.ts` 导入并组装。

## 配置文件与辅助函数

| 辅助函数                                                     | 导入包         | 适用位置与用途                                                                     |
| ------------------------------------------------------------ | -------------- | ---------------------------------------------------------------------------------- |
| `defineAdvConfig`                                            | `advjs`        | `adv.config.ts`：应用级配置（主题、特性开关、`settings`、`plugins`、预加载策略等） |
| `defineGameConfig`                                           | `advjs`        | `game.config.ts`：游戏内容配置（标题、角色、场景、章节、音频等）                   |
| `defineThemeConfig`                                          | `advjs`        | `theme.config.ts`：在保留 `ThemeConfig['ui']` 契约的前提下推导自定义主题字段       |
| `defineUnoSetup`                                             | `@advjs/types` | UnoCSS 配置扩展                                                                    |
| `defineAdvChapter` / `defineAdvCharacter` / `defineAdvScene` | `@advjs/types` | 模块化 TypeScript 项目（自定义 `*.chapter.ts`、`*.character.ts`、`*.scene.ts`）    |

::: tip 与 Studio 协作的格式选择
`defineAdvChapter`、`defineAdvCharacter`、`defineAdvScene` 适用于纯 TypeScript 模块化项目。需要同时在 Studio 中编辑和预览的项目，请继续使用 `.adv.md`、`.character.md`、场景 Markdown 以及 `adv/settings/game.json` 等纯数据格式。
:::

以下 `adv.config.ts` 示例导入纯 JSON 设置，并用 `satisfies` 校验自定义玩家设置字段的类型（完整字段说明见[基础配置](/guide/config/)）：

```ts
import type { GameSettingDeclaration } from '@advjs/types'
import { defineAdvConfig } from 'advjs'
import gameSettings from './adv/settings/game.json'

const storySettings = [
  {
    key: 'hints',
    icon: 'hint',
    type: 'toggle',
    label: { zh: '显示提示', en: 'Show hints', ja: 'ヒントを表示' },
    default: true,
  },
] satisfies GameSettingDeclaration[]

export default defineAdvConfig({
  id: 'my-game',
  format: 'adv-md',
  root: 'adv',
  gameConfig: {
    ...gameSettings,
  },
  settings: {
    sections: [
      {
        id: 'story',
        title: { zh: '剧情', en: 'Story', ja: 'ストーリー' },
        items: storySettings,
      },
    ],
  },
})
```

## 客户端扩展与虚拟模块类型

### Setup 钩子与自定义设置组件

`@advjs/client` 提供了 `defineAppSetup` 和 `defineAdvSetup`，分别用于 `setups/main.ts`（Vue 应用初始化）和 `setups/adv.ts`（挂载 `$adv` 上下文后）：

```ts
import { defineAppSetup, gameSettingComponents } from '@advjs/client'
import DifficultyPicker from './DifficultyPicker.vue'

export default defineAppSetup(({ app }) => {
  app.provide(gameSettingComponents, { DifficultyPicker })
})
```

在游戏内的 Vue 组件中读取自定义偏好时，使用 `useGameSettings()` 并保留返回对象（避免解构后丢失响应性）：

```vue
<script setup lang="ts">
import { useGameSettings } from '@advjs/client'

const settings = useGameSettings()
</script>

<template>
  <slot v-if="settings.hints" name="hint" />
</template>
```

### 活动渲染器类型

编写运行时插件的 Vue 活动组件时，复用 `@advjs/client` 导出的 `AdvActivityRendererProps` 与 `AdvActivityRendererEmits`（完整插件协议见[插件与活动](/guide/runtime/plugins-and-activities)）：

```vue
<script setup lang="ts">
import type { AdvActivityRendererEmits, AdvActivityRendererProps } from '@advjs/client'

const props = defineProps<AdvActivityRendererProps>()
const emit = defineEmits<AdvActivityRendererEmits>()
</script>

<template>
  <button @click="emit('complete', { accepted: true, id: props.activity.id })">
    完成
  </button>
</template>
```

### `#advjs/*` 虚拟模块声明

当项目源码直接导入以下虚拟模块时，需要引入 `@advjs/types/client` 的类型声明：

- `#advjs/data`（`AdvData`）
- `#advjs/styles`
- `#advjs/runtime-plugins`（`AdvRuntimePlugin[]`）
- `#advjs/setups/main`（`AppSetup[]`）
- `#advjs/setups/adv`（`AdvSetup[]`）
- `#advjs/game/chapters`、`#advjs/game/characters`、`#advjs/game/scenes`

在项目声明文件（如 `env.d.ts`）中添加：

```ts
/// <reference types="@advjs/types/client" />
```

或者将 `"@advjs/types/client"` 加入 `tsconfig.json` 的 `compilerOptions.types`。

## 轻量运行时与 `*.adv.md` 类型推导

### 零依赖嵌入运行时

通过 `@advjs/runtime` 嵌入已有 Web 游戏时，浏览器侧无需安装 `@advjs/types`。直接从 `@advjs/runtime` 导入 `defineAdvPlugin()`、`createAdvRuntime()` 及相关纯运行时类型即可：

```ts
import type {
  AdvRuntimeOptions,
  AdvRuntimePlugin,
  RuntimeProgram,
  RuntimeSnapshot,
} from '@advjs/runtime'
import { createAdvRuntime, defineAdvPlugin } from '@advjs/runtime'

const hostPlugin: AdvRuntimePlugin = defineAdvPlugin({
  name: 'harbor',
  version: '1.0.0',
})

export function startStory(
  program: RuntimeProgram,
  saved?: RuntimeSnapshot,
  options: Omit<AdvRuntimeOptions, 'program'> = {},
) {
  const runtime = createAdvRuntime({
    ...options,
    program,
    plugins: [hostPlugin, ...(options.plugins ?? [])],
  })
  if (saved)
    runtime.restore(saved)
  return runtime
}
```

### `*.adv.md` 模块类型

配合 `@advjs/core/vite` 的 `advScriptPlugin` 在 Vite 中直接导入 `.adv.md` 文件时（见[轻量运行时与 Web 游戏嵌入](/guide/runtime/embedding)），创建声明文件（如 `src/story.d.ts`）：

```ts
/// <reference types="@advjs/core/vite/client" />
```

此后导入的 `.adv.md` 会自动推导为 `RuntimeProgram`：

```ts
import harborProgram from './harbor.adv.md'
```

使用该声明需要项目 `devDependencies` 中已安装 `@advjs/core`。

## 推荐的 `tsconfig.json`

以下是面向 Vite / Vue 的 ADV.JS 项目最小推荐配置：

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "resolveJsonModule": true,
    "strict": true,
    "verbatimModuleSyntax": true,
    "noEmit": true,
    "skipLibCheck": true,
    "types": ["vite/client"]
  },
  "include": ["src", "adv.config.ts", "setups", "vite.config.ts"]
}
```

- `"resolveJsonModule": true` 用于在 `adv.config.ts` 等文件中直接导入 `adv/settings/game.json` 与 `adv/assets.json`；
- `"verbatimModuleSyntax": true` 要求类型导入显式写作 `import type`，避免类型导入泄漏到运行时打包产物；
- `"moduleResolution": "Bundler"` 与 Vite 及 ADV.JS 的子路径 `exports` 解析方式一致；
- 如果项目直接引用 `#advjs/*` 虚拟模块，按需添加 `"@advjs/types/client"` 到 `types` 或使用三斜线指令。

## 验证

在游戏项目根目录运行类型检查：

```bash
pnpm exec tsc --noEmit
pnpm exec vue-tsc --noEmit
```

纯 TypeScript 嵌入宿主只需运行 `tsc --noEmit`；包含 `.vue` 组件的完整客户端或自定义界面项目运行 `vue-tsc --noEmit`。

常见报错与处理方式：

- **导入 `*.adv.md` 报 `TS2307`（找不到模块）**：确认 `devDependencies` 已安装 `@advjs/core`，并在声明文件中加入 `/// <reference types="@advjs/core/vite/client" />`。
- **导入 `#advjs/*` 报 `TS2307`**：在声明文件中加入 `/// <reference types="@advjs/types/client" />`，或添加到 `compilerOptions.types`。
- **导入 `adv/settings/game.json` 或 `adv/assets.json` 报错**：在 `tsconfig.json` 中启用 `"resolveJsonModule": true`。
- **`adv check` 报 `ADV_RUNTIME_EXECUTABLE_SCRIPT`**：将可执行 TypeScript 逻辑从 `.adv.md` 移至运行时插件或宿主活动中。
