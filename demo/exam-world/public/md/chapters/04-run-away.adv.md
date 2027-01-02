---
title: 第三考场：跑吧，做题王
syntax: 2
---

## 强制加考广播 {#start}

```yaml
type: camera
action: reset
duration: 260
```

```yaml
type: fx
action: clear
duration: 220
```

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
  in: 500
  out: 400
```

【教学楼广播下，黄昏，外景】

```yaml
type: fx
preset: grayscale
intensity: 0.85
duration: 420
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
    position: left
    motion: slide-left
```

@考官
全体考生请注意！现临时加考《人生意义申论（不少于 800 字）》，未交卷者禁止迎接晚霞！

> 校园瞬间被灰白色试卷淹没，所有人都成了埋头抄写标准答案的剪影——只有小云发卡上的那朵云，还亮着暖光。

```yaml
type: background
name: sunset-wall
transition:
  name: dissolve
  duration: 520
```

```yaml
type: bgm
action: set
asset: bgm/sunset-escape
loop: true
gain: 0.64
fade:
  in: 900
  out: 500
```

```yaml
type: fx
preset: sunset
intensity: 0.55
duration: 520
```

```yaml
type: sfx
action: play
asset: sfx/shock-sting
gain: 0.86
```

```yaml
type: background
name: sunset-wall-aux
transition:
  name: cut
```

> 抬头看见晚霞云朵的那一秒，你的视网膜竟然自动弹出了红色虚线——「设云朵为 △ABC，过点 C 作辅助线 CD ⊥ 地平线」！

> 等等！电话亭免责声明第二条应验了！快把脑子里的辅助线擦掉！

```yaml
type: background
name: sunset-wall
transition:
  name: crossfade
  duration: 360
```

```yaml
type: tachie
exit:
  - name: 考官
    motion: fade
  - name: 卷王同桌
    motion: fade
enter:
  - name: 小云
    status: default
    position: right
    motion: slide-right
```

@小云
拉住我的手啦！你看墙外面的晚霞，今天根本不是选择题诶——

@小云
**跑吧，做题王，别被标准答案找到！**

> 纸飞机擦着夕阳飞过矮墙，风把最后一张模拟卷掀成了漫天雪花。

- [折起纸飞机，陪小云翻墙逃跑！](#choice-run)

  ```yaml
  id: escape-with-xiaoyun
  actions:
    - type: variables/set
      key: ranAway
      value: true
    - type: variables/increment
      key: rebelScore
      by: 3
    - type: variables/increment
      key: syncScore
      by: 2
    - type: variables/push-unique
      key: unlockedAchievements
      value: wall-jumper
  ```

- [咬牙留下，冲刺 800 字申论省状元！](#choice-stay)

  ```yaml
  id: stay-for-essay
  actions:
    - type: variables/increment
      key: examScore
      by: 35
  ```

- [抢过考官的红笔，反手给全世界出题！](#choice-takeover)

  ```yaml
  id: steal-red-pen
  actions:
    - type: variables/set
      key: metaTakeover
      value: true
    - type: variables/increment
      key: rebelScore
      by: 4
  ```

## 翻墙冲向晚霞 {#choice-run}

```yaml
type: camera
action: shake
intensity: soft
duration: 280
```

> 你把 800 字申论折成一架歪歪扭扭的纸飞机，和小云一起跃上了矮墙。

@小云
哇哈哈，风好大！快跑快跑，前面就是没有装订线的傍晚啦！

- [冲向终点——等等，前面怎么有扫描线？](meta-exam#start)

  ```yaml
  id: after-run-choice
  ```

## 极限冲刺省状元 {#choice-stay}

> 你的手速化作残影，笔尖在答题卡上摩擦出火星，硬生生挤出了 802 字完美申论。

@考官
太标准了！每一段都精准命中采分点，你是本场考试最后的荣耀！

- [走向终审阅卷室](meta-exam#start)

  ```yaml
  id: after-stay-choice
  ```

## 抢笔篡位 {#choice-takeover}

```yaml
type: sfx
action: play
asset: sfx/red-stamp
gain: 0.88
```

```yaml
type: camera
action: flash
color: red
duration: 360
```

```yaml
type: camera
action: shake
intensity: medium
duration: 340
```

> 你一把夺过考官手里的红笔，在黑板上划掉“标准答案”，写下一行大字：**“本日休考。”**

@考官
警告！权限越界！考生正在直接编辑剧本源文件！

- [走进终审考场，直面引擎本身](meta-exam#start)

  ```yaml
  id: after-takeover-choice
  ```
