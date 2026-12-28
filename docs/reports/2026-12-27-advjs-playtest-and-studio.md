# ADV.JS 试玩、创作工具与 Studio 本地联调

2026-12-27。验证环境为 macOS、Node.js 26、pnpm、Chromium 和 iOS 模拟器。下列测试组之间有重合，分别记录结果。截图均为测试附件，不随源码发布。

`pnpm docs:check` 与 `pnpm docs:build` 通过。用 Playwright 打开构建产物，在 1366 像素宽度从 Studio 侧栏、390 像素宽度从 Studio 介绍页正文进入个人角色库指南，再检查本页指向原生验收报告的链接。两种宽度下指南均无横向溢出，浏览器未报告页面异常。

## 播放与网页试玩

- 播放器相关单测 22 项通过。`tests/e2e/dialogue-speaker.spec.ts` 在开发服务器和构建产物上各通过 4 项。检查自动切换说话人、显式舞台指令优先、多人亮暗、旁白、回读和恢复、立绘缺失回退，以及长对白滚动和继续提示。见 `speaker-auto-390.png`、`speaker-pair-1366.png`、`speaker-pair-390.png`、`dialogue-continue-320.png`、`dialogue-continue-844.png`、`dialogue-continue-1366.png`。
- `pnpm demo` 启动后的 `/#/embed` 可切到 390 像素宽、复制 iframe，`/#/preview` 可单独试玩。相关单测 30 项通过。`tests/e2e/starter-embed.spec.ts` 在开发与构建模式各通过 3 项，覆盖跨章、临时快存快读、宿主键盘隔离、调整宽度保留进度及不同源宿主。见 `embedded-desktop.png`、`embedded-phone-width.png`、`embedded-mobile.png`、`standalone-phone.png`。
- `pnpm -C examples/2d-rpg dev` 打开「雾灯港」。在「操作说明」切换「作者扩展 · 引路灯」，接下引航任务后沿不同颜色的灯点探索。14 项单测和 16 项浏览器用例通过。另用同一份存档比较默认构建和 `VITE_HARBOR_GUIDE=1` 构建，画面有差异，均隐藏开发开关，重载后存档仅 `story.createdAt` 变化。见 `harbor-switch-390.png`、`harbor-switch-1280.png`、`harbor-lights-390.png`、`harbor-lights-1280.png`。扩展随示例打包，只运行作者信任的本地代码。

## BGM、配音和对话选项

