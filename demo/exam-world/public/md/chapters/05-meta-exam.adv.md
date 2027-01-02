---
title: 终审考场：引擎防作弊抽查
syntax: 2
---

## 监考系统亲自下场 {#start}

```yaml
type: fx
action: clear
duration: 220
```

【ADV.JS 终审监考室，夜，内景】

```yaml
type: background
name: exam-hall
transition:
  name: fade
  duration: 420
```

```yaml
type: bgm
action: set
asset: bgm/exam-hall
loop: true
gain: 0.58
fade:
  in: 500
  out: 400
```

```yaml
type: tachie
exit:
  - name: 卷王同桌
    motion: fade
  - name: 小云
    motion: fade
enter:
  - name: 考官
    position: center
    motion: emphasis
```

@考官
停下！在发放《全国联考成绩单》之前，**ADV.JS 引擎**决定亲自下场监考！

```yaml
type: when
condition: playCount >= 1
```

@考官
好啊，跨周目存档检测到你已经考过一次了！别想靠背答案蒙混过关！

```yaml
type: activity
use: exam-world/anti-cheat
```

```yaml
type: actions
when: antiCheatDodgeCount >= 3
actions:
  - type: variables/push-unique
    key: unlockedAchievements
    value: blank-chaser
```

```yaml
type: when
condition: antiCheatDodgeCount >= 3
```

@考官
你追着交白卷按钮跑了整整三圈……这份执着拿去刷五年真题早保送了！

```yaml
type: actions
when: playCount >= 1
actions:
  - type: variables/push-unique
    key: unlockedAchievements
    value: meta-cheater
```

## 成绩单封口判定 {#route-ending}

> 扫描仪发出“嘀——”的一声，最终的红印已经重重落在了你的成绩单上。

- [拆封领取成绩单：新任出题人](#end-new-examiner)

  ```yaml
  id: open-end-new-examiner
  when: metaTakeover
  ```

- [拆封领取成绩单：痛失“解：”字](#end-forgot-jie)

  ```yaml
  id: open-end-forgot-jie
  when: '!metaTakeover && forgotJie && !ranAway && syncScore < 4'
  ```

- [拆封领取成绩单：解法变简单了](#end-simple-solution)

  ```yaml
  id: open-end-simple-solution
  when: '!metaTakeover && syncScore >= 4 && !ranAway'
  ```

- [拆封领取成绩单：跑吧，做题王](#end-run-away)

  ```yaml
  id: open-end-run-away
  when: '!metaTakeover && (ranAway || (rebelScore >= 4 && !forgotJie && syncScore < 4))'
  ```

- [拆封领取成绩单：全国卷状元](#end-top-scorer)

  ```yaml
  id: open-end-top-scorer
  when: '!metaTakeover && !ranAway && rebelScore < 4 && syncScore < 4 && !forgotJie'
  ```

## 结局：新任出题人 {#end-new-examiner}

```yaml
type: fx
preset: sunset
intensity: 0.35
duration: 360
```

> 你夺过的红笔变成了编辑器光标。屏幕闪烁了一下，全世界的题干突然都可以用 `.adv.md` 自由重写。

@小云
哇，以后的第一题是不是可以写成“今天想吃什么”呀？

```yaml
type: actions
actions:
  - type: variables/set
    key: ending
    value: new-examiner
  - type: variables/push-unique
    key: unlockedEndings
    value: new-examiner
  - type: variables/increment
    key: playCount
    by: 1
```

```yaml
type: end
text: 结局：打不过就加入 · 新任出题人
```

## 结局：痛失“解：”字 {#end-forgot-jie}

```yaml
type: sfx
action: play
asset: sfx/red-stamp
gain: 0.92
```

```yaml
type: camera
action: shake
intensity: hard
duration: 420
```

```yaml
type: fx
preset: grayscale
intensity: 0.9
duration: 320
```

> 你的草稿纸被装裱进《全国十大可惜错题博物馆》。解说牌只有五个大字：**“未写解扣光！”**

@小云
摸摸头……下次我们把“解：”字提前纹在答题卡上好不好？

```yaml
type: actions
actions:
  - type: variables/set
    key: ending
    value: forgot-jie
  - type: variables/push-unique
    key: unlockedEndings
    value: forgot-jie
  - type: variables/increment
    key: playCount
    by: 1
```

```yaml
type: end
text: 结局：痛失「解：」字
```

## 结局：解法变简单了 {#end-simple-solution}

```yaml
type: sfx
action: play
asset: sfx/cheer-ding
gain: 0.86
```

```yaml
type: bgm
action: set
asset: bgm/sunset-escape
loop: true
gain: 0.62
fade:
  in: 700
  out: 400
```

```yaml
type: fx
preset: warm
intensity: 0.65
duration: 480
```

```yaml
type: tachie
exit:
  - name: 考官
    motion: fade
enter:
  - name: 小云
    status: happy
    position: center
    motion: hop
```

> 从那天起，你的草稿纸再也没有炫技的缩写。每一道题的旁边，都多了一朵小云画的云。

@小云
谢谢你呀，做题王。你的解法，我终于全都看懂啦！

```yaml
type: actions
actions:
  - type: variables/set
    key: ending
    value: simple-solution
  - type: variables/push-unique
    key: unlockedEndings
    value: simple-solution
  - type: variables/increment
    key: playCount
    by: 1
```

```yaml
type: end
text: 结局：解法变简单了
```

## 结局：跑吧，做题王 {#end-run-away}

```yaml
type: sfx
action: play
asset: sfx/cheer-ding
gain: 0.86
```

```yaml
type: bgm
action: set
asset: bgm/sunset-escape
loop: true
gain: 0.62
fade:
  in: 700
  out: 400
```

```yaml
type: background
name: sunset-wall
transition:
  name: dissolve
  duration: 480
```

```yaml
type: tachie
exit:
  - name: 考官
    motion: fade
enter:
  - name: 小云
    status: happy
    position: center
    motion: hop
```

> 你们把整座考场甩在身后，晚霞染红了没来得及装订的纸页。命运追过来时，只捡到一架落地的纸飞机。

@小云
跑吧，做题王！下一站，去看看没有标准答案的地方！

```yaml
type: actions
actions:
  - type: variables/set
    key: ending
    value: run-away
  - type: variables/push-unique
    key: unlockedEndings
    value: run-away
  - type: variables/increment
    key: playCount
    by: 1
```

```yaml
type: end
text: 结局：跑吧，做题王
```

## 结局：全国卷状元 {#end-top-scorer}

```yaml
type: fx
preset: sepia
intensity: 0.45
duration: 420
```

> 你拿下了毫无瑕疵的高分与绝密红印。广播一遍遍念着你的准考证号，只有手里的杯子永远装着常温白开水。

@考官
恭喜状元！下次重考，要不要试试把解法写简单一点？

```yaml
type: actions
actions:
  - type: variables/set
    key: ending
    value: top-scorer
  - type: variables/push-unique
    key: unlockedEndings
    value: top-scorer
  - type: variables/increment
    key: playCount
    by: 1
```

```yaml
type: end
text: 结局：全国卷状元·但喝了一辈子白开水
```
