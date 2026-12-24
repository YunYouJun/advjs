## 天亮以前 {#handoff}

```yaml
type: when
condition: 'signal == "lamp"'
```

```yaml
type: actions
actions:
  - type: variables/set
    key: echo
    value: 海面上有两点碎金，一闪，一闪。小云趴在窗边，悄悄朝雾灯港眨了两下眼睛。
```

```yaml
type: when
condition: 'signal == "bell"'
```

```yaml
type: actions
actions:
  - type: variables/set
    key: echo
    value: 远处的栈桥传来两声轻响。小云拿起铅笔，在窗框上回了两下。笃、笃。
```

```yaml
type: when
condition: 'signal == "lamp"'
```

@小云
刚才海上有盏小灯，眨了两下眼睛。我也对着窗外眨了两下。你说，船长看得见吗？

```yaml
type: when
condition: 'signal == "bell"'
```

@小云
钟声一停，我就听见船长敲了两下船舷。我拿铅笔也敲了两下窗框。你在栈桥上听见了吗？

@小云
咦，邮袋上是我的名字，信封上却写着「请交给今天第一次来到这里的人」。我可天天都来呀。

> 邮戳上没有地名。小云把窗台上的空白笔记挪开一点，晨光照亮的地方，刚好一封信那么大。

- [把信放在窗边](#morning)

  ```yaml
  id: deliver
  ```

## 窗边 {#morning}

> 小云递来一张回执。右下角那枚「云乐」小蓝印，和唱盘纸套上的一模一样，连歪的方向都没变。

```yaml
type: when
condition: 'signal == "lamp"'
```

> 送信人拎着空邮袋回了港。小云在玻璃的薄雾上点出两颗星。门外响起了脚步声。

```yaml
type: when
condition: 'signal == "bell"'
```

> 送信人拎着空邮袋回了港。小云又拿铅笔轻轻敲了两下，像在练习敲门。第三声却从门那边传来。

@小云
哈喽，我是小云！第一次来云乐坊吧？窗边那封信，等的就是你。

- [打开《窗边的来信》](letter#window)

  ```yaml
  id: read-letter
  ```
