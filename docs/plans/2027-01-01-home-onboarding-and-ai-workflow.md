# 首页上手引导与 AI 辅助快速开发演示设计方案

2027-01-01 · 已完成并本地验证 · 适用于文档站中英文首页（`docs/index.md`、`docs/en/index.md` 及 `docs/.vitepress/theme/components/home/`）。

本方案旨在解决当前首页“展示内容丰富，但首次访客不清楚如何上手以及如何用 AI 快速开发”的认知断层。在保留现有六套世界皮肤与可玩剧本核心魅力的前提下，通过首屏舞台下方的细线换乘索引、四幕因果联动动画工作流、试玩区轻量首触引导与下半页能力清单收拢，让新访客在 30 秒内看懂从哪开始、AI 如何介入，以及如何发布或嵌入已有游戏。第 4 节的 5 项审美与交互决策已拍板，第 3 节按拍板结论更新为可直接实施的规格。

## 1. 现状诊断与设计目标

结合当前 `AdvHome.vue` 的 8 个区块与交互实现，存在以下 5 个体验痛点：

1. **展示多于指引**：前两屏（`HomeHero` 与 `HomeScriptDemo`）全力证明“引擎能做什么”，新访客很难快速判断自己应该装 CLI、开 Editor，还是把无头 Runtime 嵌入已有项目。
2. **工作流缺少因果可视化**：`HomeWorkflow.vue` 目前只有 3 步纯黑框命令行打字机，看不出“一句话 Prompt → 生成 Markdown 项目 → `adv_validate` 自动校验 → Editor 热刷新试玩 → 部署链接”的真实形态变化。
3. **AI 快速开发路径未具象化**：多客户端安装（`codex`、`claude-code`、`cursor`）、无 MCP 时的 `adv context` 兜底，以及各 Skill（`adv-create`、`adv-story-edit`、`adv-debug`、`adv-review`、`adv-theme`）的分工在首页上只是一排缺少说明的链接。
4. **试玩区首触门槛**：`HomeScriptDemo.vue` 同时承载源码树、舞台、`Vue / TS`、`RuntimeProgram`、`幕后`、`AI`、环游票与彩蛋，缺少克制的首次操作提示。
5. **下半页信息密度偏高**：`HomeCapabilities.vue` 默认铺开全部 28 项能力，稀释了页面下半段的呼吸感与阅读节奏。

设计遵循 4 条硬约束：

- **沿用既有视觉语法，不引入第二套 UI 系统**：严格复用 `home.scss` 与 `skins.scss` 中的 token（`--vp-c-brand-*`、`--h-ink`、`--h-cyan`、`--h-lamp`、`--h-story`、`--h-system`、`--h-mono`、`--h-ease`）及原语（`.h-card`、`.h-ink`、`.h-seg`、`.h-anchor`、`.h-hud`），自动适配 `tram`、`scifi`、`romance`、`fantasy`、`book`、`life` 六套皮肤及亮/暗双模式。唯一新增的 token 是内层小圆角 `--h-radius-sm`（见 3.2 的“皮肤与材质”）。
- **零新增重型依赖，严守首屏构建守卫**：全部动画由纯 Vue 状态与 CSS/SVG transitions、keyframes 实现，不引入外链视频、Lottie 或违反 `docs/.vitepress/config/home-chunk-guard.ts` 的模块（禁止在首屏静态引入 `shiki`、`mermaid`、`@advjs/parser`、`@advjs/ai` 等）。
- **无障碍与克制动效**：完整支持 `prefers-reduced-motion: reduce`（静态定格至可读终态）、键盘导航、ARIA `tablist` / `tabpanel` / `aria-expanded` 语义，并在视口外通过 `useInView` 自动暂停动画。
- **兼容全部既有 E2E 与单测契约**：保持 `HomeHero` 主入口选择器、`#script` / `#play` / `#workflow` / `#compose` / `#cast` / `#features` 锚点，以及 `data/capabilities.ts` 数据完整性不变。

## 2. 首页信息架构调整（`AdvHome.vue`）

调整后的区块顺序与节奏如下：

```text
1. HomeHero          保持 6 套皮肤开场舞台与 3 个入口不变（零回退）
2. HomeStartStrip    新增：贴附在舞台下沿的细线三路线换乘索引（不是独立区块，不是卡片墙）
3. HomeScriptDemo    增强：在 .demo 上方增加可关闭的轻量首触引导 HomeDemoGuide
4. HomeWorkflow      重构升级：四幕双栏因果联动动画演示 + AI 客户端切换 + Skill 速览
5. HomeModular       联动：响应导引条的「嵌入已有 Web 游戏」跳转并自动切至 embed 标签
6. HomeCast          保持 @speaker 叙事风，微调副标题使其承接 #workflow 而非重复
7. HomeCapabilities  收拢降噪：默认展示 12 项（剧本与播放器 8 项 + 六站互动 4 项），其余折叠
8. HomeEcosystem     保持不变
9. HomeFinale        保持不变
```

