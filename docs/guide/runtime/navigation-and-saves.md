# 运行时导航与存档

键盘、鼠标、手柄和快进设置见[玩家操作与已读记录](./controls)。

ADV.JS 会先把 Markdown 或 Flow 编译成纯数据 `RuntimeProgram`，再由浏览器、CLI 和 Studio 共用的 `createAdvRuntime()` 执行。宿主只负责输入、渲染和存储，不再各自解释章节跳转。

## 稳定节点与精确跳转

可被链接的标题或场景使用 `{#node-id}` 声明稳定 ID：

```adv
【天文台，夜，内景】 {#observatory}

## 比对结果 {#compare-result}
```

选择使用普通 Markdown 链接：

```adv
- 留在当前场景
- [观察星图](#observatory)
- [进入第二章](chapter-2)
- [直接查看结果](chapter-2#compare-result)
```

| 目标                 | 含义               |
| -------------------- | ------------------ |
| 无链接               | 按剧本顺序继续     |
| `#node-id`           | 当前章节的稳定节点 |
| `chapter-id`         | 目标章节入口       |
| `chapter-id#node-id` | 目标章节的稳定节点 |

目标在编译阶段解析为 `{ chapterId, nodeId }`。未知章节、未知节点、重复 ID、空 fragment 和多个 `#` 都会阻止 Program 生成；运行时不会按标题或文件名模糊匹配。

## 嵌入现有游戏

构建工具使用 `@advjs/core/compiler` 编译 Markdown；玩家运行时使用 `@advjs/core/runtime` 执行 JSON Program。宿主负责自己的画面、输入、存档与业务活动。包版本边界、按需加载、任务桥接和参考适配器见[轻量运行时与 Web 游戏嵌入](./embedding)。

单独的 YAML `type: end` 会结束当前剧情分支，后面的对白或业务动作不会自动执行；可选 `text` 用于结束画面。`type: when` 也可作用于该结束节点。

## Runtime API

```ts
import { createAdvRuntime } from '@advjs/core'

const runtime = createAdvRuntime({
  program,
  initialVariables: { observationCount: 0 },
  plugins,
})

await runtime.start()
await runtime.next()
await runtime.choose('choice-1')
await runtime.go('chapter-2#compare-result')

const snapshot = runtime.snapshot()
runtime.back()
runtime.forward()
runtime.restore(snapshot)
```

`runtime.state` 和 `runtime.current` 对外是克隆后的只读数据。`subscribe()` 可消费舞台、活动、恢复和回退等 Effects，但订阅者不应修改剧情游标。

## 剧情时间线

`timeline()` 按发生顺序返回当前位置之前的停留点。每一项包含访问 ID、游标、状态、经过的章节入口和锚点（`routes`）以及是否允许回溯（`canRewind`）。同一句对白可能出现多次，使用访问 ID 区分。已读列表 `visited` 按地址去重，不能替代时间线。

```ts
// 找到最近一次可以回去重新选择的位置。
const stop = runtime.timeline().findLast(item => item.canRewind && item.status === 'waiting-choice')
if (stop)
  runtime.rewind(stop.id)
```

`rewind(id)` 原子恢复游标、变量、舞台、持久音轨、待处理活动、已读和选择记录。它只发布一次回退和必要的恢复效果，不重跑沿途的剧情、动作、语音和音效。返回值与 `back()` 相同。Trace 记录一次 `back`，显式回溯携带 `input.checkpointId`。跨越禁止回退的互动会在状态改变前被拒绝。失效、未知或位于前进路径上的 ID 会收到 `ADV_RUNTIME_UNKNOWN_CHECKPOINT`。

玩家在「回看」中可点选历史对白、选择和互动。游戏中的流程图把已访问的锚点关联到经过它后首次停留的位置，重复经过时取最近一次可回溯记录。标题页的流程图仍展示跨周目解锁进度。旧档未记录的历史、仅在其他周目访问的位置和从未到达的位置都无法还原。若只想按地址前往节点，可使用 `go()`。

