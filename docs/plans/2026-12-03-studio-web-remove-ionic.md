# Studio Web 去 Ionic 与清理 Capacitor iOS 壳实施计划

日期：2026-12-03。

状态：已完成（2026-12-03，M0–M6 全阶段实施与 W1–W10 验收完成，见 `docs/reports/studio-web-remove-ionic.md`）。本文为权威实施计划，任务勾选项以实际构建、测试与截图证据为准；验收结果记录于 `docs/reports/studio-web-remove-ionic.md`。

执行交接：[执行提示词](./2026-12-03-studio-web-remove-ionic-handoff)。

## 完成目标（实施 Goal）

将 Web／PWA 版 ADV.JS Studio（`apps/studio`）彻底移出 `@ionic/vue`、`@ionic/vue-router` 与 `ionicons` 技术栈，统一迁移到仓库现有的 **Vue 3 + `vue-router` + Reka UI + UnoCSS + 自建 `S*` 组件层**，并退役已由原生 SwiftUI 接替的 Capacitor iOS 壳（`apps/studio/ios/` 与 `@capacitor/ios`）。

迁移完成后，`apps/studio` 满足：

- 源码、CSS 与依赖中不再包含 `@ionic/vue`、`@ionic/vue-router`、`ionicons` 及 `--ion-*` 运行时样式依赖；
- `apps/studio/ios/` 与 `@capacitor/ios` 已清理（`ios-templates/` 合规文件妥善迁入 `apps/studio-ios/` 或保留至原生 P8 吸收，不丢失隐私清单）；
- 现有全部功能路由、离线／云端创作流、游戏试玩、深浅色主题、中英文 i18n、响应式（390 px 移动端底栏 + Desktop 左侧栏）与无障碍交互无回归；
- `apps/studio` 全部单测、Playwright E2E、`vue-tsc`、生产构建、ESLint 与文档检查通过，且产物体积较 Ionic 基线有可量化的下降记录。

## 范围与边界

- **只重构 Web Studio UI 壳与组件层**：不改写 `@advjs/core`、`@advjs/parser`、`@advjs/assets`、`@advjs/agent`、`@advjs/client` 与游戏运行时逻辑；游戏试玩画面继续遵循[游戏 UI 规范](/about/design/game-ui)。
- **视觉体系不变**：继续遵循 [Studio 设计规范](/about/design/studio-design) 与 [Studio 组件规范](/about/design/studio-components)，保留移动优先布局、安全区适配与「晴空金章」设计 token（全部收束到 `--adv-*` 变量）。
- **图标体系统一**：不再引入未经仓库 catalog 审核的新包，图标统一改用已在 `pnpm-workspace.yaml` catalog 中的 `@iconify-json/ri`（与 ADV.JS 现有 Remix Icon 体系一致）配合 UnoCSS `presetIcons` 与 `<SIcon>` 封装。
- **原生 iOS 不在本计划范围**：`apps/studio-ios` 的剩余阶段（P3／P4 尾项与 P5–P8）继续以 [Studio iPhone／iPad 原生 App 实施计划](./2026-10-21-studio-native-ios) 为唯一权威入口，在具备 Xcode 与模拟器的 macOS 环境推进。
- **Capacitor Android 策略**：本计划先移除 Capacitor iOS 壳（`apps/studio/ios/`、`@capacitor/ios`、`cap:*:ios`、`release:ios`）；其余 `@capacitor/core`／`filesystem`／`haptics`／`keyboard`／`status-bar` 均已通过动态懒加载隔离在 `src/utils/capacitor.ts` 与 `src/utils/fs/CapacitorFsAdapter.ts`，是否一并移除 Android 壳在 M5 核实后按需执行，不阻断 Web 去 Ionic 主线。

## 已核实的代码基线（2026-12-03，基于 `dev`）

