# CI 与站点预览

ADV.JS 使用 GitHub Actions 检查合并条件，所有官方站点（Editor、Studio、VRM、Docs、Demo 与 Parser）均统一托管在 Cloudflare Pages（`main` 生产部署 + PR 预览）。原 Vercel 项目（`advjs`、`advjs-demo`、`advjs-parser`）已于 2026-12-26 迁移并断开 Git 关联。

## 必需合并检查

`config/ci-deployment-policy.json` 是仓库策略的权威配置。`main` 使用 `Required GitHub Actions checks` ruleset，要求分支与目标分支同步，并要求以下检查由 GitHub Actions 应用报告成功：

| 检查                   | 覆盖内容                                             |
| ---------------------- | ---------------------------------------------------- |
| `launch-required`      | 构建、类型、lint、单元、浏览器、跨平台安装和发布流程 |
| `docs-build`           | 文档生产构建                                         |
| `demo-build`           | 独立 Demo 生产构建                                   |
| `parser-browser-smoke` | Parser 生产页面与 dialog 输出                        |
| `desktop-required`     | 桌面构建及本次改动需要的打包验收                     |

桌面汇总检查只接受明确的打包决策。涉及桌面运行时或打包依赖时，Linux 包必须完成启动与导出验收；无相关改动时允许跳过打包。手动执行 Desktop CI 时要求完整平台矩阵。失败、取消和不符合条件的跳过都会使汇总检查失败。

规则 payload 可由仓库配置生成，管理员应用前应检查现有 rulesets，并更新同名规则，保留其他规则：

```bash
node --input-type=module -e "import { githubRuleset } from './scripts/ci/deployment-policy.mjs'; console.log(JSON.stringify(githubRuleset()))" > /tmp/advjs-required-checks.json
gh api repos/YunYouJun/advjs/rulesets
# 首次创建；已有同名规则时使用 PUT /repos/YunYouJun/advjs/rulesets/<id>。
gh api repos/YunYouJun/advjs/rulesets --method POST --input /tmp/advjs-required-checks.json
```

## 主工作流与构建复用

`.github/workflows/ci.yml` 定义 9 个作业。日常 PR 和主线推送在 Windows 上运行安装包测试。手动运行 **ADV.JS CI** 时会额外运行 macOS，适合发布前或修改路径、进程管理和平台依赖后使用。两种模式下，所有已选平台均须通过 `launch-required`。

| 作业                                     | 覆盖内容与复用方式                                                                                                                       |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `quality`                                | 构建全部 packages 并准备 Nuxt 类型，随后执行根目录类型检查、lint、游戏主题类型契约和全部单元测试；音频测试使用真实 FFmpeg/FFprobe        |
| `browser`                                | 构建一次 Editor 并验证 Pages 输出，安装一次 Chromium，运行全部根目录 Playwright 用例及完整 launch journey；保留迁移与发布证据            |
| `platform-smoke`                         | Windows 常规运行，macOS 手动追加，检查 Editor 类型；从源码构建 Editor 后复用产物打包，验证 CLI 构建、Editor 安装生命周期和脚手架生成项目 |
| `studio-changes`                         | 比较完整提交范围，决定 Web Studio 与原生输入构建是否需要运行                                                                             |
| `studio-pages-build`、`studio-unit`      | 按 Studio 改动范围运行；分别验证生产输出及 Web/Node 引擎单元测试（含模拟器脚本单测与条件原生构建输入生成）                               |
| `vrm-pages-build`、`agent-install-smoke` | 保留独立的 VRM 生产输出及 Agent 安装验收                                                                                                 |
| `launch-required`                        | 始终执行，核对完整作业清单及 Studio 跳过条件，缺失、失败、取消和意外跳过均阻止合并                                                       |

原生的 Apple 构建与测试已拆分为独立工作流 `.github/workflows/studio-ios.yml`（`ADV.JS Studio iOS`）：

