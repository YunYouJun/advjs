# 插件与活动

运行时插件采用接近 Vite/Pinia 的普通对象 API。`defineAdvPlugin()` 只提供类型推导，不创建容器类或隐藏生命周期。

## 定义插件

```ts
import { defineAdvPlugin } from '@advjs/core'

export function starMap(options: { tolerance?: number } = {}) {
  return defineAdvPlugin({
    name: 'star-map',
    version: '1.0.0',

    // 浏览器入口由 Vite 静态导入；相对路径以项目根目录为基准。
    client: {
      module: './runtime-plugins/star-map',
      export: 'starMap',
      options: { ...options },
      activities: {
        compare: {
          module: './runtime-plugins/StarMapActivity.vue',
          export: 'default',
        },
      },
    },

    actions: {
      mark({ state }, args) {
        state.variables.lastMark = args.value ?? null
      },
    },

    nodes: {
      compare({ activity, node }) {
        activity('compare', {
          tolerance: options.tolerance ?? 0.8,
          ...node.data,
        })
      },
    },

    activities: {
      compare({ state, input }, result) {
        const value = result as { matched?: boolean, score?: number }
        state.variables.starMatched = value.matched === true
        state.variables.starMatchScore = value.score ?? 0
        state.variables.lastTolerance = input.tolerance ?? null
      },
    },

    // 默认 supported；确实无法恢复的外部活动必须显式声明。
    activityRollback: {
      compare: 'supported',
    },
  })
}
```

短名称会注册为 `star-map/mark`、`star-map/compare`。插件名和能力名使用小写字母、数字与连字符；重复插件、重复能力、缺失插件和版本不匹配都会在 Runtime 创建时立即报错。

节点和动作必须同步执行，只能修改 Runtime 提供的 JSON draft。网络、计时器、文件、DOM、音频或复杂 UI 属于宿主活动，不应放入状态转移处理器。

`client` 是 ADV.JS Client / Vite 插件自动重建插件所需的静态工厂描述，不包含可执行字符串。Vite 会生成普通 `import` 并调用对应工厂，因此闭包不会经过 JSON 序列化，也不需要 `eval` 或 `new Function`。在浏览器、Node 或测试中直接调用 `createAdvRuntime({ plugins })` 的宿主不要求该字段；通过 ADV.JS Client 自动组装的插件应提供它。包插件通常把 `module` 写成包名，本地插件可写相对项目根目录的路径。自行管理 UI 的接入见[轻量嵌入](./embedding)，网络生成对白的活动示例见 [AI 接入](/ai/web-game-integration)。

`client.activities` 同样只描述静态模块。键是插件内的活动短名称，最终注册为完整的 `plugin-name/activity-name`。Vue renderer 接收只读 `activity` prop，并通过 `complete` 或 `back` 事件返回纯 JSON 或回退：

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

发布 Vue renderer 时可以把原始 SFC 作为包子路径导出，让使用方 Vite 负责编译；Runtime 工厂仍由 unbuild 输出为纯 TypeScript/JavaScript，不把 Vue 引入 Core。`@advjs/plugin-interactions` 使用的包结构如下：

```json
{
  "exports": {
    ".": "./dist/index.mjs",
    "./client/*": "./client/*"
  },
  "files": ["dist", "client"],
  "peerDependencies": { "vue": "^3.5.0" }
}
```

renderer 名称冲突会在 Client 初始化时失败。renderer 缺失时，开发环境提供 JSON 调试表单；生产环境不会伪造活动结果，Runtime 保持 `waiting-activity`，玩家只能回退到已有 checkpoint。

## 安装与声明依赖

```ts
export default defineAdvConfig({
  plugins: [starMap({ tolerance: 0.82 })],
  gameConfig: {
    requiredPlugins: {
      'star-map': '1.0.0',
    },
  },
})
```

`requiredPlugins` 会写入 Program。浏览器、CLI 或 Studio 未安装对应版本时会在开始执行前失败；`adv check` 还会静态检查未知节点和动作能力。

## 从 Markdown 请求活动

````adv
```yaml
type: activity
use: star-map/compare
input:
  stars: 7
  hint: 对齐最明亮的三颗星
```
````

执行到该节点时：

1. 插件节点调用 `activity()`；
2. Runtime 进入 `waiting-activity`，在 `pendingActivity` 保存纯 JSON 输入并发出 `activity.request`；
3. 浏览器渲染互动 UI，或 CLI 接收结构化 JSON；
4. 宿主调用 `runtime.completeActivity(result)`；
5. 注册的活动完成处理器把纯 JSON 结果写入变量，Runtime 继续到下一节点。

等待活动时，普通 `next()` 会返回 `ADV_RUNTIME_ACTIVITY_PENDING`，因此活动不会被误跳过。活动完成前会建立 checkpoint，`back()` 可以回到待处理状态。

back/forward/restore 恢复到支持恢复的等待活动时，会重新发出带 `resume: true` 的 `activity.request`。宿主应重建界面，但不得重复已提交的外部副作用。若活动无法安全恢复，插件应声明 `activityRollback: { activityName: 'unsupported' }`；Runtime 会以 `ADV_RUNTIME_ACTIVITY_ROLLBACK_UNSUPPORTED` 拒绝恢复到该等待状态，包括 `restore(snapshot)`，不只是阻止回退到 checkpoint。已完成活动后的稳定快照可以按正常规则恢复。

CLI 示例：

```bash
adv play activity '{"matched":true,"score":0.91}' \
  --session-id story-1 --json
```

## 参考互动插件

`@advjs/plugin-interactions` 提供四个小型参考实现：

- `starMap()`：注册 `star-map/compare`，写入 `starMatched` 和 `starMatchScore`；
- `civilization()`：注册 `civilization/initialize`，写入文明对象和 `civilizationLevel`；
- `dice()`：注册 `dice/check` 桌上检定活动（支持 `1d20` 等骰式、修正值与 DC/模式判定），写入 `diceRoll`、`diceTotal`、`dicePassed` 和 `diceOutcome`；
- `randomEncounter()`：注册 `encounter/random` 随机遭遇活动（支持权重池、变量白名单与 `maxDelta` 限幅），写入 `encounter`、`encounterId`、`encounterOutcome` 和 `encounterHistory`。

它们用于官方示例验证通用活动接口，不把具体小游戏规则写入 Core。证物、路线锁、战斗和小游戏也应优先以独立插件组合变量、条件、动作和活动，而不是扩大基础运行时 API。

参考插件已经内置客户端工厂描述，所以使用侧仍只有 `plugins: [starMap(), civilization(), dice(), randomEncounter()]`（按需选用），不需要额外注册浏览器入口。

3D 地图的渲染层和游戏规则可以分别复用与定制，见 [Three.js 与游戏地图](./three)。