相关文档与前置计划参考：[快速开始](/guide/quick-start)、[AI 工作流](/ai/)、[MCP Server](/ai/mcp)、[Skills 目录](/ai/skills/)、[项目格式](/ai/formats)、[Web 游戏 AI 接入](/ai/web-game-integration)及[首页 AI 模式 P0 计划](/plans/2026-10-22-home-ai-mode-p0)。

## 3. 核心模块详细设计

### 3.1 舞台下沿三路线换乘索引（`HomeStartStrip.vue`）

**位置（已拍板，决策 1）**：采用方案 A，放在 `HomeHero` 之后、`#script` 之前，但视觉上作为舞台的“站牌脚注”贴附在舞台下沿，而不是一个新区块。它不使用 `.h-section`、不设锚点标题，`#script` 的 `152px` 顶部留白保持不变，使开场舞台到试玩区仍是一次完整的呼吸；索引条读作舞台的一部分，不在两者之间插入第三个视觉段落。

**尺寸与间距**：

- 宽度与 `.h-section` 内容区一致：`max-width: calc(var(--h-max) + var(--h-gutter) * 2)`，左右内边距 `var(--h-gutter)`，与下方各区块左缘对齐。
- 与舞台下沿间距：桌面 `margin-top: 20px`，`< 640px` 为 `16px`。
- 桌面（`>= 960px`）：单行三格，整条高度 `64px`，每格内边距 `12px 16px`，格间以 `1px` 竖向分隔线隔开。
- `640px–959px`：保持三格单行，隐藏副标题，高度 `52px`。
- 移动端（`< 640px`）：三项纵向堆叠，每项 `min-height: 48px`，隐藏副标题，整条约 `146px`。

**材质与视觉重量**：

- 不用 `.h-card`，不填底色、不加阴影、不设圆角：仅上下两条 `1px solid var(--vp-c-divider)` 细线，读作时刻表的一行或编辑部目录条。其视觉重量必须低于舞台内的搪瓷站牌（`.h-sign`），也低于下方任何 `.h-card`。
- 每格结构：编号（`.h-hud`，`--vp-c-brand-1`）→ 标签（`--h-system`，`15px`，`600`，`--vp-c-text-1`）→ 副标题（`13px`，`--vp-c-text-2`，单行省略）→ 右侧 `→`（`--vp-c-text-3`）。
- 悬停：底色 `--vp-c-default-soft`，`→` 变为 `--vp-c-text-1` 并右移 `3px`（`200ms var(--h-ease)`），编号改为 `--vp-c-text-1`，避免浅色皮肤在灰底上品牌色小字对比度不足。焦点：沿用 `.adv-home :is(button, a):focus-visible` 的品牌色描边。
- 语义：`<nav aria-label="从这里开始">` 内的 `<ol>`；中文 `aria-label` 为 `从这里开始`，英文为 `Start here`。

**三条路线**（标签以动作命名，避免与舞台 `pitchTabs` 的叙述性标题重复）：

- `01 · AI 快速开发` — 副标题：`CLI + Skills + MCP，从一句话生成并上线` → 平滑滚动至 `#workflow`
- `02 · 先试玩再看源码` — 副标题：`点对白看 .adv.md 实时联动` → 调用 `play()` 聚焦 `#play`
- `03 · 嵌入已有 Web 游戏` — 副标题：`只取无头 Runtime + JSON（约 8 KiB）` → 通过 `provide` / `inject`（或共享 composable 状态）将 `HomeModular` 切换至 `embed` 并平滑滚动至 `#compose`

索引条位于 `.h-skinned` 之外，不随皮肤重绘，只通过 `--vp-c-*` token 随皮肤换色，不会在皮肤切换或水合前闪烁。`prefers-reduced-motion: reduce` 下平滑滚动改为立即跳转。

### 3.2 四幕同步动画引导与 AI 快速开发工作流

涉及文件：`HomeWorkflow.vue`、`HomeWorkflowStage.vue` 与 `data/workflow.ts`。

#### 区块头部

- 锚点保持 `{#workflow}`。
- 中文标题：`四步，用 AI 做一部游戏`（英文：`Four steps to a game, with AI`）。标题在 `1280px` 宽度下必须单行（中文不超过 12 个字），否则挤占单屏高度。
- 导语：`Agent 负责起草与校验，你负责取舍与精修；也可以在本地 Editor 直接手写。`（不超过两行）。
- 本区块 `.h-head` 的 `margin-bottom` 桌面收紧为 `28px`（移动端保持 `28px`），由下方双栏顶边承担分隔。

#### 控件分布（取消独立工具栏行）

为满足单屏密度，原方案中的独立工具栏行拆进两栏顶部，不再单独占一行：

- 左栏顶部：复用 `HomeSegmented.vue` 提供 4 个客户端切换项 `Codex` | `Claude Code` | `Cursor` | `无 MCP`（英文：`No MCP`）。不在分段按钮里写 `(adv context)`，由舞台顶栏徽章 `context` 与 Zone A 内容说明；窄于内容宽度时分段控件内部横向滚动，不换行。
- 右栏舞台顶栏右侧：当前步骤编号 `01 / 04`（`.h-hud`）与暂停/继续按钮（`暂停演示` / `继续演示`；一轮播放结束后变为 `重播演示`）。

