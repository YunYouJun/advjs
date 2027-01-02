# 雾灯港 · 在 2D 游戏里嵌入 ADV.JS

[在线试玩《雾灯港》](https://advjs-fog-harbor.pages.dev/)。这是[《窗边的来信》](../../demo/starter/README.md)的独立前传。天亮以前，末班邮船还困在雾里。船上有一封信，邮袋签上写着「云乐坊演示室 · 小云转交」。可小云天天都来，信却要交给今天第一次来的人。

在邮局门口找阿汐，去东岸点灯或到南边的栈桥敲钟。也可以先逛逛，稍后再回来。邮船靠岸后，点「送信给小云」，把信放在窗边。曾经通关的玩家可以从这一步继续。

送完信可以回港，也可以换作第一位来访者，打开《窗边的来信》。清晨的信号会在午后得到回应。两条引航路线都可以抵达《把光寄回明天》或《留一封未拆的信》。想试试另一个结局，点「重读来信」就能从拆信处重新开始。

这个示例用原生 Canvas 2D 绘制地图，浏览器只按需加载 `@advjs/runtime` 和编译后的剧情，开发期通过 `@advjs/core/vite` 编译 `.adv.md`。地图和输入都由示例负责。接入 Phaser、PixiJS 或已有游戏时，可以保留编译和剧情适配部分，换掉地图与界面。

## 运行

从仓库根目录执行。已有工作区依赖和 Core 构建产物时，只需最后一条命令。

```sh
pnpm install --frozen-lockfile
pnpm exec turbo run build --filter=@advjs/core
pnpm -C examples/2d-rpg dev
```

访问 [本地雾灯港](http://127.0.0.1:3357/)。右上角的问号可以随时查看地图操作。

### 扩展系统与扩展管理

点击右上角「扩展管理」按钮（拼图图标），可在桌面与手机视口下管理所有已安装扩展、查看权限标签与运行状态、导入自定义 JSON 扩展或一键全部停用。扩展开关与自定义定义保存在独立的本地存储键（`advjs:example:fog-harbor:extensions:1`），不会修改剧情分支或游戏存档（`advjs:example:fog-harbor:1`）。

内置三类示范扩展（均默认关闭，保留纯净港口体验；`VITE_HARBOR_GUIDE=1` 可让「引路灯」默认开启）：

| 扩展 ID          | 名称               | 声明权限                                                                      | 说明                                                     |
| ---------------- | ------------------ | ----------------------------------------------------------------------------- | -------------------------------------------------------- |
| `guide-lights`   | 引路灯             | `world:render`、`state:read`、`events:subscribe`                              | 引航阶段在可行走地面绘制通往灯塔与雾钟的像素灯路         |
| `harbor-compass` | 航向小地图         | `hud:widget`、`state:read`、`events:subscribe`                                | 展示像素坐标、最近目标方位/距离与港口缩略小地图          |
| `quest-tracker`  | 航行日志与辅助提示 | `world:render`、`map:markers`、`hud:widget`、`state:read`、`events:subscribe` | 标注目标名称与高对比辅助光环，显示步骤清单与互动事件计数 |

扩展架构位于 [src/extensions/](./src/extensions/)：

- **清单与生命周期**：`manifest`（`id`、`name`、`version`、`description`、`capabilities`、`defaultEnabled`）与 `setup` / `onUpdate` / `onRender` / `onEvent` / `dispose`。
- **能力边界**：只读冻结快照与事件（`state:read`、`events:subscribe`）、世界/前景层绘制（`world:render`）、结构化 HUD 组件（`hud:widget`）、地图标记与路径点（`map:markers`）。未声明权限的钩子或 API 调用会被直接拦截并抛出 `HarborPermissionError`。
- **故障隔离**：任意生命周期抛错时自动停用该扩展、清理其监听器/HUD/地图标记、记录异常阶段与信息，并提供「重试启用」入口，不中断主循环或其他扩展。
- **自定义声明式扩展**：支持粘贴或选择 `.json` 文件导入 `schemaVersion: 1` 的受控定义（可点「填入示例」体验），会校验权限声明、坐标边界、颜色格式与保留 ID；浏览器端明确拒绝执行 `.js`/`.mjs` 等本地脚本。

扩展开发与类型导出入口为 [src/extensions.ts](./src/extensions.ts)，内置示例见 [src/extensions/builtins/](./src/extensions/builtins/)。

### 地图操作

- 点地面行走。亮点标出路线，青色圆环标出落点。红叉表示无法抵达，角色会继续原来的路线。
- 点黄色叹号或目标按钮自动前往。到达后，点亮起的按钮交谈、点灯或敲钟。点对白继续，出现选项时直接点选回答。
- 键盘支持方向键或 WASD 移动，E 互动。交谈时按 Tab 选择，回车确认，Esc 结束交谈。读信时点「回到港口」或按 Esc 可暂停，之后点「继续读信」回到原处。

## 接入步骤

1. 在 [harbor.adv.md](./src/harbor.adv.md) 编写对白、选择、`harbor/signal` 活动和结果条件。[Vite 配置](./vite.config.ts)在开发和生产构建时通过 `@advjs/core/vite` 调用 [harborSource](./compile.ts)，编译错误会中止构建。
2. 在 [main.ts](./src/main.ts) 中查看 `talk()`。首次交谈或需要恢复进行中的剧情时，宿主才加载剧本和[运行时适配器](./src/quest.ts)。`run()` 串行处理指令，清空移动输入。对话框接管焦点，关闭后交还地图。
3. 运行时进入 `waiting-activity` 后，`frame()` 暴露请求 ID，宿主允许玩家继续走动。抵达目的地并互动时，`signal()` 核对当前请求与玩家位置，调用 `completeActivity()`。插件把结果写入剧情变量，剧本的 `when` 决定下一句，不需要在 UI 里判断台词。
4. [delivery.adv.md](./src/delivery.adv.md) 负责小云接信和两种信号的回响。[deliverySource](./compile.ts) 在构建时把它与 Starter 的 `letter.adv.md`、`ending.adv.md` 编成另一份独立剧本。读信沿用 Starter 的小云头像、变量初值和原作分支。资源随示例一起部署，进入场景才下载，无需启动 Starter 或访问其他站点。
5. [save.ts](./src/save.ts) 使用原有的本地记录保存位置、引航信号和当前剧情。港口和来信分别校验快照。首次发布的港口剧本只改了台词，适配器仅对[已验证的旧版](../../tests/fixtures/harbor/v1.adv.md)更新剧本引用，再交给运行时校验。其他不兼容的快照会从对应段落重新开始，保留有效地图状态。右上角的重新开始按钮只重置本示例的记录。

`activityRollback` 允许恢复这次请求，因为地图只需重建可交互目标。接入发放奖励、消费物品等操作时，宿主还需自行处理幂等性。港口不保留历史，来信保留上一个停顿，让玩家刷新后仍能对照上文作选择。存档仅保存在当前浏览器，与 Starter 独立。

地图相关的 [map.ts](./src/map.ts)、[walker.ts](./src/walker.ts)、[scene.ts](./src/scene.ts) 与 [scenery.ts](./src/scenery.ts) 可整体替换。更多接入方式见[轻量运行时与 Web 游戏嵌入](../../docs/guide/runtime/embedding.md)。

## 验证

```sh
pnpm -C examples/2d-rpg typecheck
pnpm -C examples/2d-rpg build
pnpm exec vitest run tests/unit/runtime/2d-rpg.test.ts tests/unit/runtime/harbor-extensions.test.ts
pnpm exec playwright test --config examples/2d-rpg/playwright.config.ts
```

浏览器测试使用 Chromium 和 WebKit，对生产构建验证按需加载、输入与焦点、横竖屏、交接、两种结局和刷新恢复。构建目录 `examples/2d-rpg/dist` 使用相对资源路径，可通过静态 HTTP 服务预览。
