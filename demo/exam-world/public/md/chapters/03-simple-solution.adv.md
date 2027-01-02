---
title: 第二考场：解法变简单了
syntax: 2
---

## 情感与人际关系现代文阅读 {#start}

```yaml
type: fx
action: clear
duration: 220
```

【统一考场，午后，内景】

```yaml
type: background
name: classroom
transition:
  name: crossfade
  duration: 420
```

```yaml
type: sfx
action: play
asset: sfx/page-flip
gain: 0.85
```

```yaml
type: reading
action: enter
surface: paper
title: 2027 年全国统一情感资格考试（甲卷）
choiceStyle: inline
echoChoice: true
transition: fade
```

> **一、现代文阅读（本题共 6 分）**

> 放学后，窗边的微风吹动了草稿纸。**她**抬头看着你手里写了三页的拉格朗日证明，小声说：“{你人真的很好|好人卡预警}，但我最近想专注学习——”{wait:260}

> 请结合上下文分析：句子中“_真的很好_”四个字在文中的作用是什么？

- [A. 欲抑先扬，委婉发好人卡（标准答案）](#reading-a)

  ```yaml
  id: reading-choice-a
  actions:
    - type: variables/increment
      key: examScore
      by: 15
  ```

- [B. 说明我确实优秀，她一定暗恋我！](#reading-b)

  ```yaml
  id: reading-choice-b
  ```

- [C. 管它什么修辞，先问问小云想吃什么](#reading-c)

  ```yaml
  id: reading-choice-c
  actions:
    - type: variables/increment
      key: syncScore
      by: 1
  ```

## 阅读理解：标准答案 {#reading-a}

> **【红笔批注 +15 卷王分】** 精准命中采分点「委婉拒绝」。但不知为何，试卷边缘落了一滴眼泪。

```yaml
type: reading
action: divider
```

> 接下来是压轴大题（12 分），请在**机读答题卡**上作答，务必牢记全国卷的古老铁律。

- [展开压轴题答题卡，开始作答](#answer-sheet-node)

  ```yaml
  id: open-answer-sheet-a
  ```

## 阅读理解：彻底翻车 {#reading-b}

```yaml
type: sfx
action: play
asset: sfx/red-stamp
gain: 0.85
```

> **【红笔批注 × 0 分！】** 阅读理解严重脱离文本！建议立刻重修《高中现代文阅读五年真题》。

```yaml
type: reading
action: divider
```

> 考官冷笑一声，把真正的压轴大题（12 分）推到了你面前。

- [硬着头皮展开答题卡](#answer-sheet-node)

  ```yaml
  id: open-answer-sheet-b
  ```

## 阅读理解：跳出题海 {#reading-c}

> 你没去拆解“真的很好”的修辞手法，抬头发现小云正在草稿纸角上画一只圆滚滚的云朵。

```yaml
type: reading
action: divider
```

> 铃声又响了——压轴大题（12 分）已经在**机读答题卡**上等着你。

- [展开压轴题答题卡，开始作答](#answer-sheet-node)

  ```yaml
  id: open-answer-sheet-c
  ```

## 机读答题卡互动 {#answer-sheet-node}

```yaml
type: reading
action: exit
transition: fade
```

```yaml
type: activity
use: exam-world/answer-sheet
input:
  title: 压轴大题：草稿纸上的最优解法（12 分）
```

```yaml
type: actions
when: forgotJie
actions:
  - type: variables/push-unique
    key: unlockedAchievements
    value: forgot-jie
```

```yaml
type: actions
when: solutionStyle == "simple"
actions:
  - type: variables/push-unique
    key: unlockedAchievements
    value: simple-proof
```

```yaml
type: actions
when: solutionStyle == "obvious"
actions:
  - type: variables/push-unique
    key: unlockedAchievements
    value: obviously-true
```

## 漏写“解：”暴击判定 {#check-forgot-jie}

```yaml
type: when
condition: forgotJie
```

```yaml
type: sfx
action: play
asset: sfx/red-stamp
gain: 0.92
```

```yaml
type: when
condition: forgotJie
```

```yaml
type: tachie
enter:
  - name: 考官
    status: angry
    position: left
    motion: emphasis
```

```yaml
type: when
condition: forgotJie
```

```yaml
type: camera
action: flash
color: red
duration: 360
```

```yaml
type: when
condition: forgotJie
```

```yaml
type: camera
action: shake
intensity: hard
duration: 420
```

```yaml
type: when
condition: forgotJie
```

@考官
站住！你答题区开头**没写「解：」二字**！就算步骤写得再漂亮，按全国卷铁律——**直接倒扣 12 分！**

```yaml
type: when
condition: '!forgotJie'
```

@考官
哼，居然记得写「解：」，看来是个老江湖了。

## 核心名场面判定 {#check-style}

```yaml
type: when
condition: solutionStyle == "simple"
```

> 你擦掉了黑板上密密麻麻的三行拉格朗日，一笔一画地画出了两朵小云，正在认真分着三颗糖。

```yaml
type: when
condition: solutionStyle == "simple"
```

```yaml
type: tachie
exit:
  - name: 考官
    motion: fade
enter:
  - name: 卷王同桌
    status: shocked
    position: left
    motion: emphasis
  - name: 小云
    status: default
    position: right
    motion: fade
```

```yaml
type: when
condition: solutionStyle == "simple"
```

```yaml
type: sfx
action: play
asset: sfx/shock-sting
gain: 0.88
```

```yaml
type: when
condition: solutionStyle == "simple"
```

```yaml
type: camera
action: set
zoom: 1.12
duration: 480
```

```yaml
type: when
condition: solutionStyle == "simple"
```

@卷王同桌
等等——你平时三行就能秒杀的拉格朗日呢？**做题王，你的解法怎么变简单了？！**

```yaml
type: when
condition: solutionStyle == "simple"
```

- [“……因为这样，她才能懂啊。”](#simple-reply-warm)

  ```yaml
  id: reply-so-she-understands
  actions:
    - type: variables/increment
      key: syncScore
      by: 3
  ```

- [“别问，我在战略性控分！”](#simple-reply-tsundere)

  ```yaml
  id: reply-sandbagging
  actions:
    - type: variables/increment
      key: examScore
      by: 10
    - type: variables/increment
      key: syncScore
      by: 1
  ```

```yaml
type: when
condition: solutionStyle == "lagrange"
```

```yaml
type: tachie
exit:
  - name: 考官
    motion: fade
enter:
  - name: 卷王同桌
    status: glare
    position: left
    motion: emphasis
```

```yaml
type: when
condition: solutionStyle == "lagrange"
```

@卷王同桌
漂亮！三行拉格朗日直接封神，全场考官起立鼓掌——就是小云好像已经趴在桌上数起绵羊了。

```yaml
type: when
condition: solutionStyle == "obvious"
```

```yaml
type: sfx
action: play
asset: sfx/red-stamp
gain: 0.92
```

```yaml
type: when
condition: solutionStyle == "obvious"
```

```yaml
type: tachie
exit:
  - name: 卷王同桌
    motion: fade
enter:
  - name: 考官
    status: angry
    position: left
    motion: emphasis
```

```yaml
type: when
condition: solutionStyle == "obvious"
```

```yaml
type: camera
action: flash
color: red
duration: 360
```

```yaml
type: when
condition: solutionStyle == "obvious"
```

```yaml
type: camera
action: shake
intensity: hard
duration: 420
```

```yaml
type: when
condition: solutionStyle == "obvious"
```

@考官
【红笔狂批】「显然」？**你给我把“显然”两个字展开写三页！** 草稿纸全批满之前不许离开座位！

```yaml
type: when
condition: solutionStyle == "obvious"
```

@小云
诶……原来课本里写“留作习题”的时候，老师也是这样气呼呼的吗？

```yaml
type: when
condition: solutionStyle == "blank"
```

@小云
哇！你折的纸飞机飞得比我的云朵还高诶！

- [迎着突然响起的广播，前往第三考场](run-away#start)

  ```yaml
  id: leave-classroom-after-proof
  ```

## 因为这样她才能懂啊 {#simple-reply-warm}

```yaml
type: sfx
action: play
asset: sfx/cheer-ding
gain: 0.85
```

```yaml
type: bgm
action: set
asset: bgm/sunset-escape
loop: true
gain: 0.6
fade:
  in: 800
  out: 500
```

```yaml
type: fx
preset: warm
intensity: 0.72
duration: 420
```

```yaml
type: tachie
enter:
  - name: 小云
    status: happy
    position: right
    motion: hop
```

@小云
原来你把那么难的公式，一点点画成云朵和糖果，都是为了让我看懂呀！

@卷王同桌
……可恶，我的黑框眼镜怎么突然起雾了。

- [听着放学铃声，前往第三考场](run-away#start)

  ```yaml
  id: proceed-warm
  ```

## 嘴硬控分 {#simple-reply-tsundere}

@卷王同桌
哈，嘴硬！但你草稿纸边上多画的那朵小云，可骗不了我。

- [假装没听见，前往第三考场](run-away#start)

  ```yaml
  id: proceed-tsundere
  ```