| 维度                                       | 基线现状                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 依赖 Ionic 的源码文件                      | `apps/studio/src/` 下共 `129` 个文件引用 `@ionic/vue`，`93` 个文件引用 `ionicons/icons`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| 页面与业务组件规模                         | `apps/studio/src/views/` 共 `40` 个页面文件；`apps/studio/src/components/` 共 `182` 个组件文件                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| 已有自建 `S*` 组件（`src/components/ui/`） | 已有 `14` 个：`SButton`、`SCard`、`SChip`、`SInput`、`SSelect`（已基于 `reka-ui`）、`SSegment`、`STabBar`、`SListItem`、`SFormField`、`SAvatar`、`SBadge`、`SEmpty`、`NavGroup`、`NavItem`                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Ionic 高频组件                             | `IonIcon`（461）、`IonButton`（380）、`IonItem`（292）、`IonLabel`（267）、`IonToolbar`（153）、`IonContent`（132）、`IonTitle`（127）、`IonHeader`（127）、`IonList`（112）、`IonButtons`（110）、`IonModal`（94）、`IonNote`（90）、`IonSelect`／`Option`（43／87）、`IonInput`（78）、`IonChip`（75）、`IonListHeader`（62）、`IonSpinner`（49）、`IonSegment*`（19／49）、`IonTextarea`（41）、`IonPage`（35）、`IonBackButton`（22）、`IonCard*`（19）、`IonItemSliding*`（18）、`IonRefresher*`（15）、`IonSearchbar`（12）、`IonFab*`（12）、`IonInfiniteScroll`（10）、`IonPopover`（9）、`IonToggle`（8）、`IonRadio`（8） |
| Ionic 命令式 Controller                    | 仅使用 3 种：`toastController`（148 处）、`alertController`（40 处）、`actionSheetController`（10 处）；无 `modalController`／`loadingController`／`popoverController`                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 路由与样式入口                             | `src/router/index.ts` 使用 `@ionic/vue-router`；`src/main.ts` 引入 `10` 个 `@ionic/vue/css/*.css`；`useSettingsStore.ts` 同时切换 `.dark` 与 `.ion-palette-dark`                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| 自动化测试基线                             | `apps/studio/src/__tests__/` 共 `106` 个单测文件；`apps/studio/tests/e2e/` 共 `63` 个 Playwright 用例（含 `205` 处 `ion-*` 选择器或 mock）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Capacitor iOS 遗留                         | `apps/studio/ios/`（P0 已确认从未对外分发）、`apps/studio/ios-templates/`（含 `PrivacyInfo.xcprivacy` 与 `Info.plist.patch.xml`，需保留给 `apps/studio-ios` P8）                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |

## 架构决策

1. **先补齐 `S*` 完整原语与 Overlay 服务，再分批切页，不搞「全仓一次性大改」**。迁移期间每完成一个批次都能独立通过 `vue-tsc`、单测与 E2E，保持主干随时可回归。
2. **标准 `vue-router` 取代 `@ionic/vue-router`**。`App.vue` 改用标准 `<RouterView>`；`TabsPage.vue` 复用统一的移动底栏（`STabBar`）+ 桌面左侧栏 + `<RouterView>`，去掉 `IonTabs`／`IonRouterOutlet` 与 `slot="bottom"` 兼容注释。
3. **无障碍 Overlay 全部基于 Reka UI**。`SModal`、`SDialog`（替代 `alertController`）、`SActionSheet`（替代 `actionSheetController`）、`SPopover`、`SToastHost`（替代 `toastController`）、`SToggle`、`SRadioGroup` 统一建立在已安装的 `reka-ui` 原语上，天然保证焦点陷阱、`Esc` 关闭、键盘导航与 ARIA 角色。
4. **图标层统一为 `<SIcon>` + `@iconify-json/ri`**。建立 `src/components/ui/SIcon.vue` 与集中图标映射表，将 93 个文件中的 `ionicons/icons` 按语义映射到 Remix Icon（UnoCSS `presetIcons` 按需生成纯 CSS SVG，零运行时 icon 字体包）。
5. **CSS Token 彻底去 `--ion-*` 耦合**。将 `src/theme/variables.css`、`global.css`、`shared.css` 及组件内所有 `--ion-*` 引用收束到 `--adv-*` 变量，暗色模式只保留 `html.dark` 单一开关；去掉 Ionic 的 10 份全局 CSS，补齐现代 CSS reset、safe-area（`env(safe-area-inset-*)`）与滚动容器样式。
6. **测试选择器同步升级为语义化定位**。随组件替换同步将 `src/__tests__/` 与 `tests/e2e/` 中的 `ion-*` 标签选择器／Ionic mock 迁移为 `role`、`data-testid` 或 Studio 自建组件接口，不以跳过测试换取绿灯。

## 分阶段任务

### M0：基线采集与合规保护