- **触发时机**：在 `main` 发生 `apps/studio-ios/**` 改动的 `push` / `pull_request`、手动 `workflow_dispatch` 与 `workflow_call` 时触发。
- **输入与构建复用**：`studio-ios-inputs`（Linux）生成引擎、golden 数据、示例包与离线播放器等平台无关产物，通过 `studio-ios-inputs` artifact（保留 7 天）传入 macOS；`studio-ios-build` 统一编译 `StudioApp` 与 `StudioKit` 测试产物并校验 51,200 KB 包体上限；`studio-ios-unit` 在 iPhone 模拟器运行 `StudioKit` 与 `StudioAppTests`。
- **分片 XCUITest（`studio-ios-ui`）** 仅在手动触发或通过 `workflow_call` 调用时运行。默认运行 `iphone-audio`、`iphone-playtest`、`iphone-lifecycle` 和 `iphone-features`。按需开启 `run-ipad` 可追加 iPad 布局与章节试玩测试。关闭 `run-ui-tests` 会跳过所有 UI 分片。验收结果保留 30 天。
- **个人角色库（`studio-ios-library`）** 手动运行时可单独勾选 `run-library-tests`。默认关闭，与 `run-ui-tests` 相互独立。开启 `run-ipad` 可在 iPhone 之外追加 iPad 和窄窗口。每台模拟器只连接同一台构建机上临时启动的测试服务，`.xcresult` 保留 7 天。跨仓联调请按[本地验证步骤](../reports/2026-12-27-advjs-playtest-and-studio)运行。
- **Apple 工具链选择**：默认使用 `macos-26` 与固定 Xcode 26.6 在 iOS 26 模拟器运行；需要验证 iOS 27 时，可手动触发 `ADV.JS Studio iOS` 并将 `native-runner` 选择为 `xcode-27`（固定 Xcode 27.1，GitHub 预览镜像可能存在[容量与排队问题](https://github.com/actions/runner-images/issues/14404)）。

构建复用不减少测试套件或平台覆盖。五项必需检查名称保持稳定；新增主工作流作业时，同时更新 `scripts/ci/launch-required.mjs` 的权威作业清单。合并作业会串行执行其中的检查，实际耗时以 GitHub Actions 新运行结果为准。

## Cloudflare Pages 生产与 PR 预览

Editor、Studio 和 VRM 使用已有 Git 集成项目。Docs、Demo 和 Parser 自 2026-12-26 起也统一由以下 Cloudflare Pages 项目同时承担 `main` 生产部署与 PR 预览：

| 站点   | Pages 项目             | 生产域名                                       | 构建命令                 | 输出目录                          |
| ------ | ---------------------- | ---------------------------------------------- | ------------------------ | --------------------------------- |
| Docs   | `advjs-docs-preview`   | `advjs.org`、`docs.advjs.org`、`www.advjs.org` | `pnpm docs:build`        | `docs/.vitepress/dist`            |
| Demo   | `advjs-demo-preview`   | `demo.advjs.org`                               | `pnpm build:demo`        | `demo/starter/dist`               |
| Parser | `advjs-parser-preview` | `parser.advjs.org`                             | `pnpm parser:play:build` | `packages/parser/playground/dist` |

三个项目关联同一 GitHub 仓库，`main` 分支推送触发生产部署，特性分支推送发布预览并在 PR 中提供预览链接。`production` 与 `preview` 环境均仅设置来自 `.node-version` 和 `package.json` 的 `NODE_VERSION` 与 `PNPM_VERSION`，不复制运行时凭据。

`pagesPreviewProject(key, repository)` 生成 Pages API 配置；它拒绝其他仓库。管理员可通过 Pages API 创建项目或同步设置，Git 集成自动负责构建，不需要把 Cloudflare 发布凭据交给 PR 的 GitHub Actions 工作流。

## Vercel 历史项目（已退役）

原 Vercel 团队 `yunyoujuns-projects` 下的 `advjs`、`advjs-demo` 与 `advjs-parser` 已在 2026-12-26 迁移至 Cloudflare Pages 并断开 `YunYouJun/advjs` Git 关联（避免 Hobby 额度超限导致 402 停服及阻断 `release-npm.yml` 门禁）。`scripts/release/npm-oidc.mjs` 已同步忽略遗留的 `Vercel` commit status。

## 验证

检查 GitHub 的 `main` 分支是否应用同名 ruleset、检查来源是否为 GitHub Actions，以及 PR 的五项必需检查是否成功。确认普通 PR 没有自动 Vercel 部署，Cloudflare 预览的提交与 PR head 一致，并验证首页、Demo 路由和 Parser 解析输出。最后显式创建一次 Vercel 预览，确认按需部署仍可执行。

参考 [GitHub 必需状态检查](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches#require-status-checks-before-merging)、[Cloudflare 分支控制](https://developers.cloudflare.com/pages/configuration/branch-build-controls/)和 [Vercel 项目 API](https://vercel.com/docs/rest-api/projects/update-an-existing-project)。