#### 双栏布局

- `>= 960px`：`grid-template-columns: minmax(0, 5fr) minmax(0, 7fr)`，`gap: 32px`，`align-items: start`。5 : 7 保证左栏在 `960px` 时仍能单行容纳 4 个客户端分段，右栏画布约 `680px × 240px`，足够承载 Scene 03 的左右分屏。
- `< 960px`：纵向堆叠，顺序为分段控件 → 步骤 → 舞台。

**左栏：4 张可交互步骤卡片**

- `01` **安装与接入 Agent**（`Setup`）：初始化标准项目，并为所选客户端自动安装 Skills 与 MCP（选择 `无 MCP` 时展示 `adv init` + `adv context` 的零 MCP 方案）。
- `02` **一句话起草并校验**（`Draft & Validate`）：发送自然语言 Prompt 触发 `adv-create`，自动生成 `world.md`、角色卡、`.adv.md` 章节并执行 `adv_validate`。
- `03` **本地精修与持续协作**（`Refine & Playtest`）：启动 `adv editor .` 实时试玩；Agent 使用 `adv-story-edit`、`adv-review`、`adv-art` 或 `adv-theme` 改稿时自动热刷新，遇本地未保存改动先提示冲突、不静默覆盖。
- `04` **检查构建并分享**（`Check & Ship`）：运行 `adv check`、`adv build` 与 `adv deploy --provider cloudflare-pages`，生成可公开访问的静态 Web 游戏链接。

步骤卡沿用现有 `.step` 样式：非当前步只显示编号与标题（约 `52px`），当前步展开说明（不超过两行），左侧 `3px` 品牌色竖条标记当前步。移动端（`< 640px`）步骤改为单行 4 格步进条（每格 `min-height: 48px`，只显示编号，当前格附标题），当前步标题与说明显示在步进条下方，以节省纵向高度。

**交互逻辑（已拍板，决策 4）**：

- 组件进入视口（`useInView`，阈值 `0.35`）且未开启 `prefers-reduced-motion` 时，从 `01` 开始**自动顺序播放一轮**（`01 → 04`），在 `04` 的终态停住，**不循环**。
- 每步在 Zone A 打字完成且 Zone B 场景落定后，再停留 `2800ms` 供阅读，然后推进下一步；停留期间在当前步骤底边播放线性进度条。单步总时长约 `4.6s–5.4s`，整轮约 `20s`。
- 用户点击任意步骤、切换客户端或点击暂停后，立即停止自动推进并固定在当前步；点击步骤会从头重播该步场景。
- 离开视口或页面进入后台（`document.hidden`）时暂停计时，回到视口后从原进度继续，不重置到 `01`；一轮播放结束后不会因再次进入视口而重新开始，需点击 `重播演示`。

**右栏：双区同步舞台（`HomeWorkflowStage.vue`）**

舞台由上下两块并列面板组成（中间 `gap: 12px`），在两个视口下均为上下分栏：

1. 上块 `.h-ink` 终端面板 = 顶栏 + Zone A；
2. 下块 `.h-card` 因果画布 = Zone B。

两块都是 `.h-section` 内的一级面板，不做圆角嵌套，圆角直接继承各皮肤对 `.h-ink` / `.h-card` 的设置。

- **顶栏**（高度 `40px`）：模拟工作区路径 `~/rain-letter` + 当前客户端徽章（`codex` / `claude-code` / `cursor` / `context`）+ 步骤编号与暂停按钮 + 复制按钮（`复制命令`；步骤 02 显示 `复制 Prompt`）+ 重播当前幕图标按钮。路径与徽章文字使用 `--h-mist-2`，不使用 `--h-mist-3`（见“皮肤与材质”）。
- **Zone A（命令 / Prompt 区，固定高度 `112px`，最多 4 行）**：
  - 复用 `HomeTypewriter.vue`（固定模式或减弱动效下直接静态显示），输出与[快速开始](/guide/quick-start)事实源一致的命令：

    ```bash
    adv init rain-letter --template default --name 雨夜来信
    adv agent install --client codex --skills default --mcp
    adv doctor . --client codex
    adv editor .
    adv check
    adv build
    adv deploy --provider cloudflare-pages --project rain-letter
    ```

  - 每步在 Zone A 中不超过 4 行；`< 640px` 时命令行 `white-space: pre` 并在 Zone A 内横向滚动，不折行，保证高度不随步骤变化。
  - 在 `无 MCP` 模式下，步骤 01 切换为 `adv init` 与 `adv context --chapter 1`；步骤 02 展示带 `对 Agent 说` 标签的 Prompt 气泡（Prompt 为正文，可折行，不超过 3 行）。
- **Zone B（因果联动视觉画布，固定高度：桌面 `240px` / 移动 `210px`，确保零布局偏移）**：通过 `<Transition name="wf-scene" mode="out-in">` 切换 4 幕声明式 SVG / HTML 微场景，key 绑定 `(activeStep, replayNonce, client)`。各 Beat 时间为该幕内的起止时刻，整幕在 `1800ms` 内落定。