## Snapshot 与 checkpoint

`RuntimeSnapshot` 是完整 JSON 快照，包含：

- Program 的 `id` 和语义 `hash`；
- 当前游标、变量、舞台、选择历史、已读节点和待处理活动；
- 当前路线的可回退 checkpoint；
- schema 版本和创建时间。

从 v3 开始，快照在当前状态中保存完整的已读节点（`visited`）和选择记录（`choices`）。每个 checkpoint 分别检查这两项历史。与当前历史开头完全一致时，只保存对应的长度，恢复时按长度取出前缀。分支内容不一致时，该项仍保存完整数组。长度必须是非负整数，且不能超过对应数组的长度。

v4 的第一个 checkpoint 和之后每隔 32 个 checkpoint 都保存完整的变量与舞台，其余位置只保存有变化的块。没有写入的块沿用前一个位置的值，待处理活动等临时字段不会继承。当前状态始终完整。应用通过 `timeline()` 读取摘要，无需自行展开快照。

Runtime 可读取 v2、v3 快照，再次保存时写入 v4。旧档仅能恢复原有检查点，不会补造更早的记录或未保存的锚点轨迹。只支持旧格式的客户端无法读取 v4。Program 版本和匹配规则不变。

在离开可见内容、应用选择、执行显式跳转和完成活动前，Runtime 会建立 checkpoint。`back()` 恢复最近一个 checkpoint；连续相同状态会折叠。默认保留整条当前路线，长篇或无限循环的宿主可通过 `createAdvRuntime({ program, maxCheckpoints: 500 })` 限制数量。上限同样作用于读档，设为 0 可关闭历史。

`rewind()` 或 `back()` 后的当前会话会保留 redo 状态。此时 `next()` 优先恢复下一份历史状态，显式 `forward()` 也可完成同样操作；恢复到时间线前端后，`next()` 才继续执行新剧情。回退后执行新的选择、跳转或活动结果会清空 redo 并形成新分支。redo 不写入存档，`restore()` 后为空。

`go()` 是正式剧情命令：它保留当前变量和舞台，再把游标移到精确地址。Studio 的任意节点预览不是 `go()`；它通过 `derivePresentationState(program, target, variables)` 从源码顺序推导隔离的演出态，不执行 action、选择、插件活动或持久化副作用。

恢复前会校验 schema、Program ID、Program hash、JSON 数据和所有游标。剧本执行语义改变后，旧快照会以 `ADV_RUNTIME_SNAPSHOT_MISMATCH` 被拒绝，而不是在错误节点继续执行。

若快照处于 `waiting-activity` 且插件声明支持恢复，恢复会重新发出 `activity.request` Effect，宿主可重新呈现互动界面。`activityRollback: 'unsupported'` 的待处理活动会拒绝恢复；具体边界见[插件与活动](./plugins-and-activities)。

### 旧存档换行迁移 {#markdown-save-migration}

旧版编译器可能在多行旁白等展示文字中保留 CRLF。升级后先检查已发行 Program 与新 Program 的 ID 和哈希。两者一致时按原方式 `restore`。哈希变化时保留存档备份，用发行时的原始 Program 和重新编译的目标 Program 做一次显式转换。

```ts
import type { RuntimeProgram } from '@advjs/runtime'
import { migrateMarkdownSnapshotLineEndings } from '@advjs/core/compiler'
import { createAdvRuntime } from '@advjs/runtime'

async function openSave(snapshot: unknown, released: RuntimeProgram, current: RuntimeProgram) {
  const copy = await migrateMarkdownSnapshotLineEndings(snapshot, released, current)
  const runtime = createAdvRuntime({ program: current })
  runtime.restore(copy)
  return runtime
}
```

示例适用于无需插件的作品。有活动插件时，在创建运行时的选项中传入作品要求的 `plugins`。转换器核对原快照和两个程序各自的哈希，只允许内置正文、对白、旁白、选项文字及词条展示内容的换行规范化，以及对应的词条区间调整。它验证新快照后返回副本，保留变量、历史、检查点和待处理活动。

