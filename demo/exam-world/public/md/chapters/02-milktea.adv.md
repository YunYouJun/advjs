---
title: 第一考场：饮品需求阅读理解
syntax: 2
---

## 奶茶店变成了考场 {#start}

【饮品需求理解考场，上午，内景】

```yaml
type: background
name: milktea
transition:
  name: dissolve
  duration: 420
```

```yaml
type: tachie
exit:
  - name: 卷王同桌
    motion: fade
enter:
  - name: 考官
    position: left
    motion: slide-left
  - name: 小云
    position: right
    motion: fade
```

> 奶茶店的菜单被撤了下来，取而代之的是一块写满交集与期望公式的机读看板。

@考官
欢迎来到第一考点！点单即交卷，严禁夹带「随便」二字。请先阅读《2027 饮品需求理解题》。

@考官
题干：小云不喝**不**加珍珠且**非**少冰的微甜饮品，请问她到底想喝什么？[^三分糖悖论]

@小云
呜哇……我只是想喝甜甜的珍珠奶茶而已，为什么要先求交集呀？

- [用严谨集合论推导出「三分糖去冰」](#pick-math)

  ```yaml
  id: order-math-water
  actions:
    - type: variables/set
      key: milkTeaOrder
      value: math-water
    - type: variables/increment
      key: examScore
      by: 20
    - type: variables/push-unique
      key: unlockedAchievements
      value: milk-tea-logic
  ```

- [帮小云翻译成人话：多加珍珠、甜一点！](#pick-cloud)

  ```yaml
  id: order-cloud-pearl
  actions:
    - type: variables/set
      key: milkTeaOrder
      value: cloud-pearl
    - type: variables/increment
      key: syncScore
      by: 2
  ```

- [把考卷揉成团拍桌上：我就喝冰美式！](#pick-rebel)

  ```yaml
  id: order-rebel-ice
  actions:
    - type: variables/set
      key: milkTeaOrder
      value: rebel-ice
    - type: variables/increment
      key: rebelScore
      by: 2
  ```

## 集合论翻车现场 {#pick-math}

```yaml
type: sfx
action: play
asset: sfx/red-stamp
gain: 0.9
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
type: camera
action: shake
intensity: hard
duration: 400
```

```yaml
type: camera
action: flash
color: red
duration: 360
```

```yaml
type: fx
preset: grayscale
intensity: 0.9
duration: 300
```

@考官
**× 0 分！审题不清！** 你漏看了题干里第三个否定词！按标准答案第 3 条采分点，罚你喝一杯——**常温白开水**！

> 一杯毫无感情的常温白开水被重重砸在柜台上。你收获了 20 点卷王分，但永久失去了喝奶茶的快乐。

@小云
噗……没关系没关系，我的珍珠分你一半好不好？

- [含泪接过白开水，进入第二考场](simple-solution#start)

  ```yaml
  id: after-math-water
  ```

## 大白话满分翻译 {#pick-cloud}

```yaml
type: sfx
action: play
asset: sfx/cheer-ding
gain: 0.85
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
耶！终于有人直接听懂啦！给云朵发卡加一分！

@考官
啧……未列出德摩根定律，扣表现分 2 分。但姑且算你蒙对了生活常识题。

- [端着珍珠奶茶，进入第二考场](simple-solution#start)

  ```yaml
  id: after-cloud-pearl
  ```

## 拍桌反骨名场面 {#pick-rebel}

```yaml
type: camera
action: shake
intensity: soft
duration: 280
```

@考官
警告！警告！发现考生跳过集合论直接点单！已记入反骨值重点观察档案！

@小云
哇，好帅！不过冰美式不会像五年真题一样苦吗？

- [揣着冰美式，大摇大摆进入第二考场](simple-solution#start)

  ```yaml
  id: after-rebel-ice
  ```

[^三分糖悖论]: **出题人赏析（3 分）**：在真实生活里，“三分糖、去冰、多加珍珠”原本只需一句话；但在做题王宇宙里，不嵌两层双重否定就不配被称为好题。
