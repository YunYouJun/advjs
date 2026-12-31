# 云乐坊 · 星海来信

在仓库根目录运行 `pnpm demo:letter`。小云递来一张空白车票。你可以在六个车站留下记忆，最后和她一起拆开云游君寄往云乐坊的信。点击对白推进，按 Tab 移动焦点，按 Enter 或空格确认。调频时用方向键改变频道。按 Esc 关闭面板并返回原按钮。

## 两种读法

- 直接前往下一站，可以读完原有的六个故事和双结局。每站只把一项决定交给下一站，六个短篇仍能从首页单独游玩。
- 在每站结束时打开「票背来信」，以新的身份回看刚刚发生的事。每次回信会留下一项决定。六封都回复后，结局页可以读「终章加笔」。中途关掉网页，回到这封信时仍能继续。
- 封面的「旅程册」记录六枚站印和两枚结局印。点已解锁的印记才查看插画。「设置」支持中英文、字号和无图阅读。网络中断时可继续读原文，恢复后再试。

## 更新内容

- `demo/shared-stories/stories/` 是首页和本作共享的 AdvScript。运行 `pnpm exec tsx scripts/home-stories.ts` 更新编译产物。共享入口只暴露分站加载器、元数据和观测站插件。
- `journey.ts` 负责站点顺序与跨站记忆。`letter.adv.md` 是尾声，`postcards/*.adv.md` 是六封来信和终章加笔。启动和构建会编译新增内容，也可以运行 `pnpm exec tsx demo/star-letter/compile.ts`。新章节使用独立 Runtime，跨站变量有明确名称。
- `locales/en/` 的翻译包按站和剧本哈希匹配。修订文案后同时更新对应包，运行下方测试检查遗漏。翻译只作用于展示层，切换语言保留选项、活动和车票。
- `art.ts` 复用原故事插画，按需跨域读取并解码，预算为 48 MiB，请求超时为 8 秒。站点素材需要联网。脚本加载失败时保留上一站，可以重试。需要离线提供插画时，请先确认素材许可并改为本地资源地址。

## 车票与发行升级

在「我的车票」中载入分支、导入或导出 JSON。开始新旅程会保留旧档。两个页面同时推进时，后写入的页面保留独立分支，玩家可以选择继续哪一张。Web Locks 串行化提交，IndexedDB 只负责按槽位分配修订号。浏览器缺少其中任一能力时，新页面首次写入也会另存。空间不足时可导出当前进度，释放浏览器空间后再点「重试存档」。请先备份需要保留的车票。

旧键 `advjs:star-letter:1` 只读。新槽使用前缀 `advjs:star-letter:2:`，`advjs:star-letter:active` 记录活动槽。切换前会读回并校验新票。旧程序保存在 `releases/`，兼容规则在 `upgrades.ts`，按站点和旧版程序哈希查找。同一站可以登记多个旧版本，只有来源与目标版本均匹配才会加载对应旧程序。纯文案变更允许原位恢复剧情，结构变更需要玩家同意从指定锚点重新开始。缺少规则、来源损坏或旧版活动尚未完成时保留原档。损坏索引的原始备份用于排查和人工恢复，不能当作普通车票直接导入。

## 验证

运行 `pnpm exec vue-tsc -p demo/star-letter/tsconfig.json`、`pnpm vitest run tests/unit/production` 和 `pnpm test:demo:letter`。最后一项使用 Playwright 的 Chromium。设置 `ADV_LETTER_BROWSER=webkit` 可改用 WebKit。静态构建位于 `demo/star-letter/dist`，从 HTTP 服务访问。生产构建测试复用本地图片和音频夹具，正常游玩时不会打包这些夹具。

<details>
<summary>隐藏路线提示</summary>

图书室再读一页并说出口。到观测站后，调快时间流速两次，在频道 7 发送读数。再观测两次并回应目光。到达云乐坊后邀请小云下车。

</details>

## 复用本次引擎接口

以下接口来自当前工作区。使用已发行包前，先确认目标版本包含相应导出。

- `@advjs/assets` 的 `createChapterCache({ budget, concurrency, retries, timeoutMs, estimate, load })` 接受字节预算、并发上限、重试次数、解码前估算和宿主加载器。`load(key, signal)` 返回包含 `value`、`bytes` 和可选 `release()` 的对象。调用 `await cache.enter(required, predicted, onProgress)` 后，先检查 `stale` 和 `failures` 再调用 `cache.get(key)`。可用 `await cache.whenReady(key)` 等待单一资源。预算不足会跳过预测，预测任务不阻塞进站。离开游戏时调用 `dispose()`。详见 `art.ts`。
- `@advjs/core/compiler` 的 `migrateStoryText(snapshot, previous, current)` 只接受纯文案修订，带术语偏移的正文不能直接变更。剧情结构变化时使用 `restartStorySnapshot(snapshot, previous, current, rule, plugins)`，由作者指定源、目标哈希和源章节，在新锚点重新进入。仅复制 `transfer` 中列出的旧变量，按 `defaults` 补充新变量，放弃旧历史、舞台和当前位置。待处理活动不能重启。两个接口均返回 `{ backup, migrated }`，不会写入存储。结构性重启取得玩家同意后另存，读回验证成功前保留旧档。
- `@advjs/core/authoring` 的 `runStoryRoutes` 接受 Runtime 配置和路线数组。下面的用例使用星海观测站，按选项 ID 依次观测两次、返回并回应目光。也可以使用唯一可见的 `label`，或用 `{ activity: 'observatory/calibrate', result: 7 }` 回应活动。开启 `verifySaves` 会在每个停顿点创建新运行时并校验存读档，适合短路线。

```ts
import { runStoryRoutes } from '@advjs/core/authoring'
import { chapter, plugins } from './journey'

const { program, variables } = await chapter('scifi')
const report = await runStoryRoutes({ program, plugins, initialVariables: variables }, [{
  name: '来自星海的目光',
  steps: [1, 1, 1, 1, 3].map(n => ({ choiceId: `choice-${n}` })),
  verifySaves: true,
  expect: { end: 'contact#node-5', variables: { observationCount: 2 } },
}])
console.log(report.nodes, report.choices, report.ends)
```

`hit` 和 `total` 分别是实际命中数与编译产物中的总数，`missing` 列出未命中地址。一次都没有到达的分支仍可能通过其他条件解锁。`exploreStoryRoutes` 可在设定上限内探索路线，含活动的场景需要提供实际结果样本。仓库根目录的 `node packages/advjs/bin/adv.mjs debug routes demo/shared-stories/stories/last-tram --cases demo/shared-stories/routes/last-tram.json --strict-coverage` 可重放三个明确的结局。