**Scene 01 — 项目骨架与 MCP 握手动画**

- Beat 1（`0–600ms`）：左侧微型文件树逐行点亮（`adv.config.json` → `adv/world.md` → `adv/characters/` → `adv/chapters/`），行间隔 `120ms`。
- Beat 2（`600–1400ms`）：右侧拓扑图从当前客户端节点（`Codex` / `Claude Code` / `Cursor`）发出一次品牌色连线脉冲，穿过 `MCP Server` 与 `Skills`；若选择 `无 MCP`，则演示 `adv context → Markdown 上下文块 → 任意对话窗口` 的单向导出动画。
- Beat 3（`1400ms+`）：状态徽章落定为 `adv doctor ✔ · 12 resources ready`。

**Scene 02 — Prompt 驱动 Markdown 生成与自检动画**

- Beat 1（`0–500ms`）：顶部迷你 Prompt 胶囊向下方 3 张文件卡（`world.md`、`xiaoyun.character.md`、`01-rain.adv.md`）发出一次生成脉冲。
- Beat 2（`500–1400ms`）：展开 `01-rain.adv.md` 预览片，手工 token 着色的 4 行 AdvScript 逐行淡入（行间隔 `120ms`，不引入 `shiki`）：

  ```adv
  ---
  @xiaoyun
  > 雨点敲在窗沿，桌上放着一封未拆的信。
  - 拆开信封 -> #open
  ```

- Beat 3（`1400ms+`）：底部 `adv_validate` 诊断条滑入，从检测中态切换为 `0 errors · 2 endings reachable ✔`。

**Scene 03 — AI 局部改稿与本地 Editor 热刷新动画**

- 桌面画布内左右分屏（diff 面板 5 : 缩微舞台 7）；`< 640px` 改为上下分屏（diff 在上约 `90px`，缩微舞台在下）。
- Beat 1（`0–600ms`）：左侧显示 `adv-story-edit` 提案 diff（删除行与新增行分别以 `-` / `+` 前缀和淡红 / 淡绿底区分，新增 `+ > 檐角的风铃忽然响了一声。`）并附带 `0 errors gate ✔`。
- Beat 2（`600–1300ms`）：一次水平同步光标穿过中间分割线，右侧缩微舞台对话框切换为新台词，右上角点亮 `Hot Reload · 127.0.0.1`。不做背景氛围变化，避免同一时刻出现两个运动焦点。
- Beat 3（`1300ms+`）：底部小标签依次亮起 `adv-review` / `adv-art` / `adv-theme`（间隔 `120ms`），示意多轮精修。

**Scene 04 — 静态构建与可分享链接生成动画**

- Beat 1（`0–900ms`）：三段流水线胶囊依次点亮 `adv check ✔` → `adv build ✔` → `adv deploy ✔`（间隔 `300ms`）。
- Beat 2（`900–1800ms`）：下方浮现静态浏览器预览卡片，地址栏打字显示 `https://rain-letter.pages.dev`，卡片内展示《雨夜来信》缩微封面与 `Static Web Game · No LLM key needed for players` 标签，强调“AI 辅助创作，纯静态运行，玩家端零模型费用”。

#### 动效气质（已拍板，决策 4）

整体基调为“冷静、有叙事感、无廉价霓虹发光”，以下规则适用于 Zone A、Zone B、步骤进度条与 3.3 的首触引导：

- 缓动统一使用 `--h-ease`（`cubic-bezier(0.2, 0.7, 0.2, 1)`，减速入场），不使用弹簧、回弹或缩放过冲；进度条使用 `linear`。
- 时长：元素入场 `240ms–320ms`（`opacity` + 最多 `4px` 位移）；逐行 / 逐项错峰 `120ms`；场景切换 `out-in` 为淡出 `160ms`（仅 `opacity`）+ 淡入 `240ms`（`opacity` + `translateY(4px)`）；打字速度沿用 `16ms/字`。
- 脉冲克制：每个 Beat 最多一次脉冲，为沿路径移动一次的 `2px` 线段或圆点（`stroke-dashoffset`，`600ms–700ms`），不透明度不超过 `0.9`；禁止 `box-shadow` / `drop-shadow` / `filter: blur` 发光、禁止无限循环脉冲；任一时刻画面内最多一个运动元素。
- 状态落定只用 `opacity` 与 `2px` 位移，不闪烁、不变色闪动。终端光标只在视口内闪烁，整轮结束后停在常亮态。
- `prefers-reduced-motion: reduce`：每幕直接渲染 Beat 3 终态，不自动推进，步骤切换即时完成，不显示进度条，打字机直接显示全文。

#### 皮肤与材质（已拍板，决策 2）