缺少旧版 Program 时，单凭快照无法确认哈希变化的原因。请保留旧档并找回发行产物。剧情、目标地址、动作或插件参数发生变化时，转换器会拒绝迁移。不要手工覆盖快照哈希。

### 发行后的剧情修订 {#released-story}

普通 `restore` 仍要求作品和程序哈希匹配。为每个兼容版本保留实际发行的 Program、从旧哈希到新哈希的规则和旧版车票。只在玩家打开旧档时按需加载。两个迁移接口都返回 `{ backup, migrated }`，存储仍由宿主控制。

- `migrateStoryText(snapshot, previous, current)` 适用于作者已核准的对白、旁白和选项展示文字修订。修改选项目标、条件、动作、插件、标识或剧本结构时会拒绝迁移。包含词条区间的文案请先核对上面的换行迁移规则。
- `restartStorySnapshot(snapshot, previous, current, rule, plugins)` 适用于结构变更。先展示将要重启的位置与会丢失的本站历史，得到玩家确认后再执行。旧活动仍在等待时应保留原档。新程序会从作者指定的锚点开始，重新执行场景逻辑，清空旧舞台和回退历史。

```ts
import type { StoryRestartRule } from '@advjs/core/compiler'

// 哈希由发行时的兼容清单给出。这里只展示规则的数据形状。
const rule: StoryRestartRule = {
  fromHash: previousReleaseHash,
  toHash: currentReleaseHash,
  fromChapter: 'tram',
  anchor: { chapterId: 'tram', nodeId: 'bookshop' },
  transfer: { oldName: 'passenger', visits: 'count' },
  types: { passenger: 'string', count: 'number' },
  optional: ['visits'],
  defaults: { count: 0 },
}
```

`transfer` 的键是旧变量名，值是目标变量名。上例要求旧档里有字符串 `oldName`。只有 `visits` 允许缺省，目标 `count` 缺省为 0。每个目标变量都要用 `types` 声明类型，或提供可用于推断类型的默认值。两者都缺少时，迁移会终止并保留旧档。未列出的变量不会从旧档带入。跨章记忆若依赖已访问节点或 CG，须在重启前转成明确的业务字段。

