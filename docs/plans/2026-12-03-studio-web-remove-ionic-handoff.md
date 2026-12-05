# Studio Web 去 Ionic 执行交接

目标、任务和完成标准以[主计划](./2026-12-03-studio-web-remove-ionic)为准；本页只提供可复制的启动提示词，不维护第二份验收清单。

```text
在当前仓库实施 Web／PWA 版 ADV.JS Studio（apps/studio）去 Ionic 重构与 Capacitor iOS 壳退役。

先阅读根目录 AGENTS.md、docs/plans/2026-12-03-studio-web-remove-ionic.md、docs/about/design/studio-design.md 与 docs/about/design/studio-components.md，并核对当前 Git 分支与工作区状态。

按主计划的 M0–M6 分阶段推进：
1. M0 先记录当前构建体积、Vitest 与 Playwright 基线到 docs/reports/studio-web-remove-ionic.md，并妥善保留 apps/studio/ios-templates/ 合规参考。
2. M1 补齐 apps/studio/src/components/ui/ 的 S* 布局、表单、图标（@iconify-json/ri + UnoCSS presetIcons）与基于 reka-ui 的 Overlay 原语及命令式 Toast／Alert／ActionSheet 服务，补齐组件单测。
3. M2–M4 分批迁移路由、TabsPage、全部视图页、业务组件与测试中的 Ionic 依赖及 ion-* 选择器，每完成一批运行单测与 vue-tsc 保持绿灯。
4. M5 移除 Ionic CSS／插件／依赖与 apps/studio/ios/，清理 --ion-* 变量为 --adv-* token。
5. M6 同步更新设计文档，运行全量单测、构建、Playwright E2E、typecheck、lint 与 docs:check，并完成 390 px / 1280 px 浅深色截图走查（截图不提交仓库，按规范写入验收报告）。

主计划中的范围、架构决策与 W1–W10 是唯一验收标准。不修改游戏运行时与原生 apps/studio-ios 业务逻辑；保留无关改动。常规技术选型自主推进，遇到需要产品拍板的边界（如是否一并移除 Android Capacitor 依赖或废弃未注册路由页）再询问用户。W1–W10 全部留证通过后才能标记完成。
```
