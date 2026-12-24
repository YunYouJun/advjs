---
search: false
---

# Studio 创作伙伴原生 iOS 接入清单

> [!NOTE]
> 本文件已于 2026-12-24 归档，仅保留历史交接与兼容回归记录。
> 原文中「本检出仅包含 P0／P1、没有完整原生 App」的描述**已过时**：当前仓库已存在完整 SwiftUI `apps/studio-ios` App 与 `StudioKit` Managed v2 客户端，原生 P5 不再要求实现独立的六角色 REST 客户端。
> 现行权威架构见 [Studio 创作 Agent 架构规格](/specs/2026-12-24-studio-authoring-agent) 与 [渐进迁移实施计划](/plans/2026-12-24-studio-authoring-agent-migration)，跟踪 Issue 为 [#159](https://github.com/YunYouJun/advjs/issues/159)。

- 日期：2026-10-29。
- 状态：接入清单与文件兼容回归已提供；原生制作组客户端、完整 App 与 iOS 模拟器尚未验收。
- 范围：[制作组主计划 T10](./2026-10-27-studio-creative-team) 的跨端交接。原生 App 的实现与 N1–N16 验收继续以[原生计划](/plans/2026-10-21-studio-native-ios)为准，不因 Web 或本清单完成而勾选。
- 结果：本地验收记录；文件采用与恢复继续遵循[采用协议](/specs/2026-10-27-studio-creative-adoption)。

## 当前代码边界

本检出的 `apps/studio-ios` 包含 P0 探针与 P1 共享引擎、StudioKit 库，没有完整原生 App。引擎经版本化 JSON 调用共享 parser、compiler、内容序列化与资源目录；它不提供账号、网络任务、原生项目事务或制作组界面。不要将 Vue 制作组页面嵌入原生作者界面，也不要复制完整 App 到本检出以运行探针。

| 边界       | 当前源码事实                                                                                                                                                                              | 原生接入影响                                                                                                                                                        |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 制作组协议 | `packages/agent/src/creative-team/contracts.ts`、`wire.ts`，协议版本 1；六伙伴与七项新增能力有独立身份。                                                                                  | Swift 数据模型需匹配这些契约及严格响应解析，不能用人物 ID 代替伙伴 ID。                                                                                             |
| 网络入口   | `ManagedCreativeTeamClient` 固定 `/ai/v2/apps/advjs-studio-web/creative-team`；Runtime `services/ai-runtime/src/handler.ts` 当前也只接受该制作组应用 ID，并检查 Origin、audience 与身份。 | 尚无可直接换成 `advjs-studio-ios` 的制作组路由；原生 SSO 客户端 ID 不等同 Runtime 应用 ID。需要明确登记并验收应用／令牌／来源边界，不能仅改 URL 或冒用 Web Origin。 |
| 原生引擎   | `apps/studio-ios/engine/src/protocol.ts` 的引擎 API 版本为 1；操作清单由 `engine.info` 返回。                                                                                             | 引擎版本与制作组协议版本是两条独立边界；旧引擎不自动获得新任务能力。                                                                                                |
| 来源指纹   | `computeAgentProjectRevision` 与 `selectCreativeProjectFiles` 位于 Agent 共享层，尚未作为原生引擎操作提供。                                                                               | 需复用共享实现或取得逐字节一致的契约证据，不能用 Swift 默认排序／JSON 编码另算一个近似版本。                                                                        |
| 文件和媒体 | 创作成果仍是原有 `adv/` 文本、Catalog 与真实媒体；私有运行、采用日志不属于项目。                                                                                                          | 文件兼容不等于原生写入、解码、声音播放或制作组恢复已接通。                                                                                                          |

## 接入与验收清单

下表的“待接入”指完整原生 App；本机 Node 或 macOS JavaScriptCore 回归不能将其改为已通过。

| 编号 | 必需接入                     | 可核验结果                                                                                                                                                                     | 当前状态                                                   |
| ---- | ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------- |
| I01  | 原生身份与服务登记           | 正确应用／audience／账号可读取能力及本人项目；错误来源、跨账号与过期登录被拒绝。登录令牌仅由原生网络层与 Keychain 管理，试玩页面拿不到它。                                     | 待接入、待真实服务验收。                                   |
| I02  | Swift 网络协议与能力门禁     | 严格检查协议、账号、项目及运行身份；缺少服务能力时显示未开放。GET 不派发、不激活额度；POST 使用持久请求键，未知回执不自动重试。制作组 REST 状态不能当成旧单任务 SSE 事件解析。 | 待接入；共享 Web 客户端可作协议参考。                      |
| I03  | 相同的源选择与修订           | 同一文件字节在 Web／Node／JavaScriptCore／Swift 请求中产生同一 `sha256:` 指纹；忽略宿主代码及私有状态，保留允许的作者文件。覆盖中文、换行、空文件、键顺序及大小写路径。        | 共享实现存在；原生适配待接入。                             |
| I04  | 任务与本机意图恢复           | 切后台、断网、重开、取消在途后先回读实际运行／用量；同请求键不重复生成／扣点。换账号、项目或窗口后不显示或采用旧异步结果。未知结算保持阻断。                                   | 待接入、待模拟器故障验收。                                 |
| I05  | 原生项目采用协调器           | 采用前核对完整源及编译结果，按既有准备／本地事务／确认协议写入；同时编辑、存储失败、进程中断和丢失确认均能按实际文件恢复。条件撤销保留作者后续改稿及独立资源。                 | 待接入；Web IndexedDB 证明不能替代文件协调与原生日志。     |
| I06  | 图片、Catalog 与本地媒体边界 | 同一 assetId、人物／表情／场景 ID 及真实哈希／尺寸在原生导入、预览、采用、重开及 WKWebView 中一致；缺文件明确失败。只读自定义 scheme 不能越界或取得账号权限。                  | 文件／Catalog 兼容输入已加入引擎回归；真实原生显示待接入。 |
| I07  | 配音与稳定台词身份           | Markdown 与 Flow 的同一句对白按稳定 ID 绑定，未选 take 不播放；改字／声音意图／词典变化显示过期。原始音频解码、试听、正式播放、暂停与切后台另有宿主证据。                      | 引擎配置与过期诊断已有回归；真实原生音频链路待接入。       |
| I08  | 独立试玩及报告恢复           | 两个指定结局实际走通，报告冻结源位置、选择、预期／实际、未覆盖项；负责人修复后用相同条件复测。报告回执丢失后按原键恢复，不以模型计划代替执行。                                 | Web／核心证据已有；原生宿主报告待接入。                    |
| I09  | SwiftUI 作者界面             | 六伙伴入口、真实任务／费用、计划、候选编辑、合并、采用与恢复可操作；iPhone／iPad、长中文、Dynamic Type、VoiceOver 与硬件键盘均有实际轨迹。                                     | 待实现、待模拟器验收。                                     |
| I10  | 发布与关闭开关               | 未验收的制作组／图片／语音分别保持关闭；关闭生成后仍能读取历史、取消和恢复已发出的任务。上线有明确服务、策略、索引、版本与排空证据。                                           | 未启用；本清单不授权部署或收费。                           |

## Swift 客户端的协议交接

下表路径相对于已登记的制作组根路径；当前实际根路径仍是上节的 Web 路径。所有按运行读取的路径都带 `projectId` 查询参数。协议对象的根层为 `protocolVersion: 1`；能力对象直接返回字段，其他读取分别使用 `items`、`run` 或 `report`，不套用旧单任务的 `data` 解包。

| 操作                 | 路径                                                                                             | 接入约束                                                                 |
| -------------------- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------ |
| 能力及历史           | `GET /capabilities`、`GET /runs?projectId=...`                                                   | 先按实际返回的 `enabled`、能力及 `authoring` 兼容位开放界面。            |
| 运行与保存来源       | `GET /runs/:id`、`GET /runs/:id/source-state`                                                    | 来源状态同时含运行与事实指纹；重开先读取，不能隐式再启动。               |
| 开始、作者决定及事实 | `POST /runs`、`POST /runs/:id/decisions`、`POST /runs/:id/facts`                                 | 只提交作者请求与上限，不提交模型选择、派发、结算或产物身份。             |
| 修订、媒体及采用     | `POST /runs/:id/candidate-edits`、`POST /runs/:id/media-candidates`、`POST /runs/:id/milestones` | 先检查对应兼容位，持久化原请求及 `idempotency-key`；选定与写入项目分开。 |
| 试玩与收尾           | `POST /runs/:id/playtests`、`GET /runs/:id/playtests/:reportId`、`POST /runs/:id/delivery`       | 真实宿主证据、同版本实际文件与作者明确决定不可由客户端或模型伪造。       |

`idempotency-key` 是 1–128 个 ASCII 字母、数字、下划线、点、冒号或连字符；同键重放须保留原请求。源码使用 UTF-8 字节计数，当前整份创作源上限为 48 KiB／256 个文本文件；媒体原始字节不塞进源码 JSON。费用、时间和修订字段按共享契约的安全整数范围解码；客户端显示 Runtime 回执，不自行补零、改写预占或把结算未知显示为免费。

完整字段、可选兼容位与有限权限以 `packages/agent/src/creative-team/` 的解析器为准，避免在本清单复制另一份易失效的完整 schema。媒体、试玩、收尾的具体限制分别见其[采用协议](/specs/2026-10-27-studio-creative-adoption)、[试玩协议](/specs/2026-10-27-studio-creative-playtest)及[执行契约](./2026-10-28-studio-creative-execution)。

## 文件兼容回归与复现

`apps/studio-ios/engine/golden/cases.ts` 复用以下原有输入，不创建一份改写后的故事或媒体：

- `packages/agent/test/fixtures/creative-team/v2/project.json`：冻结的中文双结局源项目。
- `packages/agent/test/fixtures/creative-media-author-host.json`：Web 宿主捕获的图片采用与 Markdown 配音登记／选用文件。
- `packages/agent/test/fixtures/creative-playtest-voice-author-host.json`：Web 宿主捕获的 Flow 配音源文件。

回归包含编译、内容索引、校验、作者程序、播放器配置、Catalog、声音设置往返和改稿后的过期诊断。原始用量／历史媒体声明只是捕获的输入；测试没有重新下载、解码或播放它们，也不取得供应商认证。

特别注意：`project.playerConfig` 当前不将图片 Catalog 的人物条目自动映射成角色立绘。上述图片用例证明 Catalog 元数据可编译与往返，不能证明原生播放器已展示该图片。完整 App 仍需接入和验收相同的 Catalog 解析与媒体解析器；不能用“无编译错误”替代 I06。

从仓库根目录运行：

```bash
pnpm -C apps/studio-ios test:engine
```

这会在 Node 及不含 DOM／网络的沙箱中运行共享引擎，并核对打包闭包与体积；不启动模拟器。实际 JavaScriptCore 还需用同一批 golden 输入及同一引擎字节运行 StudioKit 的 `EngineParityTests`。本轮 macOS 临时 Swift 包的精确命令、哈希、输出和清理记录见验收附件。

完整 App 的 iOS 验收必须在包含 `StudioApp.xcodeproj` 的工作区，使用该工作区的 `scripts/simulator-session.mjs` 和现有共享设备。iPhone／iPad 串行测试，保持共享 UDID 锁，不复制完整 App、重建或清空设备来绕过环境问题。不得把 macOS JavaScriptCore、P0 探针或本文件当作原生制作组已通过验收。
