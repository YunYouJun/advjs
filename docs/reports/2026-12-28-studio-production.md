# Studio 角色库与场景图片线上联调

2026-12-28，在 [Web Studio](https://studio.advjs.org/) 和 iPhone 18 Pro 模拟器（iOS 27.0，StudioApp Debug）使用同一个云乐坊测试账号，连接正式登录与存储服务。验收项目和角色为专用样例。操作步骤见[个人角色库与场景图片](/guide/studio/personal-library)。

## 跨端角色

1. 在 Web 的个人角色库保存「晚潮」（`web-tide`），正文包含「暮色将至，晚潮在老渡口收到了一封信」。见 `web-library.png`。
2. 在 iOS 新建另一个本地项目，从角色库导入同一角色。核对文件中的正文，改名为 `Phone Tide` 并保存。确认覆盖云端角色后刷新，云端和本机均显示新名称。见 `ios-library.png`、`ios-update.png`、`ios-saved.png`。
3. 在 Web 打开角色库，列表和详情请求均返回 200。确认导回原项目，重载页面后打开 Markdown。角色 ID 和正文保留，名字已更新。服务端在该账号下仍只有一条对应角色记录。见 `web-compare-ios.png`、`web-from-ios.png` 和 `web-reopen-markdown.png`。

## 私有图片

在 Web 上传「渡口」场景图片，打开云端预览，再同步项目。原图来自示例的 `examples/2d-rpg/src/assets/dawn.webp`。图片已单独上传，项目同步补传其余 10 个文件。见 `web-cloud-image.png` 和 `web-project-sync.png`。

从 iOS「我的 → 云端同步」测试连接，找到含 11 个文件的项目并下载工作副本。检查场景资源引用、图片路径和本机解码。下载的 WebP 与上传前均为 221,832 字节，SHA-256 均为 `b0f7431a4c9d55008291df169885b58c658567149ed5d97bb06853986fadd917`。见 `ios-cloud.png`。

在生产库用只读查询核实项目归属和图片摘要。使用应用的数据库权限时，未设置账号和设置其他账号两种情况下，均读不到该项目文件和角色。独立账号的浏览器访问测试、并发写入和冲突处理在[本地联调环境](./2026-12-27-advjs-playtest-and-studio)验证。

## 验证范围

Web 端还复现了查看角色并关闭编辑器后误建草稿、阻止角色库传输的问题。回归测试 `studio-library.spec.ts` 覆盖只查看时可继续传输、真实修改会阻止传输及重载后恢复。表单测试 `contentFormSaving.test.ts` 另核对未编辑的表单不会覆盖已有草稿，只修改 Markdown 自定义字段时也能恢复草稿。

本次线上图片验证方向为 Web 上传、原生端下载。未在实体设备或 TestFlight 上验收，也未将私有场景资源公开发布。截图为验证附件，仅列出文件名。