- **材质分工**：`.h-ink` 只用于终端和代码性质的内容（顶栏 + Zone A），Zone B 因果画布、步骤卡、Skill 速览和换乘索引都使用页面主题表面（`.h-card` 或无底色细线）。浅色模式下右栏因此只有上方约 `150px` 的深色条，不会出现整块深色板。Scene 03 的缩微 VN 舞台是画布里唯一允许使用 `--h-ink` 填充的元素，面积不超过画布的 `45%`，代表“游戏画面”。
- **色彩克制**：每幕只使用一个强调色（品牌色系）加中性色。品牌色优先用于非文字标记（线段、圆点、进度条、选中竖条），这些标记只需满足 `3:1` 非文字对比度。客户端图标一律单色（`--vp-c-text-1` 或 `--h-mist`），不使用各工具的品牌色。diff 的红绿只用淡底，并由 `-` / `+` 前缀兜底，不单靠颜色传递状态。
- **文字对比度（WCAG AA，正文 ≥ `4.5:1`）**：
  - `.h-card` 上的文字只用 `--vp-c-text-1`、`--vp-c-text-2`；品牌色小字（编号、徽章、`@xiaoyun` 等 token）只放在 `--vp-c-bg` 底色的内层小块上，不直接放在 `--vp-c-bg-soft` 上。例如 `book` 浅色模式 `--vp-c-brand-1`（`#c4502f`）在 `--vp-c-bg-soft` 上约 `4.3:1`，不达标；在 `--vp-c-bg` 上约 `4.6:1`，达标。
  - `.h-ink` 上的正文用 `--h-mist`，次级文字最低用 `--h-mist-2`；`--h-mist-3` 仅用于装饰线或 `18px` 以上文字。`--h-mist-3` 在 `romance`（`--h-ink: #2b2431`）与 `book`（`--h-ink: #33281e`）的深底上约 `4.0:1` 与 `3.8:1`，不达标；`--h-mist-2` 在六套皮肤深底上均高于 `7:1`。
  - `.h-ink` 上的命令提示符与高亮可用 `--h-cyan`：六套皮肤的取值在各自 `--h-ink` 上均不低于 `5:1`。`对 Agent 说` 标签沿用 `--h-lamp` 底 + `#3b2400` 深色字。
- **圆角继承**：外层面板圆角完全继承皮肤对 `.h-ink` / `.h-card` 的设置（`scifi` `6px`、`romance` `20px`、`fantasy` `3px`、`book` `16px`、`life` `10px`，`tram` 默认 `16px`）。内层元素（文件卡、胶囊、徽章、缩微舞台、Skill 徽章）统一使用新增 token `--h-radius-sm`，在 `skins.scss` 中按皮肤定义：`tram` `8px`、`scifi` `2px`、`romance` `12px`、`fantasy` `2px`、`book` `10px`、`life` `4px`。不在组件里按皮肤写死圆角。
- **字体**：场景内的文件名、命令与徽章使用 `--h-mono`；缩微舞台台词使用 `--h-story`，随皮肤切换（`romance` 圆体、`book` 楷体等）；其余标签使用 `--h-system`。

#### 单屏密度与留白（已拍板，决策 3）

- **`1280×720`**（导航栏以下可视约 `656px`）：从 `#workflow` 锚点跳转后，区块头部（约 `204px`）+ 双栏（右栏 `40 + 112 + 12 + 240 ≈ 404px`）约 `608px`，须在首屏内完整可见，底部留约 `48px` 呼吸。Skill 速览带允许位于首屏之下。
- **`390×844`**（可视约 `780px`）：不要求头部与舞台同屏；从分段控件顶边到画布底边约 `530px`，须在一屏内完整可见。Zone A 与 Zone B 高度固定，切换步骤、客户端时零布局偏移，且无横向页面滚动。
- 分栏结论：右栏的 Zone A 与 Zone B 在两个视口下均为上下分栏；Scene 03 画布内部仅在 `>= 640px` 时左右分屏。

#### 区块底部：AI 工具箱速览带（Skill Matrix Strip）

- 与双栏间距：桌面 `margin-top: 40px`，移动端 `32px`。
- 形态采用能力清单式的细线目录（每项下边 `1px` `--vp-c-divider`），不使用卡片或填色块，避免在画布下方再叠一层面板。
- 桌面端为 3 列 × 2 行，每格 `min-height: 64px`：名称徽章（`--h-mono` `13px`，`--h-radius-sm` 细边框）+ 单行用途（`13px`，`--vp-c-text-2`）+ 整格链接。
- 移动端为单列紧凑列表，每行约 `52px`，不用横向滚动，保证 6 项都可被发现。

| 能力                         | 用途                             | 文档入口                            |
| ---------------------------- | -------------------------------- | ----------------------------------- |
| `adv-create`                 | 从一句话起草世界观、角色卡与章节 | [adv-create](/ai/skills/adv-create) |
| `adv-story-edit`             | 基于叙事锚点局部改稿与 diff 预览 | [Skills](/ai/skills/)               |
| `adv-debug`                  | 分支覆盖率与断链静态排查         | [adv-debug](/ai/skills/adv-debug)   |
| `adv-review`                 | 人物口吻与对白节奏审稿           | [adv-review](/ai/skills/adv-review) |
| `adv-theme`                  | 按故事定制游戏 UI 主题与截图验收 | [adv-theme](/ai/skills/adv-theme)   |
| `MCP Server` / `adv context` | 结构化读写项目资源与校验工具     | [MCP](/ai/mcp)                      |