先在目标 Runtime 恢复并检查结果，写入新槽、读回校验后再切换活动槽。写入失败时保留原档，并允许导出。可参考[《星海来信》](../demos#star-letter)的 `demo/star-letter/upgrades.ts` 与 `wallet.ts`。示例用 Web Locks 串行化提交，用 IndexedDB 事务核对槽位修订号。单独的浏览器存储适配器只负责单槽的索引和正文，不会代替宿主决定分支策略。

## Storage adapter

存储不属于状态转移核心。浏览器和 Node 实现同一个接口：

```ts
interface RuntimeSaveRecord {
  id: string
  snapshot: RuntimeSnapshot
  metadata?: JsonObject
  updatedAt: number
}

interface RuntimeSaveSummary extends Omit<RuntimeSaveRecord, 'snapshot'> {
  cursor: RuntimeAddress
}

interface RuntimeSaveIndex {
  get: (id: string) => Promise<RuntimeSaveSummary | undefined>
  list: (idPrefix?: string) => Promise<RuntimeSaveSummary[]>
  updateMetadata: (id: string, patch: JsonObject, expectedUpdatedAt: number) => Promise<RuntimeSaveSummary | undefined>
}

interface RuntimeStorage {
  readonly index?: RuntimeSaveIndex
  list: () => Promise<RuntimeSaveRecord[]>
  get: (id: string) => Promise<RuntimeSaveRecord | undefined>
  set: (record: RuntimeSaveRecord) => Promise<void>
  remove: (id: string) => Promise<void>
}
```

截图、备注和槽位名放在 `metadata`，不进入执行快照。Core 提供 clone-safe 内存实现，浏览器使用本地存储适配器，CLI 使用原子写入的 JSON 文件适配器。

`index` 是可选能力。它按槽位提供当前地址、时间与元数据，列表按更新时间降序排列，可用 ID 前缀限制范围。`updateMetadata` 在时间匹配时合并传入字段，保留原存档时间。找不到槽位或时间已变时返回 `undefined`。没有实现索引的适配器可以保留原来的四个方法，客户端会从完整记录提取摘要。

## 浏览器存档槽位

浏览器客户端在 `RuntimeStorage` 之上使用统一的 `GameSaveController`，手动、快速和自动存档保存的都是同一种 `RuntimeSnapshot`：

| 类型     | 默认数量 | 写入方式                                     |
| -------- | -------: | -------------------------------------------- |
| 手动存档 |       60 | 玩家在存档菜单中选择槽位，可保存备注和缩略图 |
| 快速存档 |        1 | 游戏界面的快速存档按钮覆盖该槽位             |
| 自动存档 |        5 | 写满后覆盖最旧的自动槽位                     |

浏览器将每个槽位的索引与快照正文分开保存。卡片从索引读取地址、时间、备注和缩略图，选中读档后才读取并校验正文。自动轮换只取自动槽位的摘要。旧版单条记录首次取摘要时需解析正文，后续读取复用缓存，原值改变时重新解析。读取旧档不会改写它，保存或修改备注时只迁移该槽位。旧客户端无法读取分离后的格式。

覆盖存档时，先写入新正文，再替换索引，最后删除旧正文。写入失败会保留旧档，因此覆盖期间需要临时容纳两份正文。若索引缺失或解析失败，适配器仅在存在唯一可校验的同槽正文时重建索引。仅存在于损坏索引中的备注和缩略图无法恢复。遇到多个候选正文、未知索引版本或索引与正文不一致时会报错。

浏览器存储会对序列化后至少 32768 个 UTF-16 码元的 v3、v4 快照（v2 为 131072 个）尝试无损压缩，只在压缩后更小时使用。读取时自动解压并校验，旧版普通 JSON 存档可继续使用。新压缩存档需要支持该格式的客户端。请通过 `RuntimeStorage` 读写存档，避免直接解析浏览器存储中的内部格式。

自动存档只在适合恢复的稳定位置创建：开始或显式跳转、进入新章节、等待选择、等待或完成互动活动，以及剧情结束。`restore()`、`rewind()`、`back()` 和 `forward()` 都不会创建新自动存档。

```ts
import {
  createGameSaveController,
  createManualSaveSlot,
  QUICK_SAVE_SLOT,
} from '@advjs/client'

const saves = createGameSaveController({ storage })

await saves.save(createManualSaveSlot(1), runtime.snapshot(), {
  memo: '进入分支前',
})
await saves.save(QUICK_SAVE_SLOT, runtime.snapshot())
await saves.autoSave(runtime.snapshot())

// 只展示槽位时使用摘要。保存备注时传入之前取得的时间，防止覆盖新档。
const slot = createManualSaveSlot(1)
const card = await saves.summary(slot)
if (card)
  await saves.updateSummary(slot, { memo: '回到第一个分支' }, card.updatedAt)

const automatic = await saves.listSummaries('auto')
if (automatic.length) {
  const record = await saves.read(automatic[0].slot)
  if (record)
    runtime.restore(record.snapshot)
}
```

`summary()`、`listSummaries()` 和 `updateSummary()` 返回的摘要只包含 `slot`、`cursor`、`updatedAt` 和 `meta`。`read()`、`list()` 和 `updateMeta()` 仍返回含快照的完整记录。仅修改备注或缩略图时优先使用 `updateSummary()`，避免重新压缩正文和改变存档顺序。

存储命名空间由宿主提供稳定游戏 ID；因此 `play` 加载不同的 `pominisId` 时会使用彼此隔离的槽位。未指定命名空间的普通项目继续使用默认槽位。槽位到具体 storage key 的编码属于客户端实现细节，不应由主题或游戏脚本自行拼接。

CLI 的保存、恢复和回退命令见 [CLI](/guide/cli#adv-play)。