- [x] 在开始修改前采集并记录基线数据到 `docs/reports/studio-web-remove-ionic.md`：`pnpm -C apps/studio build` 产物总大小与主入口 chunk 大小、`vitest run` 通过数、关键 Playwright 烟雾用例结果。
- [x] 检查 `apps/studio/ios-templates/`（`Info.plist.patch.xml`、`PrivacyInfo.xcprivacy`），将其合规参考迁至 `apps/studio-ios/` 文档或目录后再清理旧壳，确保原生 P8 不丢参考材料。

### M1：补齐 `S*` 布局、控件、图标与 Overlay 基础设施

- [x] 布局原语：新增 `SPage`、`SHeader`、`SToolbar`、`SBackButton`、`SContent`（含安全区 padding 与独立滚动）、`SList`、`SListHeader`、`SSwipeActions`、`SPullRefresh`、`SInfiniteScroll`。
- [x] 表单与反馈原语：补齐 `STextarea`、`SToggle`、`SRadioGroup`、`SSearchbar`、`SSpinner`、`SFab`；完善现有 `SButton`、`SInput`、`SSelect`、`SChip`、`SCard`、`SSegment`、`STabBar`，确保自身零 Ionic / `--ion-*` 依赖。
- [x] Overlay 原语与命令式服务：基于 `reka-ui` 实现 `SModal`、`SPopover`，并提供 `useStudioToast`（队列与自动消失）、`showAlert`／`showConfirm`（支持 inputs 与破坏性按钮）、`showActionSheet`，在 `App.vue` 挂载统一宿主（`StudioOverlayHost`）。
- [x] 图标系统：引入 `@iconify-json/ri`（workspace catalog）到 `apps/studio`，新增 `SIcon.vue` 与 `src/components/ui/icons.ts` 语义映射，覆盖现有 93 个文件的全部常用图标。
- [x] 为新增基础组件与 Overlay 服务补齐单元测试（含键盘与无障碍属性测试）。

### M2：路由与全局应用壳去 Ionic

- [x] `src/router/index.ts` 从 `@ionic/vue-router` 切换至标准 `vue-router`。
- [x] `src/App.vue` 移除 `IonApp`／`IonRouterOutlet`，改用标准布局容器 + `<RouterView>` + `<StudioOverlayHost />`。
- [x] `src/views/TabsPage.vue` 移除 `IonPage`／`IonTabs`／`IonTabBar`／`IonTabButton`，改用响应式双导航（移动底栏 `STabBar` + 桌面左侧栏）+ `<RouterView>`。
- [x] 迁移 `LoginPage.vue`、`PrivacyPolicyPage.vue`、`ShortLinkRedirectPage.vue`、`ProjectSharePage.vue`、`CreatorPage.vue`、`MePage.vue` 及 `views/settings/*.vue`（6 个设置页）。

### M3：核心创作工作区与内容页去 Ionic

- [x] 迁移主工作台与编辑器页：`WorkspacePage.vue`、`EditorPage.vue`、`PlayPage.vue`、`WorldPage.vue`。
- [x] 迁移 `views/workspace/*.vue` 全部子页（章节、角色、场景、地点、音频、创作团队等）及 `views/me/*.vue`。
- [x] 迁移遗留／隐藏聊天路由页面（`ChatPage.vue`、`CharacterChatPage.vue`、`CharacterInfoPage.vue`、`CharacterDiaryPage.vue`、`GroupChatPage.vue`、`PlayerCreatorPage.vue`）或确认无入口页面的精简方案。

### M4：全部业务组件与 Controller 替换

- [x] 将 `src/components/` 下的弹窗、表单、列表与面板（含 `ProjectSettingsModal.vue`、`CharacterEditorForm.vue`、`ProjectOverview.vue`、`ManagedAgent*`、`Audio*` 等）全面迁出 `Ion*` 与 `ionicons`。
- [x] 将全仓 `toastController`、`alertController`、`actionSheetController` 调用全部替换为 `StudioOverlayHost` 命令式服务。
- [x] 同步更新受影响的单元测试 mock（移除 `vi.mock('@ionic/vue', ...)`）与 Playwright E2E 选择器（替换 `ion-*` 定位器）。

### M5：CSS 清理、依赖移除与 Capacitor iOS 壳退役