右下角提供两个直接跳转链接：[阅读完整快速开始指南 →](/guide/quick-start) 与 [了解 AI 工作流 →](/ai/)。

### 3.3 试玩区轻量首触引导（`HomeDemoGuide.vue`）

在 `HomeScriptDemo.vue` 的 `.demo` 容器正上方放置一条非模态、单行横向提示条，包含 3 个微步骤；用户在当次会话中完成对应操作后，该项自动打勾（`✓`）：

1. 点击舞台推进对白（或按 `Space`）
2. 点击左侧剧本中任意带锚点或台词的行直接跳转
3. 切换 `RuntimeProgram` / `幕后` / `AI` 查看运行态

交互与约束：

- 右侧提供克制的关闭按钮（`知道了` / `×`），状态持久化在 `sessionStorage` 的 `advjs:home-demo-guide-dismissed` 键中。关闭后**完全隐藏**，不在 `.player .bar-tools` 中增加 `?` 重开按钮：该工具栏已承载自动、幕后、AI 等控件，不再增加入口。三项全部打勾后提示条在 `1200ms` 后自动淡出并视同关闭。
- 提示条视觉与 3.1 的换乘索引同属一个家族：无底色、上下 `1px` 细线，高度 `40px`，文字 `13px` `--vp-c-text-2`，已完成项的 `✓` 与文字改为 `--vp-c-text-1`。
- 首次进入视口时在舞台点击区域播放**一次**轻量脉冲环（`1200ms`，`--h-ease`，`1px` 描边扩散并淡出，不发光），纯 CSS 实现，`prefers-reduced-motion: reduce` 下禁用，首次指针或键盘交互后立即取消。
- **几何约束**：不得改变 `tests/fixtures/home-ai/home-tour.spec.ts` 所测量的 `.explorer`、`.tree`、`.implementation` 与 `#play` 布局高度和对齐关系。

### 3.4 下半页信息减负（`HomeCapabilities.vue`，已拍板，决策 5）

- 完全保留 `data/capabilities.ts` 与 `data/copy.ts` 中的全部 28 项条目，确保 `tests/unit/home/capabilities.test.ts` 零变动通过。
- **默认数量**：保留现有“剧本与播放器 / 六站互动”两栏账本结构，各栏独立收拢，合计默认显示 12 项，各视口一致，计数文案不随视口变化：
  - 剧本与播放器默认 8 项（桌面内部 2 列 × 4 行）：`syntax`、`jumps`、`conditions`、`choiceActions`、`snapshots`、`hostUi`、`program`、`devtools`。`embedding` 由上方 `#compose` 区块完整展示，不占默认位。
  - 六站互动默认 4 项，覆盖 4 个不同世界：`tachie`（末班电车）、`cg`（小仓鼠的夏天）、`glossary`（放课后）、`check`（地图之外）。
  - 精选 ID 列表写在组件内常量中，不修改 `data/capabilities.ts` 的顺序与字段。
- **稳定展开**：精选项排在前面，其余项按数据原顺序追加在后面。“剧本与播放器”栏内部由 CSS `columns: 2` 改为 `display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); column-gap: 32px`（行优先），使展开时已显示的 4 行位置不变，新项只在下方追加，不重排。
- **视觉处理**：不使用渐隐遮罩。遮罩会压低被遮文字的对比度，而且被遮住的链接仍可聚焦，也与“无装饰渐变”的基调冲突。账本下方放置一条与条目同款的细线控制行：
  - 左侧计数（`--h-mono` `12px`，`--vp-c-text-3`）：折叠态 `已显示 12 / 28 项`，展开态 `已显示全部 28 项`；英文 `12 of 28 shown` / `All 28 shown`。
  - 右侧文字按钮（`14px`，`600`，`--vp-c-brand-1`，`min-height: 44px`）：折叠态 `展开其余 16 项 ↓`，展开态 `收起 ↑`；英文 `Show 16 more ↓` / `Show fewer ↑`。
  - 两栏标题的 `column-count` 始终显示该栏的完整数量（`17 / 28`、`11 / 28`），折叠态不会让访客误以为引擎只有这些能力。
  - 新露出的条目以 `opacity` 淡入 `240ms var(--h-ease)`，不做高度动画；`prefers-reduced-motion: reduce` 下直接显示。
- **无障碍语义**：
  - 所有条目都在 SSR 输出中渲染，折叠项使用 `hidden` 属性（不用 `v-if`），保证搜索与无 JS 环境可读，折叠时也不会被键盘聚焦。
  - 按钮为原生 `<button>`，带 `aria-expanded` 与 `aria-controls`（同时指向两栏列表的 `id`）。计数元素设 `aria-live="polite"`，读屏用户能听到展开结果。
  - 展开后焦点留在按钮上；收起时若按钮已移出视口，调用 `scrollIntoView({ block: 'nearest' })` 将其带回视口，避免读者失去位置。

## 4. 审美与交互审阅结论

以下 5 项决策已拍板，实施以第 3 节对应规格为准：

