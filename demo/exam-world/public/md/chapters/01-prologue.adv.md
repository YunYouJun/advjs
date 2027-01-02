---
title: 绝密★启用前：如果电话亭
syntax: 2
---

## 如果电话亭 {#start}

【街头，傍晚，外景】

```yaml
type: background
name: phonebooth
transition:
  name: fade
  duration: 420
```

> 夕阳落下来之前，街角多了一座贴着「绝密★启用前」封条的红色电话亭。

```yaml
type: when
condition: playCount >= 1
```

@考官
等等……监控显示你已经重考过至少一次了。这次带没带上一周目的小抄，监考系统可都记着呢！

> 你抓起电话听筒，脑海里闪过一个危险而荒诞的念头。

- [对着话筒许愿：如果全世界都是做题王！](#wish)

  ```yaml
  id: make-exam-wish
  ```

- [先看一眼电话亭侧面的免责声明](#disclaimer)

  ```yaml
  id: read-disclaimer
  actions:
    - type: variables/increment
      key: examScore
      by: 5
  ```

## ISO-985 许愿免责条款 {#disclaimer}

```yaml
type: sfx
action: play
asset: sfx/page-flip
gain: 0.85
```

> 你凑近电话亭玻璃，上面印着三行蝇头小字：

> **第一条**：本产品仅负责修改世界规则，不负责帮您写「解：」。

> **第二条**：若许愿后出现「看云朵自动作辅助线」「喝水前先求定义域」等症状，均属正常应试反应，恕不退费。

> **第三条**：解释权归出题组所有。祝您做题愉快！

- [……槽点太多了，不管了，直接许愿！](#wish)

  ```yaml
  id: wish-after-disclaimer
  ```

## 世界线切换 {#wish}

```yaml
type: sfx
action: play
asset: sfx/school-bell
gain: 0.85
```

```yaml
type: bgm
action: set
asset: bgm/exam-hall
loop: true
gain: 0.6
fade:
  in: 600
  out: 400
```

> “哔——”电话那头没有客服，只有一声清脆的交卷铃声。

```yaml
type: camera
action: flash
color: white
duration: 380
```

```yaml
type: camera
action: shake
intensity: medium
duration: 360
```

```yaml
type: background
name: classroom
transition:
  name: cut
```

【统一考场，早自习，内景】

```yaml
type: tachie
enter:
  - name: 卷王同桌
    position: left
    motion: slide-left
  - name: 小云
    position: right
    motion: slide-right
```

@卷王同桌
早自习铃响了！黑板写着距人生大考还有 0 天，你一个全校第一的「做题王」，还有空盯着窗外发呆？[^做题王]

@小云
诶？我明明只是想来买一杯珍珠奶茶的呀……对了，如果把珍珠全吸完，杯子是不是就变成「空集」啦？[^跨次元搭档]

@卷王同桌
别接她的话！快拿起 2B 铅笔跟我下楼——今天的奶茶店，已经变成第一考点了。

- [拿起 2B 铅笔，冲向第一考场](milktea#start)

  ```yaml
  id: go-to-milktea
  ```

[^做题王]: 2026–2027 全网爆火的应试脑抽象符号：寸头、黑框眼镜、宽大蓝白校服，眼里只有分数与步骤。本剧由 **ADV.JS** 纯 Markdown 剧本驱动。

[^跨次元搭档]: 为了尊重原作、避免版权与 OOC 争议，本剧特别邀请云游君原创形象 **小云** 戴着云朵发卡友情客串天然呆转学生！小云形象设计：**云游君**。
