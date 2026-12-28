# Studio 图片托管技术验证

2026-12-27 · 本文记录最初的协议验证。后续使用自建 API 完成了[本地联调](./2026-12-27-advjs-playtest-and-studio)和 [Web 与 iOS 线上联调](./2026-12-28-studio-production)。上传、私有预览和项目同步的操作见[使用指南](/guide/studio/personal-library)。下文中的缺口和接入建议保留作历史记录。

## 为什么不能直接接通场景发布

在 Web Studio 中，`useManagedAssetStorage` 需要登录状态和注入的托管服务。当前 `apps/studio/src/main.ts` 没有提供该实例，也没有初始化 `configureManagedCloudSync`。即使注入同一个服务，两条调用路径仍有以下差异。

| 环节         | 场景发布 `assetUpload.ts`                                   | 项目同步 `cloudSync.ts` 与保留的服务测试                                                   |
| ------------ | ----------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| 申请上传     | `projectId`、`assetId`、`fileName`、`mimeType`、`sha256` 等 | `key`、`bytes`、`contentType`，键形如 `adv-projects/ferry/adv/assets/backgrounds/pier.png` |
| 接收上传地址 | 顶层 `putUrl`、`uploadId`                                   | `upload.url`、`upload.uploadId`                                                            |
| 确认写入     | `completeUpload`，期望资源目录条目                          | `finalizeUpload`，返回项目文件元数据                                                       |
| 读取预览     | 原场景上传方法只负责发布                                    | `createPreview`，按逻辑键换取短期读取地址                                                  |

把场景上传器的真实参数传给 `apps/studio/tests/contracts/advjsAssets/service.js`，预约时返回 `INVALID_INPUT`，没有发送 PUT。该文件是仓库保留的测试实现，无法证明线上已有可用服务。

## 本地复现

在仓库根目录运行以下命令。测试只监听本机随机端口，使用临时项目目录，不需要云账号、存储密钥或外网。

```bash
pnpm -C apps/studio exec vitest run src/__tests__/managedImageRoundtrip.test.ts
node --test apps/studio/tests/contracts/advjsAssets/test/service.node.cjs
```

`managedImageRoundtrip.test.ts` 的两项测试分别复现拒绝原因和成功路径。连同 Studio 的上传、同步分类、资源目录与预览相关测试，共 7 个文件、36 项通过。服务测试另有 7 项通过。

本机已有的 `@advjs/agent` 构建产物缺少当前源码的导出，直接运行 Studio 的 `vue-tsc --noEmit` 会报错。把该包的最新声明构建到临时目录，通过临时配置引用这些声明后，Studio 全量类型检查通过。未修改项目的类型配置。

1. 同步客户端调用保留的预约、确认、预览逻辑。测试替代函数调用的外层封装、元数据仓库和对象存储。通过本地 HTTP 服务实际 PUT、GET 一张 PNG，检查类型和逐字节内容。
2. 将取回的图片和分片资源目录写入临时项目。场景 `pier` 引用 `background/sunset`，对应文件 `backgrounds/pier.png`，三者名称刻意不同。
3. 重新从磁盘读取项目，用 `compileProject` 编译，诊断为空。通过 `useStudioAdvConfig` 的预览地址再次读到原始图片，保存的项目文本中没有本地服务地址、`blob:` 或私有对象路径。

## 接入前还需验证

1. 和自建 API 对齐登录会话、项目归属、单对象上传凭证、服务端校验和短期预览地址。先确认真实接口及返回结构，再接入 Studio，保留本地创作能力。
2. 在测试环境用两个账号验证隔离，覆盖过期地址重新申请、配额不足、重试与取消。检查浏览器跨域请求和实际对象存储返回的文件类型、大小与校验值。
3. 用真实 Studio 页面发布一张场景图，关闭并重新打开项目，在另一台设备取回图片并试玩。确认失败时原文件和资源引用不变，临时链接不会进入分享包。

本轮没有接入线上登录、部署服务、写入真实 COS 或修改生产上传路径。公开游戏发行仍按 [COS 存储与发布规范](/guide/assets/cos) 单独处理。