| 决策          | 结论                                                                                                                                                                  | 规格位置                |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- |
| 1. 首屏节奏   | 采用方案 A（`HomeHero` 下方），做成贴附舞台下沿的细线换乘索引：无底色、无圆角，桌面 `64px` 高、距舞台 `20px`，`#script` 留白不变                                      | 3.1                     |
| 2. 皮肤一致性 | `.h-ink` 只承载顶栏 + Zone A，画布与其余部件用页面表面；每幕单一强调色；正文 ≥ `4.5:1`，深底次级文字不低于 `--h-mist-2`；外层圆角继承皮肤，内层用新增 `--h-radius-sm` | 3.2“皮肤与材质”         |
| 3. 密度与留白 | 列比 `5fr : 7fr`、`gap: 32px`；工具栏拆进两栏顶部；右栏两个视口均上下分栏（`40 + 112 + 12 + 240px`）；`1280×720` 头部与双栏同屏，`390×844` 控件至画布同屏             | 3.2“单屏密度与留白”     |
| 4. 动效气质   | 进视口自动顺序播放一轮后停在 `04` 终态，不循环；每步落定后停留 `2800ms`，整轮约 `20s`；统一 `--h-ease`，每 Beat 至多一次无发光脉冲                                    | 3.2“交互逻辑”“动效气质” |
| 5. 能力收拢   | 两栏账本各自收拢，默认 8 + 4 = 12 项；行优先网格保证稳定展开；不用渐隐遮罩；细线控制行显示 `已显示 12 / 28 项`，按钮带 `aria-expanded` / `aria-controls`              | 3.4                     |

决策依据：

1. **首屏节奏**：舞台已有 `pitchTabs`（AI 工作流 / 剧本与代码分层 / 完整或嵌入）和 3 个入口站牌，若在其下再放一排卡片，会形成与舞台同权重的第二层入口，打断电车开场到试玩区的情绪衔接。方案 B 把路线选择后移到第三屏，又让“先试玩”需要向上跳转，方向感更差。把索引做成舞台的脚注，并保留 `#script` 的完整留白，既给首次访客一个明确的下一步，又不新增视觉段落。
2. **皮肤一致性**：整块 `.h-ink` 在六套皮肤的浅色模式下都会成为页面中最重的色块，压过舞台本身；把深色限定在真正的终端内容上，才符合“代码用夜色，页面随主题”的既有分工。对比度问题集中在 `book` 浅色品牌色与 `romance` / `book` 深底的 `--h-mist-3`，因此规则针对这些 token 的用法，而不是给个别皮肤写例外。
3. **密度与留白**：原方案的独立工具栏行与两行标题会让 `1280×720` 的首屏放不下画布底边。拆进两栏顶部、标题限定单行后，无需压缩画布或 Zone A 就能同屏。
4. **动效气质**：无限循环会把教学演示变成背景噪音，并持续争夺阅读注意力；只播当前步又会让多数访客停在 `01`，看不到 AI 起草、热刷新与部署。顺序播放一轮后停在“可分享链接”的终态，既完整讲清因果，又以结果收束。
5. **能力收拢**：原方案的 10 项跨越两栏分组，会打乱“剧本与播放器 / 六站互动”的账本语义；8 项正好填满内部两列的 4 行，4 项六站互动与之高度相近（每项附带试玩按钮）。渐隐遮罩同时损害对比度与键盘可达性，因此用计数加明确按钮代替。

## 5. 实施拆分、文件清单与测试验收

### 5.1 文件变更清单

**新增文件**：

- `docs/.vitepress/theme/components/home/data/workflow.ts`
- `docs/.vitepress/theme/components/home/HomeStartStrip.vue`
- `docs/.vitepress/theme/components/home/HomeWorkflowStage.vue`
- `docs/.vitepress/theme/components/home/HomeDemoGuide.vue`

**修改文件**：

- `docs/.vitepress/theme/components/home/AdvHome.vue`（引入 `HomeStartStrip`，提供跨区联动方法如 `openModular('embed')`）
- `docs/.vitepress/theme/components/home/HomeWorkflow.vue`（四步交互、客户端切换、暂停/重播，嵌入 `HomeWorkflowStage` 与 Skill 速览）
- `docs/.vitepress/theme/components/home/HomeScriptDemo.vue`（嵌入 `HomeDemoGuide` 并透出首次互动事件，不动 `.explorer` / `.tree` / `.implementation` 的高度计算逻辑）
- `docs/.vitepress/theme/components/home/HomeModular.vue`（响应外部 `embed` 跳转并切换标签）
- `docs/.vitepress/theme/components/home/HomeCapabilities.vue`（两栏各自收拢、行优先网格、`hidden` 折叠项与 `aria-expanded` 控制行）
- `docs/.vitepress/theme/components/home/data/copy.ts`（同步补齐 `zh` 与 `en` 全部新增文案，保持 `HomeCopy` 类型严格对齐）
- `docs/.vitepress/theme/styles/home.scss`（在 `.adv-home` 上定义默认 `--h-radius-sm: 8px`）
- `docs/.vitepress/theme/styles/skins.scss`（为 5 套非默认皮肤补充 `--h-radius-sm`；其余优先复用 `.h-card` / `.h-ink` / `.h-seg` 及既有 CSS 变量）

