# 雾灯港 · 在 2D 游戏里嵌入 ADV.JS

[在线试玩《雾灯港》](https://advjs-fog-harbor.pages.dev/)。在邮局门口找到阿汐。你可以帮她引邮船进港，去东岸点灯或在南边的栈桥敲钟。两种信号会触发不同的结尾。也可以先谢绝，稍后再回来。

这个示例用原生 Canvas 2D 绘制地图，浏览器只按需加载 `@advjs/core/runtime` 和编译后的剧情。地图和输入都由示例负责。接入 Phaser、PixiJS 或已有游戏时，可以保留编译和剧情适配部分，换掉地图与界面。

## 运行

从仓库根目录执行。已有工作区依赖和 Core 构建产物时，只需最后一条命令。

```sh
pnpm install --frozen-lockfile
pnpm exec turbo run build --filter=@advjs/core
pnpm -C examples/2d-rpg dev
```

访问 [本地雾灯港](http://127.0.0.1:3357/)。右上角的问号可以随时查看地图操作。

- 点地面行走。亮点标出路线，青色圆环标出落点。红叉表示无法抵达，角色会继续原来的路线。
- 点黄色叹号或目标按钮自动前往。到达后，点亮起的按钮交谈、点灯或敲钟。点对白继续，出现选项时直接点选回答。
- 键盘支持方向键或 WASD 移动，E 互动。交谈时按 Tab 选择，回车确认，Esc 结束交谈。

## 接入步骤

1. 在 [harbor.adv.md](./src/harbor.adv.md) 编写对白、选择、`harbor/signal` 活动和结果条件。[Vite 配置](./vite.config.ts)在开发和生产构建时调用 [compileHarbor](./compile.ts)，编译错误会中止构建。
2. 在 [main.ts](./src/main.ts) 中查看 `talk()`。首次交谈或需要恢复进行中的剧情时，宿主才加载剧本和[运行时适配器](./src/quest.ts)。`run()` 串行处理指令，清空移动输入。对话框接管焦点，关闭后交还地图。
3. 运行时进入 `waiting-activity` 后，`frame()` 暴露请求 ID，宿主允许玩家继续走动。抵达目的地并互动时，`signal()` 核对当前请求与玩家位置，调用 `completeActivity()`。插件把结果写入剧情变量，剧本的 `when` 决定下一句，不需要在 UI 里判断台词。
4. [save.ts](./src/save.ts) 使用同一条本地记录保存位置、港口信号和未结束的剧情快照。刷新可恢复选项、待完成的活动或结果对白。剧本版本不兼容时保留有效地图状态，清除失效的剧情进度。右上角的重新开始按钮只重置本示例的记录。

`activityRollback` 允许恢复这次请求，因为地图只需重建可交互目标。接入发放奖励、消费物品等操作时，宿主还需自行处理幂等性。这里关闭了剧情历史和调试轨迹，未实现跨设备存档。

地图相关的 [map.ts](./src/map.ts)、[walker.ts](./src/walker.ts)、[scene.ts](./src/scene.ts) 与 [scenery.ts](./src/scenery.ts) 可整体替换。更多接入方式见[轻量运行时与 Web 游戏嵌入](../../docs/guide/runtime/embedding.md)。

## 验证

```sh
pnpm -C examples/2d-rpg typecheck
pnpm -C examples/2d-rpg build
pnpm exec vitest run tests/unit/runtime/2d-rpg.test.ts
pnpm exec playwright test --config examples/2d-rpg/playwright.config.ts
```

浏览器测试使用 Chromium 和 WebKit，对生产构建验证按需加载、输入与焦点、横竖屏、两种结果和刷新恢复。构建目录 `examples/2d-rpg/dist` 使用相对资源路径，可通过静态 HTTP 服务预览。
