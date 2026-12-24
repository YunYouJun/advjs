# 仓鼠：星海回声

ADV.JS 的旗舰能力演示项目。故事被整理为一条从盛夏午后驶向黯淡群星的 16 章完整航线；标题、章节星图和剧情中不显示来源分割。通关后会持久化完成状态，并在标题页开放世界内的二周目“回声演算”。

```bash
# 在仓库根目录启动
pnpm demo:hamster

# 生产构建与单文件构建
pnpm build:demo:hamster
pnpm -C demo/hamster build:singlefile
```

## 展示内容

- `public/md/chapters/`：16 章连续 `.adv.md` 主线，含逐场角色调度、CG、转场和显式 BGM；
- `adv/adaptation.json`：内部来源 revision、SHA-256、正文映射、人物表、场景表和排除的作者元信息；
- `adv/settings/game.json`：开发服务器和生产构建共用的章节顺序，以及 Studio 可读取的标题、变量、跨周目状态和必需插件；
- `adv/characters/`、`adv/scenes/`：角色卡与场景目录；
- `adv/assets.json`：65 项内容哈希素材，包括 28 张角色差分、5 张标题和开场插画、15 张背景、8 张 CG、1 张六帧仓鼠动画与 8 首 BGM；
- `adv/cos-release.json`：74 个发布对象的无凭证上传计划，包含 MIME、缓存、SHA-256 与 manifest-last 顺序；
- `pages/start.vue`、`components/AdvTachieBox.vue`、`components/AdvSettingsPanel.vue` 和 `styles/index.scss` 实现项目专属的标题、镜头切换、设置和阅读界面。
- `scripts/prepare-illustrations.mjs`、`scripts/prepare-media.mjs` 和 `scripts/generate-bgm.mjs` 分别处理立绘与开场插画、CG 与动画、原创循环音乐。

游戏用于验证场景按需加载和预置转场、绝对立绘槽位、差分与入退场动作、spritesheet、BGM 交叉淡化、CG 解锁画廊、存档/回退、跨周目入口、星图与文明互动、设置界面覆盖、Studio 预览/诊断与 Runtime Inspector。

首章根据当前角色、表情和对白类型切换喂食特写、双人对话与转轮镜头。读档或回退时由同一份舞台状态恢复画面。插画缺失时保留原有角色层。双人镜头有独立竖版构图，转轮沿用六帧仓鼠动画。

进入游戏时只加载当前场景的背景。切换场景前，`AdvBg` 会先解码新图。预览用的 `ADV_HAMSTER_ASSET_BASE_URL` 同时作用于插画、立绘、场景、CG 和 BGM。只有曲目 ID 和文件哈希都一致时才替换音频地址，保留编译器读取的时长和字节数。

主线和回声演算的星图都可以选择“保留偏差”。调整到达阈值后即可“确认比对”。主线中的星图吻合成就仍要求达到阈值。

用以下命令核对来源覆盖与素材清单。

```bash
node skills/adv-adapt/scripts/audit-coverage.mjs \
  demo/hamster/adv/adaptation.json \
  demo/hamster/public/md/chapters
node skills/adv-art/scripts/audit-assets.mjs demo/hamster/adv/assets.json
```

持有本地母版时，按[美术规范](./adv/art-bible.md)准备源文件。前 3 条命令生成立绘、插画和发布包，并检查本地对象。上传不可变对象并最后更新清单后，再运行远端审计。

```bash
pnpm -C demo/hamster assets:illustrations
pnpm -C demo/hamster assets:release
pnpm -C demo/hamster assets:audit
pnpm -C demo/hamster assets:audit:remote
```

仓鼠 Demo 的项目专用工作流见 `skills/adv-hamster-demo/`。正式素材统一发布到 `https://cos.advjs.yunle.fun/games/hamster/v1/`，具体不可变对象名与来源由素材清单管理；Skill 不保存上传凭据。

开发服务器和生产构建默认都使用清单中的 COS 地址，不要求仓库保存媒体副本。发布前需要离线验收时可运行 `pnpm -C demo/hamster dev:local-assets`，从被忽略的 `temp/hamster-art/release-current/` 提供同一批内容哈希素材。

`adv.config.ts` 只由 CLI/Vite 在受信任的本地项目中执行。Studio 不运行任意项目配置代码，而是读取纯 JSON 设置，再启用明确允许的官方插件。

故事与原创演示素材采用单独的非软件内容许可，详见 [LICENSE.content.md](./LICENSE.content.md) 与 [ASSETS.md](./ASSETS.md)。来源链接只在游戏“关于”页和这些许可文档中展示。