**新增与更新测试**：

- `tests/unit/home/workflow.test.ts`：校验 `workflow.ts` 中 4 步结构、4 客户端命令生成、每步 Zone A 不超过 4 行、所有 Skill 链接对应的 `docs/` 文件真实存在、中英文文案键完全对称且英文文案不含汉字残留。
- `tests/fixtures/home-ai/home-tour.spec.ts`：补充以下端到端用例：
  - 三路线索引跳转（含 `embed` 标签自动切换）；
  - `#workflow` 切换客户端后更新复制命令；
  - 点击 4 步切换对应动画场景，一轮自动播放后停在 `04` 且不循环；
  - `1280×720` 下从 `#workflow` 锚点跳转后画布底边位于首屏内；
  - `HomeDemoGuide` 互动打勾与关闭后完全隐藏；
  - `HomeCapabilities` 默认 12 项可见、`aria-expanded` 切换、展开全部 28 项；
  - `390×844` 移动端无横向溢出；
  - `reducedMotion: 'reduce'` 下仍完整可读。

### 5.2 验证命令

实施完成后按顺序执行：

```bash
pnpm vitest run tests/unit/home/
pnpm exec vue-tsc --noEmit -p tests/tsconfig.home.json
pnpm docs:check
pnpm docs:build
pnpm exec playwright test --config tests/fixtures/home-ai/playwright.config.ts --workers=1
pnpm lint
```

### 5.3 验收标准

1. `pnpm docs:build` 中的 `homeChunkGuard` 零告警、零违规；新增组件不静态引入 `shiki` 或任何禁用列表模块。
2. 六套皮肤 × 亮暗模式 + 中英文（`/` 与 `/en/`）视觉无错位、无截断，`390×844` 移动端无横向滚动条。
3. 六套皮肤 × 亮暗模式下，新增区域文字对比度满足 WCAG AA（正文 ≥ `4.5:1`，非文字标记 ≥ `3:1`），按 3.2“皮肤与材质”的 token 用法抽查 `book` 浅色与 `romance` / `book` 深色。
4. `1280×720` 与 `390×844` 满足 3.2“单屏密度与留白”的同屏要求，切换步骤与客户端时 Zone A / Zone B 零布局偏移。
5. 全部既有单元测试与 Playwright 测试零回归，新增用例全部通过。

## 6. 变更记录

- `2027-01-01`：建立初版设计方案，待审美与交互审阅确认第 4 节的 5 项决策。
- `2027-01-01`：完成审美与交互审阅，5 项决策拍板并回写第 3、4 节：
  - 换乘索引采用方案 A 的舞台脚注形态；
  - `.h-ink` 限定于终端区，新增 `--h-radius-sm`；
  - 双栏改为 `5fr : 7fr`，工具栏拆入两栏顶部；
  - 四幕动画改为播放一轮后停住，不循环；
  - 能力清单默认 8 + 4 = 12 项且不用遮罩；
  - 首触引导关闭后完全隐藏、脉冲环改为一次。
- 同日更新 5.1 文件清单与 5.3 验收标准，状态更新为“已通过审美审阅，待实施”。
- `2027-01-01`：完成三路线索引、试玩首触引导、四幕工作流、嵌入标签联动、创作工具导语和 8 + 4 项能力收拢，补齐中英文文案及单元、端到端用例。第一步按快速开始补入 `cd rain-letter`，保证复制后在项目目录执行。仅在 `life` 工作流内调亮 `--h-lamp`，使提示标签与指定深色文字的计算对比度由 4.09:1 提升至约 4.89:1。
- 本地验证通过首页单测（10 个文件、66 项）、首页类型检查、文档检查、文档构建及 lint。首屏守卫未发现违规。六套皮肤的品牌字与页面底色、终端次级文字与深底、命令提示符与深底、Prompt 标签字与底色均按 token 计算，最低为 4.63:1。
- 宿主机浏览器验收：`tests/fixtures/home-ai/` 下 26/26 端到端用例全部通过（含 `endless-tram.spec.ts` 4/4、`home-tour.spec.ts` 21/21、`life-sim.spec.ts` 1/1，覆盖六套皮肤 × 亮暗模式 × 中英文 `390×844` 零溢出、零裁切、固定画布高度 `210px`，以及原试玩区高度断言）；首轮截图中发现 Scene 01 移动端 `.files` 右侧偏紧，已补充内边距与不换行处理；并将 `docs/.vitepress/theme/utils/json.ts` 重命名为 `json-tokens.ts`，避免 Vite 将首页共享块命名为 `json.<hash>.js` 而与 Shiki JSON 语法块正则冲突。
- 复测通过：`pnpm vitest run tests/unit/home/`（10 个文件、66 项）、`pnpm exec vue-tsc --noEmit -p tests/tsconfig.home.json`、`pnpm docs:check`（53 个文件）、`pnpm docs:build`（63.10s，首屏守卫零违规）、Playwright（26 项）与 `pnpm lint`。
