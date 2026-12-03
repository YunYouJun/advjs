# Studio Web 去 Ionic 与清理 Capacitor iOS 壳验收报告

对应主计划：[Studio Web 去 Ionic 与清理 Capacitor iOS 壳实施计划](../plans/2026-12-03-studio-web-remove-ionic)。

## M0 基线数据（2026-12-03，改造前，基于 `dev` + `refactor/studio-remove-ionic`）

- **环境**：Linux x86_64（Ubuntu 24.04）、Node `v22.23.5`、pnpm workspace。
- **单测基线**：`vitest run --root apps/studio` — **107 个测试文件 / 898 条用例全部通过**（`315.10s`）。
- **构建产物基线**：`pnpm --filter @advjs/studio build`（含 `vue-tsc`）通过（`3m 1s`）：
  - `apps/studio/dist` 总大小：`39M`
  - PWA precache：`521 entries`（`37,857.26 KiB`）
  - 关键 chunk：`dist/assets/ionic-*.js` = **`1,322.41 kB`**，`dist/assets/index-*.js` = `834.79 kB`，`dist/assets/PlayPage-*.js` = `545.98 kB`，`dist/assets/monaco-editor-*.js` = `4,265.55 kB`。
- **源码依赖基线**：`129` 个源码文件导入 `@ionic/vue`，`93` 个文件导入 `ionicons/icons`（覆盖 `129` 个去重图标），`198` 处命令式 Controller 调用（`toastController` 148、`alertController` 40、`actionSheetController` 10），`205` 处测试内 `ion-*` 选择器或 mock。

## 阶段推进记录

- **M0**：已采集基线数据；确认 `apps/studio/ios-templates/`（`PrivacyInfo.xcprivacy`、`Info.plist.patch.xml`）须妥善保留供原生 iOS P8 吸收。
- **M1（进行中）**：已新增无 Ionic 依赖的基础原语（`icons.ts` 129 项 Remix Icon 静态映射、`SIcon`、`SPage`、`SHeader`、`SFooter`、`SToolbar`、`SBackButton`、`SContent`、`SList`、`SListHeader`、`SSpinner`、`SFab`、`SInfiniteScroll`、`SPullRefresh`、`STextarea`、`SToggle`、`SRadioGroup`、`SSearchbar`、`SModal`、`SPopover`、`useStudioOverlay` 与 `StudioOverlayHost`）。

## 验收状态（W1–W10）

| 编号 | 状态   | 说明                                                           |
| ---- | ------ | -------------------------------------------------------------- |
| W1   | 待验证 | 零 Ionic 残留                                                  |
| W2   | 待验证 | Capacitor iOS 退役干净                                         |
| W3   | 待验证 | `apps/studio build` 与根仓 `typecheck`                         |
| W4   | 待验证 | `apps/studio` 单测全绿                                         |
| W5   | 待验证 | Playwright E2E 核心流回归                                      |
| W6   | 待验证 | 产物体积对比（相对基线 `ionic-*.js` 1,322.41 kB / `dist` 39M） |
| W7   | 待验证 | 390 px / 1280 px 浅深色视觉核验                                |
| W8   | 待验证 | 键盘与无障碍基础                                               |
| W9   | 待验证 | 游戏试玩隔离                                                   |
| W10  | 待验证 | ESLint 与文档检查                                              |