- [x] 移除 `src/main.ts` 中的 `IonicVue` 插件注册与全部 10 份 `@ionic/vue/css/*.css` 导入；`useSettingsStore.ts` 移除 `.ion-palette-dark` 切换。
- [x] 清理 `src/theme/` 与全部组件样式中的 `--ion-*` 变量和 `ion-*` 元素选择器，统一使用 `--adv-*` token，确认浅色与深色模式无缺失背景或对比度回退。
- [x] 从 `apps/studio/package.json` 移除 `@ionic/vue`、`@ionic/vue-router`、`ionicons`、`@capacitor/ios` 及 `cap:init:ios`／`cap:open:ios`／`cap:run:ios`／`release:ios` 脚本；删除 `apps/studio/ios/` 目录并更新 `pnpm-lock.yaml`（如根仓无其他包使用 Ionic，再清理 `pnpm-workspace.yaml` catalog 条目）。
- [x] 核实 `apps/studio/src/utils/capacitor.ts` 与 `CapacitorFsAdapter.ts`：若明确放弃 Capacitor Android 壳则一并移除剩余 `@capacitor/*` 依赖；若保留 Android 路线则保持懒加载隔离并确保纯 Web 构建不打入 Capacitor 运行时。

### M6：全量验证、文档更新与验收报告

- [x] 更新 [Studio 设计规范](/about/design/studio-design)、[Studio 组件规范](/about/design/studio-components)、[设计体系](/about/design/design-system)、`apps/studio/CAPACITOR.md`、`apps/studio/RELEASE.md` 与 `apps/studio/design-qa.md`，移除 Ionic 三层架构与 `--ion-*` 桥接说明。
- [x] 运行全套验证并写入 `docs/reports/studio-web-remove-ionic.md`（对比 M0 基线的产物体积、测试通过数、移动 390 px 与桌面 1280 px 浅／深色截图核验）。

## 必须留下证据的验收表

| 编号 | 检查项                 | 通过条件                                                                                                                                             |
| ---- | ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| W1   | 零 Ionic 残留          | `apps/studio` 源码、样式、测试与 `package.json` 中检索 `@ionic/vue`、`@ionic/vue-router`、`ionicons`、`--ion-`、`ion-palette-dark` 结果均为 0        |
| W2   | Capacitor iOS 退役干净 | `apps/studio/ios/` 与 `@capacitor/ios` 已移除；`apps/studio-ios` 原生工程及隐私清单参考不受影响                                                      |
| W3   | 类型与构建             | `pnpm -C apps/studio build`（含 `vue-tsc`）与根仓 `pnpm typecheck` 零报错通过                                                                        |
| W4   | 单元测试全绿           | `pnpm -C apps/studio test:unit -- --run` 全部通过，无跳过或残留 `@ionic/vue` mock                                                                    |
| W5   | 核心 E2E 回归          | `apps/studio/tests/e2e/` 核心创作流（新建项目、角色／场景／章节／音频编辑、创作团队、试玩、设置与深浅色切换）在 Chromium Playwright 下全部通过       |
| W6   | 产物体积对比           | 在验收报告中记录重构前后 `dist/` 总大小与首屏入口 JS／CSS 体积（gzip），无异常膨胀                                                                   |
| W7   | 双端响应式与深浅色视觉 | Playwright 截取 390 px（移动端底栏）与 1280 px（桌面左侧栏）在浅色与深色模式下的工作台、编辑、试玩、设置、登录页，无溢出、截断、透明弹窗或对比度问题 |
| W8   | 键盘与无障碍基础       | `SModal`／`SDialog`／`SActionSheet`／`SSelect` 支持 `Esc` 关闭、焦点管理与正确 ARIA role；交互控件触控目标满足规范                                   |
| W9   | 游戏试玩隔离           | Play 页内嵌 `@advjs/client` 游戏画布、对白、选项与游戏设置正常渲染，不因去掉 Ionic CSS 而塌陷或污染宿主主题                                          |
| W10  | 代码规范与文档         | `pnpm lint` 与 `pnpm docs:check` 通过；设计规范文档已与无 Ionic 实现同步                                                                             |

## 验证命令

```bash
pnpm --filter @advjs/studio test:unit -- --run
pnpm --filter @advjs/studio build
pnpm --filter @advjs/studio test:e2e
pnpm typecheck
pnpm lint
pnpm docs:check
```