- Editor 音频工作区 22 项单测、3 项浏览器测试通过。曲库按曲目查看已保存的使用位置，停止指令单列，点位置可跨章定位。见 `bgm-usage-normal-chromium.png` 和 `bgm-usage-narrow-chromium.png`。
- MCP 相关测试 110 项通过，2 项 Linux 专用测试在 macOS 跳过。用构建后的 stdio 服务在临时项目中测试 `adv_bgm_list`、`adv_bgm_plan`、`adv_bgm_apply`。预览差异后按确认内容写入设置或停止操作。单测另覆盖缺少授权、过期版本和错误目标。测试只使用项目资源引用。
- 在本仓库用 Codex 工作区配置启动新的 MCP 进程，工具列表包含上述三项。旧会话需要重新连接。尚未发版，其他项目请按 [MCP 本地构建说明](/ai/mcp#review-and-change-background-music)指定入口。
- iOS 导入音频时先按共享的音频分类列表校验 `metadata.kind`。缺少分类与未知分类均返回 `ENGINE_AUDIO_INVALID` 并指出字段。引擎源文件和相关测试的 TypeScript 检查通过。
- Editor 整章配音及离线导出相关 102 项测试、2 项浏览器测试通过。用本机模拟服务验证预生成、审核、试听及路由到已生成语音。见 `jobs-review-normal-chromium.png`、`jobs-complete-normal-chromium.png`、`jobs-complete-narrow-chromium.png`。
- 首页对话相关 35 项单测和 5 项浏览器用例通过。`tests/fixtures/home-ai` 用本地流式响应验证中英文列车、第二个动态选项、编译后推进、失败重试和切换时取消，另回放人生模拟。未调用付费模型或真实语音供应商。

## 私有场景图片与角色

按照[本地使用指南](/guide/studio/personal-library)运行两个仓库的联调版本。服务端使用 `YunLeFun/api` 的 `feat/advjs-studio-library`，仅绑定回环地址。使用本地签发的两个测试身份，SDK 和 API 走授权码、PKCE、访问令牌验证及按账号隔离的 SQLite 数据。服务端 `pnpm verify:deploy` 本地检查通过，测试 1331 项通过、12 项跳过。未部署服务，也未接入生产账号、线上数据库或 COS。

- `apps/studio/tests/e2e/studio-library.spec.ts` 使用两个浏览器上下文验证同账号保存、按名字或 ID 搜索、并发冲突、确认与取消覆盖、跨项目导入、刷新后保留完整 Markdown 和第二个账号不可见。见 `studio-characters-phone.png`。
- Web Studio 写入「晚潮」后，macOS 上的 StudioKit 用同一测试身份导入，调用原生项目编辑器的保存接口改成「StudioKit Tide」。关闭再打开原生项目，写回同一个角色的新版，Web 从另一项目导入，确认 `web-tide`、`season: spring`、手写标题和「渡口的信。」都保留。见 `studio-library-from-kit.png`。这一步单独验证项目与服务，模拟器操作另记。
- 选择场景图并保存，确认尚未上传。第一次云端预览提示缺少文件。单独上传后预览解码成功，整项目同步只传缺少的文件。换一个浏览器工作区拉取，核对摘要和场景引用，另一个测试账号无法读到项目。见 `studio-scene-desktop.png`、`studio-cloud-image-phone.png` 和 `studio-scene-reopened-phone.png`。
- StudioKit 从同一账号下载 Web 创建的 `ferry-` 项目，按场景 `assetId` 读取分片目录。核对 221,832 字节 WebP 的文件名、摘要、解码结果和 `advjs-player://project/` 下的播放地址。用场景上传接口写入临时副本，重新下载的文件与原件逐字节相同，第二个账号读取被拒绝。测试后删除临时副本的图片。
- 另在 Chromium 中载入原生端构建的 `OfflinePlayer.bundle`，通过测试宿主提供同一项目的 6 个文件，使用本地 HTTP 地址模拟原生资源协议。章节中用 `type: background` 和 `name: pier` 切换场景。844 × 390 和 390 × 844 两次播放分别请求一次背景图，舞台检查器返回 `pier`，画面显示渡口与「船开了。」。见 `native-scene-844.png`、`native-scene-390.png`。
- 原生端证据见 [iPhone 和 iPad 验收报告](./studio-native-ios-acceptance)。角色库传输角色 Markdown，场景文件通过私有项目同步传输，公开发行仍走单独的资源发布流程。

### 重跑 Web 与原生联调

运行使用指南中的服务、Web 和原生准备步骤，保持本地服务运行，在 ADV.JS 根目录执行。先用浏览器测试保存「梅子」，再用 `prepare` 创建或更新「晚潮」(`web-tide`)。请只在联调数据库中运行。模拟器测试在测试用项目目录下运行。按 `apps/studio-ios/scripts/simulator-profile.json` 复用已有设备，依次测试 iPhone 和 iPad。iPad 的 390 点窄窗口检查会等前两行角色都可见后再截图。

```sh
export STUDIO_E2E_PORT=3455 STUDIO_E2E_REUSE_SERVER=1 ADVJS_STUDIO_LIBRARY_E2E=1
pnpm -C apps/studio exec playwright test studio-library.spec.ts --workers=1
ADVJS_STUDIO_HANDOFF=scene ADVJS_STUDIO_API_ORIGIN=http://127.0.0.1:4380 swift test --package-path apps/studio-ios/Packages/StudioKit --filter StudioLibraryTests.webScene
ADVJS_STUDIO_HANDOFF=prepare pnpm -C apps/studio exec playwright test studio-library.spec.ts -g 'Web and native Studio'
(
  cd apps/studio-ios
  results=$(mktemp -d)
  echo "$results"
  TEST_RUNNER_ADVJS_STUDIO_API_ORIGIN=http://127.0.0.1:4380 \
    node scripts/simulator-session.mjs --only both -- test -project StudioApp.xcodeproj \
    -scheme StudioApp -configuration Debug -resultBundlePath "$results/{family}.xcresult" \
    -only-testing:StudioAppUITests/CharacterLibraryUITests \
    -only-testing:StudioAppTests/CharacterLibraryWindowTests
)
ADVJS_STUDIO_HANDOFF=verify pnpm -C apps/studio exec playwright test studio-library.spec.ts -g 'Web and native Studio'
```

也可在 Mac 上单独验证原生项目引擎。保留前面的端口与测试开关，重新从 Web 写入「晚潮」，再执行 StudioKit 与浏览器回读测试。

```sh
ADVJS_STUDIO_HANDOFF=prepare pnpm -C apps/studio exec playwright test studio-library.spec.ts -g 'Web and native Studio'
ADVJS_STUDIO_HANDOFF=kit ADVJS_STUDIO_API_ORIGIN=http://127.0.0.1:4380 swift test --package-path apps/studio-ios/Packages/StudioKit --filter StudioLibraryTests.webHandoff
ADVJS_STUDIO_HANDOFF=verify-kit pnpm -C apps/studio exec playwright test studio-library.spec.ts -g 'Web and native Studio'
```

### 只用 ADV.JS 仓库复查原生界面

准备原生资源后，可用 `scripts/character-library-fixture.mjs` 在本机临时端口提供一个测试作者和「晚潮」「梅子」两个角色。脚本随子进程退出，写入只保留在内存中。SDK、系统登录窗口、项目编辑器和导入逻辑沿用 App 实现。版本冲突与账号隔离仍需使用上面的双仓联调步骤验证。

```sh
cd apps/studio-ios
results=$(mktemp -d)
echo "$results"
node scripts/character-library-fixture.mjs node scripts/simulator-session.mjs --only both -- \
  test -project StudioApp.xcodeproj -scheme StudioApp -configuration Debug \
  -resultBundlePath "$results/{family}.xcresult" \
  -only-testing:StudioAppUITests/CharacterLibraryUITests \
  -only-testing:StudioAppTests/CharacterLibraryWindowTests
```

也可在 [Studio iOS 工作流](../contributing/ci-deployment)中勾选 `run-library-tests` 和 `run-ipad`，关闭 `run-ui-tests`。这会分别运行两种设备的角色库用例，跳过无关的界面测试分片。
